import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { OutboxRelayService } from './outbox-relay.service';
import { OutboxEvent } from './schemas/outbox-event.schema';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';
import { OutboxEventType } from './enums/outbox-event-type.enum';
import { RedisService } from '../redis/redis.service';

describe('OutboxRelayService', () => {
  let service: OutboxRelayService;
  let mockOutboxModel: any;
  let mockRedisService: any;

  beforeEach(async () => {
    mockOutboxModel = {
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      }),
    };

    mockRedisService = {
      delByPattern: jest.fn().mockResolvedValue(undefined),
      publish: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OutboxRelayService,
        {
          provide: getModelToken(OutboxEvent.name),
          useValue: mockOutboxModel,
        },
        {
          provide: RedisService,
          useValue: mockRedisService,
        },
      ],
    }).compile();

    service = module.get<OutboxRelayService>(OutboxRelayService);
  });

  afterEach(() => {
    service.onModuleDestroy();
  });

  it('should claim pending events, invalidate caches, publish to Redis, and mark PROCESSED', async () => {
    const claimedEvent = {
      _id: 'evt-doc-1',
      eventId: 'uuid-1',
      aggregateType: 'Order',
      aggregateId: 'order-1',
      eventType: OutboxEventType.ORDER_CREATED,
      payload: { orderId: 'order-1', invalidateMenuItems: true },
      attempts: 1,
      maxAttempts: 5,
    };

    mockOutboxModel.findOneAndUpdate
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(claimedEvent) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });

    const processed = await service.processPendingBatch();

    expect(processed).toBe(1);
    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('orders:*');
    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('menu-items:*');
    expect(mockRedisService.publish).toHaveBeenCalledWith(
      'events:order',
      expect.objectContaining({
        eventId: 'uuid-1',
        eventType: OutboxEventType.ORDER_CREATED,
        aggregateId: 'order-1',
      }),
    );
    expect(mockOutboxModel.updateOne).toHaveBeenCalledWith(
      { _id: 'evt-doc-1' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: OutboxEventStatus.PROCESSED,
          lastError: null,
        }),
      }),
    );
  });

  it('should reschedule PENDING with backoff when dispatch fails before maxAttempts', async () => {
    const claimedEvent = {
      _id: 'evt-doc-2',
      eventId: 'uuid-2',
      aggregateType: 'Order',
      aggregateId: 'order-2',
      eventType: OutboxEventType.ORDER_UPDATED,
      payload: { orderId: 'order-2', invalidateMenuItems: false },
      attempts: 1,
      maxAttempts: 5,
    };

    mockOutboxModel.findOneAndUpdate
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(claimedEvent) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });
    mockRedisService.publish.mockRejectedValueOnce(new Error('Redis down'));

    await service.processPendingBatch();

    expect(mockOutboxModel.updateOne).toHaveBeenCalledWith(
      { _id: 'evt-doc-2' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: OutboxEventStatus.PENDING,
          lastError: 'Redis down',
        }),
      }),
    );
  });

  it('should mark FAILED (dead-letter) when attempts reach maxAttempts', async () => {
    const claimedEvent = {
      _id: 'evt-doc-3',
      eventId: 'uuid-3',
      aggregateType: 'Order',
      aggregateId: 'order-3',
      eventType: OutboxEventType.ORDER_DELETED,
      payload: { orderId: 'order-3', invalidateMenuItems: false },
      attempts: 5,
      maxAttempts: 5,
    };

    mockOutboxModel.findOneAndUpdate
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(claimedEvent) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });
    mockRedisService.publish.mockRejectedValueOnce(new Error('Permanent failure'));

    await service.processPendingBatch();

    expect(mockOutboxModel.updateOne).toHaveBeenCalledWith(
      { _id: 'evt-doc-3' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: OutboxEventStatus.FAILED,
          lastError: 'Permanent failure',
        }),
      }),
    );
  });
});
