import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  OutboxEvent,
  OutboxEventDocument,
} from './schemas/outbox-event.schema';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';
import { RedisService } from '../redis/redis.service';
import { CACHE_PREFIX } from '../redis/redis.constants';

const POLL_INTERVAL_MS = 5000;
const BATCH_SIZE = 20;
const ORDER_EVENTS_CHANNEL = 'events:order';

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private pollTimer: NodeJS.Timeout | null = null;
  private isPolling = false;

  constructor(
    @InjectModel(OutboxEvent.name)
    private readonly outboxEventModel: Model<OutboxEventDocument>,
    private readonly redisService: RedisService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    this.pollTimer = setInterval(() => {
      void this.processPendingBatch();
    }, POLL_INTERVAL_MS);
    this.pollTimer.unref?.();
    this.logger.log(
      `Outbox relay worker started (interval=${POLL_INTERVAL_MS}ms)`,
    );
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  triggerAsync(): void {
    setImmediate(() => {
      void this.processPendingBatch();
    });
  }

  async processPendingBatch(maxEvents = BATCH_SIZE): Promise<number> {
    if (this.isPolling) {
      return 0;
    }
    this.isPolling = true;
    let processedCount = 0;

    try {
      for (let i = 0; i < maxEvents; i++) {
        const event = await this.claimNextPendingEvent();
        if (!event) {
          break;
        }
        await this.dispatchAndFinalize(event);
        processedCount++;
      }
    } catch (err) {
      this.logger.error(
        `Outbox relay batch error: ${(err as Error).message}`,
        (err as Error).stack,
      );
    } finally {
      this.isPolling = false;
    }

    return processedCount;
  }

  private async claimNextPendingEvent(): Promise<OutboxEventDocument | null> {
    return this.outboxEventModel
      .findOneAndUpdate(
        {
          status: OutboxEventStatus.PENDING,
          nextRetryAt: { $lte: new Date() },
        },
        {
          $set: { status: OutboxEventStatus.PROCESSING },
          $inc: { attempts: 1 },
        },
        {
          sort: { createdAt: 1 },
          new: true,
        },
      )
      .exec();
  }

  private async dispatchAndFinalize(event: OutboxEventDocument): Promise<void> {
    try {
      await this.handleEvent(event);

      await this.outboxEventModel
        .updateOne(
          { _id: event._id },
          {
            $set: {
              status: OutboxEventStatus.PROCESSED,
              processedAt: new Date(),
              lastError: null,
            },
          },
        )
        .exec();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const exhausted = event.attempts >= event.maxAttempts;
      const backoffMs = Math.min(2 ** event.attempts * 1000, 60_000);

      await this.outboxEventModel
        .updateOne(
          { _id: event._id },
          {
            $set: {
              status: exhausted
                ? OutboxEventStatus.FAILED
                : OutboxEventStatus.PENDING,
              nextRetryAt: new Date(Date.now() + backoffMs),
              lastError: errorMessage,
            },
          },
        )
        .exec();

      this.logger.warn(
        `Outbox event ${event.eventId} (${event.eventType}) failed (attempt ${event.attempts}/${event.maxAttempts}): ${errorMessage}`,
      );
    }
  }

  private async handleEvent(event: OutboxEventDocument): Promise<void> {
    const cacheInvalidations: Promise<void>[] = [
      this.redisService.delByPattern(`${CACHE_PREFIX.ORDERS}:*`),
    ];

    if (event.payload?.invalidateMenuItems) {
      cacheInvalidations.push(
        this.redisService.delByPattern(`${CACHE_PREFIX.MENU_ITEMS}:*`),
      );
    }

    await Promise.all(cacheInvalidations);

    await this.redisService.publish(ORDER_EVENTS_CHANNEL, {
      eventId: event.eventId,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      eventType: event.eventType,
      payload: event.payload,
      occurredAt: new Date().toISOString(),
    });
  }
}
