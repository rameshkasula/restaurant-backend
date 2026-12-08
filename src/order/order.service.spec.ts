import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { OrderService } from './order.service';
import { Order } from './schemas/order.schema';
import { MenuItem } from '../menu-item/schemas/menu-item.schema';
import { RedisService } from '../redis/redis.service';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxRelayService } from '../outbox/outbox-relay.service';
import { OutboxEventType } from '../outbox/enums/outbox-event-type.enum';
import { OrderStatus } from './enums/order-status.enum';
import dayjs from 'dayjs';

describe('OrderService', () => {
  let service: OrderService;
  let mockOrderModel: any;
  let mockMenuItemModel: any;
  let mockSession: any;
  let mockOutboxService: any;
  let mockOutboxRelayService: any;
  let mockRedisService: any;

  beforeEach(async () => {
    mockSession = {
      withTransaction: jest.fn(async (cb: () => Promise<void>) => cb()),
      endSession: jest.fn().mockResolvedValue(undefined),
    };

    const mockConnection = {
      startSession: jest.fn().mockResolvedValue(mockSession),
    };

    const mockQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      session: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };

    const mockCountQuery = {
      exec: jest.fn().mockResolvedValue(0),
    };

    const mockAggregate = jest.fn().mockImplementation(() => {
      const p = Promise.resolve([]);
      (p as any).exec = jest.fn().mockResolvedValue([]);
      return p;
    });

    mockOrderModel = {
      find: jest.fn().mockReturnValue(mockQuery),
      findOne: jest.fn().mockReturnValue({
        session: jest.fn().mockReturnThis(),
        populate: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      }),
      findOneAndUpdate: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(null),
      }),
      countDocuments: jest.fn().mockReturnValue(mockCountQuery),
      aggregate: mockAggregate,
      create: jest.fn(),
      save: jest.fn(),
    };

    mockMenuItemModel = {
      findOneAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'item-1', stock: 5 }),
      }),
      updateOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
    };

    mockOutboxService = {
      createEvent: jest.fn().mockResolvedValue({ eventId: 'evt-1' }),
    };

    mockOutboxRelayService = {
      triggerAsync: jest.fn(),
    };

    mockRedisService = {
      getOrSet: jest.fn(
        (_key: string, _ttl: number, fn: () => Promise<any>) => fn(),
      ),
      del: jest.fn().mockResolvedValue(undefined),
      delByPattern: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderService,
        {
          provide: getModelToken(Order.name),
          useValue: mockOrderModel,
        },
        {
          provide: getModelToken(MenuItem.name),
          useValue: mockMenuItemModel,
        },
        {
          provide: getConnectionToken(),
          useValue: mockConnection,
        },
        {
          provide: RedisService,
          useValue: mockRedisService,
        },
        {
          provide: OutboxService,
          useValue: mockOutboxService,
        },
        {
          provide: OutboxRelayService,
          useValue: mockOutboxRelayService,
        },
      ],
    }).compile();

    service = module.get<OrderService>(OrderService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should use default 7 days date range when no dates are provided', async () => {
      const now = new Date();
      jest.useFakeTimers({ now });

      await service.findAll();

      const expectedStartDate = dayjs(now).subtract(7, 'day').startOf('day').toDate();
      const expectedEndDate = dayjs(now).endOf('day').toDate();

      expect(mockOrderModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          createdAt: {
            $gte: expectedStartDate,
            $lte: expectedEndDate,
          },
        }),
      );

      jest.useRealTimers();
    });

    it('should use custom start and end dates when provided', async () => {
      const startDateStr = '2026-07-01';
      const endDateStr = '2026-07-15';

      await service.findAll(undefined, false, 1, 10, startDateStr, endDateStr);

      const expectedStartDate = dayjs(startDateStr).startOf('day').toDate();
      const expectedEndDate = dayjs(endDateStr).endOf('day').toDate();

      expect(mockOrderModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          createdAt: {
            $gte: expectedStartDate,
            $lte: expectedEndDate,
          },
        }),
      );
    });
  });

  describe('liveOrders', () => {
    it('should split response into recentOrders and outletOrders', async () => {
      const now = new Date();
      jest.useFakeTimers({ now });

      const mockRecentOrders = [{ id: '1', createdAt: now.toISOString() }];
      const mockOutletOrders = [{ id: '2', createdAt: now.toISOString() }];

      mockOrderModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnThis(),
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(mockRecentOrders),
      }).mockReturnValueOnce({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        populate: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(mockOutletOrders),
      });

      mockOrderModel.countDocuments.mockReturnValue({
        exec: jest.fn().mockResolvedValue(1),
      });

      const validOutletId = '507f1f77bcf86cd799439011';
      const result = await service.liveOrders(validOutletId, undefined, undefined, 1, 10);

      expect(result).toHaveProperty('recentOrders');
      expect(result).toHaveProperty('outletOrders');
      expect(result.recentOrders).toEqual(mockRecentOrders);
      expect(result.outletOrders.data).toEqual(mockOutletOrders);
      expect(result.outletOrders.pagination.total).toBe(1);

      // Verify recentOrders filter matches last 24 hours
      const expected24hStart = dayjs(now).subtract(24, 'hour').toDate();
      expect(mockOrderModel.find).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          isDeleted: false,
          createdAt: {
            $gte: expected24hStart,
          },
          outletId: expect.any(Object),
        }),
      );

      // Verify outletOrders filter matches today's start/end
      const expectedTodayStart = dayjs(now).startOf('day').toDate();
      const expectedTodayEnd = dayjs(now).endOf('day').toDate();
      expect(mockOrderModel.find).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          isDeleted: false,
          createdAt: {
            $gte: expectedTodayStart,
            $lte: expectedTodayEnd,
          },
          outletId: expect.any(Object),
        }),
      );

      jest.useRealTimers();
    });
  });

  describe('ACID transactions & Outbox pattern', () => {
    it('create should decrement stock, create order, and write ORDER_CREATED outbox event in one transaction', async () => {
      const dto: any = {
        outletId: '507f1f77bcf86cd799439011',
        items: [{ menuItemId: '507f1f77bcf86cd799439012', quantity: 2, price: 100 }],
        bill: { subtotal: 200, tax: 10, total: 210 },
      };

      const createdDoc = {
        _id: '507f1f77bcf86cd799439099',
        ...dto,
        status: OrderStatus.PENDING,
      };
      mockOrderModel.create.mockResolvedValueOnce([createdDoc]);

      const result = await service.create(dto);

      expect(mockSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(mockMenuItemModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          _id: '507f1f77bcf86cd799439012',
          isDeleted: false,
          stock: { $gte: 2 },
        },
        { $inc: { stock: -2 } },
        { session: mockSession, new: true },
      );
      expect(mockOrderModel.create).toHaveBeenCalledWith([dto], {
        session: mockSession,
      });
      expect(mockOutboxService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateType: 'Order',
          aggregateId: '507f1f77bcf86cd799439099',
          eventType: OutboxEventType.ORDER_CREATED,
        }),
        mockSession,
      );
      expect(mockOutboxRelayService.triggerAsync).toHaveBeenCalledTimes(1);
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
      expect(result._id).toBe('507f1f77bcf86cd799439099');
    });

    it('create should abort transaction if stock is insufficient and never write order or outbox', async () => {
      mockMenuItemModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      const dto: any = {
        outletId: '507f1f77bcf86cd799439011',
        items: [{ menuItemId: '507f1f77bcf86cd799439012', quantity: 99, price: 100 }],
        bill: { subtotal: 9900, tax: 0, total: 9900 },
      };

      await expect(service.create(dto)).rejects.toThrow(BadRequestException);
      expect(mockOrderModel.create).not.toHaveBeenCalled();
      expect(mockOutboxService.createEvent).not.toHaveBeenCalled();
      expect(mockOutboxRelayService.triggerAsync).not.toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    });

    it('updateStatus to CANCELLED should restore stock and emit ORDER_STATUS_UPDATED outbox event in transaction', async () => {
      const orderId = '507f1f77bcf86cd799439099';
      const existingOrder = {
        _id: orderId,
        outletId: '507f1f77bcf86cd799439011',
        status: OrderStatus.PENDING,
        items: [{ menuItemId: '507f1f77bcf86cd799439012', quantity: 3, price: 50 }],
      };
      const cancelledOrder = { ...existingOrder, status: OrderStatus.CANCELLED };

      mockOrderModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(existingOrder),
      });
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(cancelledOrder),
      });

      const result = await service.updateStatus(orderId, OrderStatus.CANCELLED);

      expect(mockMenuItemModel.updateOne).toHaveBeenCalledWith(
        { _id: '507f1f77bcf86cd799439012' },
        { $inc: { stock: 3 } },
        { session: mockSession },
      );
      expect(mockOutboxService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateId: orderId,
          eventType: OutboxEventType.ORDER_STATUS_UPDATED,
          payload: expect.objectContaining({
            previousStatus: OrderStatus.PENDING,
            status: OrderStatus.CANCELLED,
            invalidateMenuItems: true,
          }),
        }),
        mockSession,
      );
      expect(mockRedisService.delByPattern).toHaveBeenCalledWith('orders:*');
      expect(mockRedisService.delByPattern).toHaveBeenCalledWith('menu-items:*');
      expect(mockOutboxRelayService.triggerAsync).toHaveBeenCalledTimes(1);
      expect(result.status).toBe(OrderStatus.CANCELLED);
    });

    it('create should aggregate duplicate menuItemId quantities before checking stock', async () => {
      const dto: any = {
        outletId: '507f1f77bcf86cd799439011',
        items: [
          { menuItemId: '507f1f77bcf86cd799439012', quantity: 2, price: 100 },
          { menuItemId: '507f1f77bcf86cd799439012', quantity: 3, price: 100 },
        ],
        bill: { subtotal: 500, tax: 0, total: 500 },
      };
      mockOrderModel.create.mockResolvedValueOnce([
        { _id: '507f1f77bcf86cd799439098', ...dto, status: OrderStatus.PENDING },
      ]);

      await service.create(dto);

      expect(mockMenuItemModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(mockMenuItemModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          _id: '507f1f77bcf86cd799439012',
          isDeleted: false,
          stock: { $gte: 5 },
        },
        { $inc: { stock: -5 } },
        { session: mockSession, new: true },
      );
    });

    it('update should adjust stock delta atomically and emit ORDER_UPDATED outbox event', async () => {
      const orderId = '507f1f77bcf86cd799439099';
      const existingOrder = {
        _id: orderId,
        outletId: '507f1f77bcf86cd799439011',
        status: OrderStatus.PENDING,
        items: [
          { menuItemId: '507f1f77bcf86cd799439012', quantity: 2, price: 50 },
          { menuItemId: '507f1f77bcf86cd799439013', quantity: 4, price: 30 },
        ],
      };
      const updatedOrder = {
        ...existingOrder,
        items: [
          { menuItemId: '507f1f77bcf86cd799439012', quantity: 5, price: 50 }, // +3
          { menuItemId: '507f1f77bcf86cd799439013', quantity: 1, price: 30 }, // -3
        ],
      };

      mockOrderModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(existingOrder),
      });
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(updatedOrder),
      });

      await service.update(orderId, { items: updatedOrder.items } as any);

      expect(mockMenuItemModel.findOneAndUpdate).toHaveBeenCalledWith(
        {
          _id: '507f1f77bcf86cd799439012',
          isDeleted: false,
          stock: { $gte: 3 },
        },
        { $inc: { stock: -3 } },
        { session: mockSession, new: true },
      );
      expect(mockMenuItemModel.updateOne).toHaveBeenCalledWith(
        { _id: '507f1f77bcf86cd799439013' },
        { $inc: { stock: 3 } },
        { session: mockSession },
      );
      expect(mockOutboxService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateId: orderId,
          eventType: OutboxEventType.ORDER_UPDATED,
          payload: expect.objectContaining({ invalidateMenuItems: true }),
        }),
        mockSession,
      );
      expect(mockOutboxRelayService.triggerAsync).toHaveBeenCalledTimes(1);
    });

    it('update should abort transaction when increased quantity exceeds stock', async () => {
      const orderId = '507f1f77bcf86cd799439099';
      mockOrderModel.findOne.mockReturnValueOnce({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue({
          _id: orderId,
          items: [{ menuItemId: '507f1f77bcf86cd799439012', quantity: 1 }],
        }),
      });
      mockMenuItemModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.update(orderId, {
          items: [{ menuItemId: '507f1f77bcf86cd799439012', quantity: 50, price: 10 }],
        } as any),
      ).rejects.toThrow(BadRequestException);

      expect(mockOrderModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(mockOutboxService.createEvent).not.toHaveBeenCalled();
    });

    it('softDelete should delete in transaction and emit ORDER_DELETED outbox event', async () => {
      const orderId = '507f1f77bcf86cd799439099';
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: orderId,
          outletId: '507f1f77bcf86cd799439011',
        }),
      });

      const res = await service.softDelete(orderId);

      expect(res.message).toContain('soft deleted');
      expect(mockOutboxService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateId: orderId,
          eventType: OutboxEventType.ORDER_DELETED,
        }),
        mockSession,
      );
      expect(mockOutboxRelayService.triggerAsync).toHaveBeenCalledTimes(1);
    });

    it('restore should restore in transaction and emit ORDER_RESTORED outbox event', async () => {
      const orderId = '507f1f77bcf86cd799439099';
      mockOrderModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: orderId,
          outletId: '507f1f77bcf86cd799439011',
          isDeleted: false,
        }),
      });

      const res = await service.restore(orderId);

      expect(res.isDeleted).toBe(false);
      expect(mockOutboxService.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          aggregateId: orderId,
          eventType: OutboxEventType.ORDER_RESTORED,
        }),
        mockSession,
      );
      expect(mockOutboxRelayService.triggerAsync).toHaveBeenCalledTimes(1);
    });
  });
});
