import { Test, TestingModule } from '@nestjs/testing';
import { OutboxController } from './outbox.controller';
import { OutboxService } from './outbox.service';
import { OutboxRelayService } from './outbox-relay.service';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';

describe('OutboxController', () => {
  let controller: OutboxController;
  let mockOutboxService: any;
  let mockOutboxRelayService: any;

  beforeEach(async () => {
    mockOutboxService = {
      findEvents: jest.fn().mockResolvedValue([]),
      retryFailedEvents: jest.fn().mockResolvedValue({ requeued: 2 }),
    };

    mockOutboxRelayService = {
      processPendingBatch: jest.fn().mockResolvedValue(4),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OutboxController],
      providers: [
        { provide: OutboxService, useValue: mockOutboxService },
        { provide: OutboxRelayService, useValue: mockOutboxRelayService },
      ],
    }).compile();

    controller = module.get<OutboxController>(OutboxController);
  });

  it('should list outbox events with status and parsed limit', async () => {
    await controller.findEvents(OutboxEventStatus.PENDING, '25');
    expect(mockOutboxService.findEvents).toHaveBeenCalledWith(
      OutboxEventStatus.PENDING,
      25,
    );
  });

  it('should trigger relay batch processing', async () => {
    await expect(controller.processPending()).resolves.toEqual({
      processed: 4,
    });
    expect(mockOutboxRelayService.processPendingBatch).toHaveBeenCalledTimes(1);
  });

  it('should retry failed outbox events', async () => {
    await expect(controller.retryFailed()).resolves.toEqual({ requeued: 2 });
    expect(mockOutboxService.retryFailedEvents).toHaveBeenCalledTimes(1);
  });
});
