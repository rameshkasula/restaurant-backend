import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { OrderService } from './order.service';
import { Order } from './schemas/order.schema';
import { MenuItem } from '../menu-item/schemas/menu-item.schema';
import { RedisService } from '../redis/redis.service';
import dayjs from 'dayjs';

describe('OrderService', () => {
  let service: OrderService;
  let mockOrderModel: any;

  beforeEach(async () => {
    const mockQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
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
        exec: jest.fn().mockResolvedValue(null),
      }),
      findOneAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      countDocuments: jest.fn().mockReturnValue(mockCountQuery),
      aggregate: mockAggregate,
      create: jest.fn(),
      save: jest.fn(),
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
          useValue: {
            updateOne: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue(null),
            }),
          },
        },
        {
          provide: RedisService,
          useValue: {
            getOrSet: jest.fn(
              (_key: string, _ttl: number, fn: () => Promise<any>) => fn(),
            ),
            del: jest.fn().mockResolvedValue(undefined),
            delByPattern: jest.fn().mockResolvedValue(undefined),
          },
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
});
