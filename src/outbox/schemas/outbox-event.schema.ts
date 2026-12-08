import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';
import { OutboxEventStatus } from '../enums/outbox-event-status.enum';
import { OutboxEventType } from '../enums/outbox-event-type.enum';

export type OutboxEventDocument = OutboxEvent & Document;

@Schema({ timestamps: true, collection: 'outbox_events' })
export class OutboxEvent {
  @Prop({ required: true, unique: true, index: true })
  eventId: string;

  @Prop({ required: true, index: true })
  aggregateType: string;

  @Prop({ required: true, index: true })
  aggregateId: string;

  @Prop({ required: true, type: String, enum: OutboxEventType })
  eventType: OutboxEventType;

  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  payload: Record<string, any>;

  @Prop({
    required: true,
    type: String,
    enum: OutboxEventStatus,
    default: OutboxEventStatus.PENDING,
  })
  status: OutboxEventStatus;

  @Prop({ required: true, default: 0 })
  attempts: number;

  @Prop({ required: true, default: 5 })
  maxAttempts: number;

  @Prop({ type: Date, required: true, default: () => new Date() })
  nextRetryAt: Date;

  @Prop({ type: Date, default: null })
  processedAt: Date | null;

  @Prop({ type: String, default: null })
  lastError: string | null;
}

export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);

OutboxEventSchema.index({ status: 1, nextRetryAt: 1, createdAt: 1 });
