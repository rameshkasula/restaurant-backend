import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { randomUUID } from 'crypto';
import {
  OutboxEvent,
  OutboxEventDocument,
} from './schemas/outbox-event.schema';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';
import { OutboxEventType } from './enums/outbox-event-type.enum';
import { toPlainObject } from '../utils/mongoose.util';

export interface CreateOutboxEventInput {
  aggregateType: string;
  aggregateId: string;
  eventType: OutboxEventType;
  payload: Record<string, any>;
  maxAttempts?: number;
}

@Injectable()
export class OutboxService {
  constructor(
    @InjectModel(OutboxEvent.name)
    private readonly outboxEventModel: Model<OutboxEventDocument>,
  ) {}

  async createEvent(
    input: CreateOutboxEventInput,
    session?: ClientSession,
  ): Promise<OutboxEventDocument> {
    const [created] = await this.outboxEventModel.create(
      [
        {
          eventId: randomUUID(),
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          payload: input.payload,
          status: OutboxEventStatus.PENDING,
          attempts: 0,
          maxAttempts: input.maxAttempts ?? 5,
          nextRetryAt: new Date(),
          processedAt: null,
          lastError: null,
        },
      ],
      session ? { session } : undefined,
    );
    return created;
  }

  async findEvents(
    status?: OutboxEventStatus,
    limit = 50,
  ): Promise<Record<string, any>[]> {
    const filter = status ? { status } : {};
    const safeLimit = Math.min(Math.max(limit || 50, 1), 200);
    const events = await this.outboxEventModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .lean()
      .exec();
    return toPlainObject(events);
  }

  async retryFailedEvents(): Promise<{ requeued: number }> {
    const result = await this.outboxEventModel
      .updateMany(
        { status: OutboxEventStatus.FAILED },
        {
          $set: {
            status: OutboxEventStatus.PENDING,
            attempts: 0,
            nextRetryAt: new Date(),
            lastError: null,
          },
        },
      )
      .exec();
    return { requeued: result.modifiedCount ?? 0 };
  }
}
