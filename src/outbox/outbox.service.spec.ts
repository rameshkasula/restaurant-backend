import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { OutboxService } from './outbox.service';
import { OutboxEvent } from './schemas/outbox-event.schema';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';
import { OutboxEventType } from './enums/outbox-event-type.enum';

describe('OutboxService', () => {
  let service: OutboxService;
  let mockOutboxModel: any;

  beforeEach(async () => {
    const mockFindChain = {
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };

    mockOutboxModel = {
      create: jest.fn().mockImplementation((docs: any[]) =>
        Promise.resolve(
          docs.map((d, idx) => ({ _id: `outbox-${idx + 1}`, ...d })),
        ),
      ),
      find: jest.fn().mockReturnValue(mockFindChain),
      updateMany: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 3 }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OutboxService,
        {
          provide: getModelToken(OutboxEvent.name),
          useValue: mockOutboxModel,
        },
      ],
    }).compile();

    service = module.get<OutboxService>(OutboxService);
  });

  it('should create a PENDING outbox event inside the provided session', async () => {
    const fakeSession: any = { id: 'session-1' };
    const created = await service.createEvent(
      {
        aggregateType: 'Order',
        aggregateId: 'order-123',
        eventType: OutboxEventType.ORDER_CREATED,
        payload: { orderId: 'order-123', total: 500 },
      },
      fakeSession,
    );

    expect(mockOutboxModel.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          eventId: expect.any(String),
          aggregateType: 'Order',
          aggregateId: 'order-123',
          eventType: OutboxEventType.ORDER_CREATED,
          payload: { orderId: 'order-123', total: 500 },
          status: OutboxEventStatus.PENDING,
          attempts: 0,
          maxAttempts: 5,
        }),
      ],
      { session: fakeSession },
    );
    expect(created.aggregateId).toBe('order-123');
  });

  it('should create an outbox event without session option when session is omitted', async () => {
    await service.createEvent({
      aggregateType: 'Order',
      aggregateId: 'order-456',
      eventType: OutboxEventType.ORDER_UPDATED,
      payload: { orderId: 'order-456' },
      maxAttempts: 3,
    });

    expect(mockOutboxModel.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          aggregateId: 'order-456',
          maxAttempts: 3,
        }),
      ],
      undefined,
    );
  });

  it('should filter by status and clamp limit in findEvents', async () => {
    const chain = {
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([{ _id: '1', status: 'PENDING' }]),
    };
    mockOutboxModel.find.mockReturnValueOnce(chain);

    const results = await service.findEvents(OutboxEventStatus.PENDING, 999);

    expect(mockOutboxModel.find).toHaveBeenCalledWith({
      status: OutboxEventStatus.PENDING,
    });
    expect(chain.limit).toHaveBeenCalledWith(200);
    expect(results).toHaveLength(1);
  });

  it('should requeue FAILED events back to PENDING', async () => {
    const result = await service.retryFailedEvents();

    expect(mockOutboxModel.updateMany).toHaveBeenCalledWith(
      { status: OutboxEventStatus.FAILED },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: OutboxEventStatus.PENDING,
          attempts: 0,
          lastError: null,
        }),
      }),
    );
    expect(result).toEqual({ requeued: 3 });
  });
});
