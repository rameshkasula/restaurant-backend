/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable prettier/prettier */
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { Order, OrderDocument } from './schemas/order.schema';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import dayjs from 'dayjs';
import { OrderStatus } from './enums/order-status.enum';
import { OrderType } from './enums/order-type.enum';
import { toPlainObject } from 'src/utils/mongoose.util';
import { MenuItem, MenuItemDocument } from '../menu-item/schemas/menu-item.schema';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxRelayService } from '../outbox/outbox-relay.service';
import { OutboxEventType } from '../outbox/enums/outbox-event-type.enum';

@Injectable()
export class OrderService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(MenuItem.name) private menuItemModel: Model<MenuItemDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly redisService: RedisService,
    private readonly outboxService: OutboxService,
    private readonly outboxRelayService: OutboxRelayService,
  ) {}

  private async runInTransaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await work(session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        },
      );
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async invalidateCache(invalidateMenuItems = false): Promise<void> {
    const tasks = [this.redisService.delByPattern(`${CACHE_PREFIX.ORDERS}:*`)];
    if (invalidateMenuItems) {
      tasks.push(this.redisService.delByPattern(`${CACHE_PREFIX.MENU_ITEMS}:*`));
    }
    await Promise.all(tasks);
  }

  async create(createOrderDto: CreateOrderDto): Promise<any> {
    const hasItems = Boolean(
      createOrderDto.items && createOrderDto.items.length > 0,
    );

    const savedOrder = await this.runInTransaction(async (session) => {
      if (hasItems) {
        const requestedByItem = new Map<string, number>();
        for (const item of createOrderDto.items) {
          const key = item.menuItemId.toString();
          requestedByItem.set(
            key,
            (requestedByItem.get(key) || 0) + item.quantity,
          );
        }

        for (const [menuItemId, quantity] of requestedByItem.entries()) {
          const updatedItem = await this.menuItemModel
            .findOneAndUpdate(
              {
                _id: menuItemId,
                isDeleted: false,
                stock: { $gte: quantity },
              },
              { $inc: { stock: -quantity } },
              { session, new: true },
            )
            .exec();

          if (!updatedItem) {
            throw new BadRequestException(
              `Insufficient stock or menu item ${menuItemId} not found`,
            );
          }
        }
      }

      const [created] = await this.orderModel.create([createOrderDto], {
        session,
      });
      const plainOrder = toPlainObject(created);

      await this.outboxService.createEvent(
        {
          aggregateType: 'Order',
          aggregateId: created._id.toString(),
          eventType: OutboxEventType.ORDER_CREATED,
          payload: {
            orderId: created._id.toString(),
            outletId: created.outletId?.toString(),
            status: created.status,
            total: created.bill?.total ?? 0,
            invalidateMenuItems: hasItems,
          },
        },
        session,
      );

      return plainOrder;
    });

    await this.invalidateCache(hasItems);
    this.outboxRelayService.triggerAsync();
    return savedOrder;
  }

  async findAll(
    outletId?: string,
    includeDeleted = false,
    page = 1,
    limit = 10,
    startDate?: string,
    endDate?: string,
    customerId?: string,
    orderType?: OrderType,
  ) {
    const todayKey = dayjs().format('YYYY-MM-DD');
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.ORDERS,
      'list',
      outletId,
      includeDeleted,
      page,
      limit,
      startDate || `default-${todayKey}`,
      endDate || `default-${todayKey}`,
      customerId,
      orderType,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.ORDERS, async () => {
      const filter: any = {};

      if (!includeDeleted) {
        filter.isDeleted = false;
      }

      if (customerId) {
        filter.customerId = customerId;
      }

      if (orderType) {
        filter.orderType = orderType;
      }

      if (outletId) {
        let oid: Types.ObjectId | null = null;
        try {
          oid = new Types.ObjectId(outletId);
        } catch (e) {}
        filter.outletId = oid ? { $in: [outletId, oid] } : outletId;
      }

      const skip = (page - 1) * limit;

      const start = startDate
        ? dayjs(startDate).startOf('day').toDate()
        : dayjs().subtract(7, 'day').startOf('day').toDate();

      const end = endDate
        ? dayjs(endDate).endOf('day').toDate()
        : dayjs().endOf('day').toDate();

      filter.createdAt = {
        $gte: start,
        $lte: end,
      };

      const [ordersList, total] = await Promise.all([
        this.orderModel
          .find(filter) // ✅ Use the filter here
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .populate('items.menuItemId')
          .lean()
          .exec(),

        this.orderModel.countDocuments(filter).exec(), // ✅ And here
      ]);

      const salesByMenuItems = await this.orderModel.aggregate([
        {
          $match: { ...filter, status: 'COMPLETED' },
        },
        {
          $unwind: '$items',
        },
        {
          $group: {
            _id: '$items.menuItemId',
            totalQuantity: { $sum: '$items.quantity' },
            totalPrice: {
              $sum: { $multiply: ['$items.quantity', '$items.price'] },
            },
            subtotal: {
              $sum: { $multiply: ['$items.quantity', '$items.price'] },
            },
            tax: { $sum: { $multiply: ['$items.quantity', '$items.price'] } },
            total: { $sum: { $multiply: ['$items.quantity', '$items.price'] } },
          },
        },

        // need menuitem name and category
        {
          $lookup: {
            from: 'menuitems',
            localField: '_id',
            foreignField: '_id',
            as: 'menuItem',
          },
        },
        {
          $unwind: '$menuItem',
        },
        {
          $project: {
            _id: 0,
            menuItemId: '$_id',
            name: '$menuItem.name',
            category: '$menuItem.category',
            totalQuantity: 1,
            totalPrice: 1,
            subtotal: 1,
            tax: 1,
            total: 1,
          },
        },
        {
          $sort: { totalQuantity: -1 },
        },
      ]);

      const salesByPayments = await this.orderModel.aggregate([
        {
          $match: { ...filter, status: 'COMPLETED' },
        },
        {
          $unwind: '$bill.paymentMode',
        },
        {
          $group: {
            _id: '$bill.paymentMode',
            totalQuantity: { $sum: 1 },
            totalPrice: { $sum: '$bill.total' },
            subtotal: { $sum: '$bill.subtotal' },
            tax: { $sum: '$bill.tax' },
            total: { $sum: '$bill.total' },
          },
        },
        {
          $project: {
            _id: 0,
            paymentMode: '$_id',
            totalQuantity: 1,
            totalPrice: 1,
            subtotal: 1,
            tax: 1,
            total: 1,
          },
        },
        {
          $sort: { totalQuantity: -1 },
        },
      ]);

      const salesByStatus = await this.orderModel
        .aggregate([
          // total order based on the status
          {
            $match: { ...filter },
          },
          {
            $group: {
              _id: '$status',
              totalQuantity: { $sum: 1 },
              totalPrice: { $sum: '$bill.total' },
              subtotal: { $sum: '$bill.subtotal' },
              tax: { $sum: '$bill.tax' },
              total: { $sum: '$bill.total' },
            },
          },
          {
            $project: {
              _id: 0,
              status: '$_id',
              totalQuantity: 1,
              totalPrice: 1,
              subtotal: 1,
              tax: 1,
              total: 1,
            },
          },
          {
            $sort: { totalQuantity: -1 },
          },
        ])
        .exec();
      return {
        range: {
          startDate: start,
          endDate: end,
        },
        data: toPlainObject(ordersList),
        salesByMenuItems: toPlainObject(salesByMenuItems),
        salesByPayments: toPlainObject(salesByPayments),
        salesByStatus: toPlainObject(salesByStatus),
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    });
  }

  async liveOrders(
    outletId?: string,
    startDate?: string,
    endDate?: string,
    page = 1,
    limit = 50,
  ) {
    const todayKey = dayjs().format('YYYY-MM-DD');
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.ORDERS,
      'live',
      outletId,
      startDate || `default-${todayKey}`,
      endDate || `default-${todayKey}`,
      page,
      limit,
    );

    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.LIVE_ORDERS,
      async () => {
        const recentFilter: any = {
          isDeleted: false,
          createdAt: {
            $gte: dayjs().subtract(24, 'hour').toDate(),
          },
        };

        const outletFilter: any = {
          isDeleted: false,
        };

        if (outletId) {
          let oid: Types.ObjectId | null = null;
          try {
            oid = new Types.ObjectId(outletId);
          } catch (e) {}
          const allowedIds = oid ? [outletId, oid] : [outletId];
          recentFilter.outletId = { $in: allowedIds };
          outletFilter.outletId = { $in: allowedIds };
        }

        const start = startDate
          ? dayjs(startDate).startOf('day').toDate()
          : dayjs().startOf('day').toDate();

        const end = endDate
          ? dayjs(endDate).endOf('day').toDate()
          : dayjs().endOf('day').toDate();

        outletFilter.createdAt = {
          $gte: start,
          $lte: end,
        };

        const skip = (page - 1) * limit;

        const [recentOrdersList, outletOrdersList, total] = await Promise.all([
          this.orderModel
            .find(recentFilter)
            .sort({ createdAt: -1 })
            .populate('items.menuItemId')
            .lean()
            .exec(),

          this.orderModel
            .find(outletFilter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('items.menuItemId')
            .lean()
            .exec(),

          this.orderModel.countDocuments(outletFilter).exec(),
        ]);

        return {
          recentOrders: toPlainObject(recentOrdersList),
          outletOrders: {
            range: {
              startDate: start,
              endDate: end,
            },
            data: toPlainObject(outletOrdersList),
            pagination: {
              total,
              page,
              limit,
              totalPages: Math.ceil(total / limit),
            },
          },
        };
      },
    );
  }

  async salesSummary(
    outletId?: string,
    includeDeleted = false,
    page = 1,
    limit = 10,
    startDate?: string,
    endDate?: string,
  ) {
    const todayKey = dayjs().format('YYYY-MM-DD');
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.ORDERS,
      'sales-summary',
      outletId,
      includeDeleted,
      page,
      limit,
      startDate || `default-${todayKey}`,
      endDate || `default-${todayKey}`,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.ORDERS, async () => {
      const skip = (page - 1) * limit;

      const filter: any = {};

      if (!includeDeleted) {
        filter.isDeleted = false;
      }

      if (outletId) {
        let oid: Types.ObjectId | null = null;
        try {
          oid = new Types.ObjectId(outletId);
        } catch (e) {}
        filter.outletId = oid ? { $in: [outletId, oid] } : outletId;
      }

      const start = startDate
        ? dayjs(startDate).startOf('day').toDate()
        : dayjs().subtract(7, 'day').startOf('day').toDate();

      const end = endDate
        ? dayjs(endDate).endOf('day').toDate()
        : dayjs().endOf('day').toDate();

      filter.createdAt = {
        $gte: start,
        $lte: end,
      };

      const [ordersList, total] = await Promise.all([
        this.orderModel
          .find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .populate('items.menuItemId')
          .lean()
          .exec(),

        this.orderModel.countDocuments(filter).exec(),
      ]);
      return {
        range: {
          startDate: start,
          endDate: end,
        },
        data: toPlainObject(ordersList),
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    });
  }

  async findOne(id: string): Promise<any> {
    const cacheKey = buildCacheKey(CACHE_PREFIX.ORDERS, 'id', id);
    return this.redisService.getOrSet(cacheKey, CACHE_TTL.ORDERS, async () => {
      const order = await this.orderModel
        .findOne({ _id: id, isDeleted: false })
        .populate('items.menuItemId')
        .exec();
      if (!order) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }
      return toPlainObject(order);
    });
  }

  async update(id: string, updateOrderDto: UpdateOrderDto): Promise<any> {
    const itemsChanged = Boolean(updateOrderDto.items);

    const updatedPlain = await this.runInTransaction(async (session) => {
      const existingOrder = await this.orderModel
        .findOne({ _id: id, isDeleted: false })
        .session(session)
        .exec();
      if (!existingOrder) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      if (updateOrderDto.items) {
        const oldItemsMap = new Map<string, number>();
        for (const item of existingOrder.items) {
          if (item.menuItemId) {
            const key = item.menuItemId.toString();
            oldItemsMap.set(key, (oldItemsMap.get(key) || 0) + item.quantity);
          }
        }

        const newItemsMap = new Map<string, number>();
        for (const item of updateOrderDto.items) {
          if (item.menuItemId) {
            const key = item.menuItemId.toString();
            newItemsMap.set(key, (newItemsMap.get(key) || 0) + item.quantity);
          }
        }

        const allMenuItemIds = new Set<string>([
          ...oldItemsMap.keys(),
          ...newItemsMap.keys(),
        ]);

        for (const menuItemId of allMenuItemIds) {
          const oldQty = oldItemsMap.get(menuItemId) || 0;
          const newQty = newItemsMap.get(menuItemId) || 0;
          const diff = newQty - oldQty;

          if (diff > 0) {
            const updatedItem = await this.menuItemModel
              .findOneAndUpdate(
                {
                  _id: menuItemId,
                  isDeleted: false,
                  stock: { $gte: diff },
                },
                { $inc: { stock: -diff } },
                { session, new: true },
              )
              .exec();
            if (!updatedItem) {
              throw new BadRequestException(
                `Insufficient stock or menu item ${menuItemId} not found`,
              );
            }
          } else if (diff < 0) {
            await this.menuItemModel
              .updateOne(
                { _id: menuItemId },
                { $inc: { stock: -diff } },
                { session },
              )
              .exec();
          }
        }
      }

      const updatedOrder = await this.orderModel
        .findOneAndUpdate({ _id: id, isDeleted: false }, updateOrderDto, {
          new: true,
          session,
        })
        .populate('items.menuItemId')
        .exec();

      if (!updatedOrder) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      await this.outboxService.createEvent(
        {
          aggregateType: 'Order',
          aggregateId: id,
          eventType: OutboxEventType.ORDER_UPDATED,
          payload: {
            orderId: id,
            outletId: updatedOrder.outletId?.toString(),
            status: updatedOrder.status,
            invalidateMenuItems: itemsChanged,
          },
        },
        session,
      );

      return toPlainObject(updatedOrder);
    });

    await this.invalidateCache(itemsChanged);
    this.outboxRelayService.triggerAsync();
    return updatedPlain;
  }

  async updateStatus(id: string, status: OrderStatus): Promise<any> {
    let stockRestored = false;

    const updatedPlain = await this.runInTransaction(async (session) => {
      const existingOrder = await this.orderModel
        .findOne({ _id: id, isDeleted: false })
        .session(session)
        .exec();
      if (!existingOrder) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      const previousStatus = existingOrder.status;

      // Atomically restore item stock when cancelling an active order
      if (
        status === OrderStatus.CANCELLED &&
        previousStatus !== OrderStatus.CANCELLED &&
        existingOrder.items?.length > 0
      ) {
        for (const item of existingOrder.items) {
          if (item.menuItemId) {
            await this.menuItemModel
              .updateOne(
                { _id: item.menuItemId },
                { $inc: { stock: item.quantity } },
                { session },
              )
              .exec();
          }
        }
        stockRestored = true;
      }

      const updatedOrder = await this.orderModel
        .findOneAndUpdate(
          { _id: id, isDeleted: false },
          { status },
          { new: true, session },
        )
        .populate('items.menuItemId')
        .exec();
      if (!updatedOrder) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      await this.outboxService.createEvent(
        {
          aggregateType: 'Order',
          aggregateId: id,
          eventType: OutboxEventType.ORDER_STATUS_UPDATED,
          payload: {
            orderId: id,
            outletId: updatedOrder.outletId?.toString(),
            previousStatus,
            status,
            invalidateMenuItems: stockRestored,
          },
        },
        session,
      );

      return toPlainObject(updatedOrder);
    });

    await this.invalidateCache(stockRestored);
    this.outboxRelayService.triggerAsync();
    return updatedPlain;
  }

  async softDelete(id: string): Promise<{ message: string }> {
    await this.runInTransaction(async (session) => {
      const order = await this.orderModel
        .findOneAndUpdate(
          { _id: id, isDeleted: false },
          { isDeleted: true },
          { session },
        )
        .exec();
      if (!order) {
        throw new NotFoundException(`Order with ID ${id} not found`);
      }

      await this.outboxService.createEvent(
        {
          aggregateType: 'Order',
          aggregateId: id,
          eventType: OutboxEventType.ORDER_DELETED,
          payload: {
            orderId: id,
            outletId: order.outletId?.toString(),
            invalidateMenuItems: false,
          },
        },
        session,
      );
    });

    await this.invalidateCache();
    this.outboxRelayService.triggerAsync();
    return { message: `Order with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    const restoredPlain = await this.runInTransaction(async (session) => {
      const order = await this.orderModel
        .findOneAndUpdate(
          { _id: id, isDeleted: true },
          { isDeleted: false },
          { new: true, session },
        )
        .exec();
      if (!order) {
        throw new NotFoundException(`Deleted Order with ID ${id} not found`);
      }

      await this.outboxService.createEvent(
        {
          aggregateType: 'Order',
          aggregateId: id,
          eventType: OutboxEventType.ORDER_RESTORED,
          payload: {
            orderId: id,
            outletId: order.outletId?.toString(),
            invalidateMenuItems: false,
          },
        },
        session,
      );

      return toPlainObject(order);
    });

    await this.invalidateCache();
    this.outboxRelayService.triggerAsync();
    return restoredPlain;
  }
}
