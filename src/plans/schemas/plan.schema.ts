/* eslint-disable prettier/prettier */
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { PlanBillingCycle } from '../enums/plan-billing-cycle.enum';
import { PlanStatus } from '../enums/plan-status.enum';

export type PlanDocument = HydratedDocument<Plan>;

@Schema({ timestamps: true, versionKey: false })
export class Plan {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ type: String, default: null })
  description: string | null;

  @Prop({ required: true, type: Number, min: 0 })
  price: number;

  @Prop({
    type: String,
    enum: PlanBillingCycle,
    default: PlanBillingCycle.MONTHLY,
  })
  billingCycle: PlanBillingCycle;

  @Prop({ type: [String], default: [] })
  features: string[];

  @Prop({ required: true, default: true })
  isActive: boolean;

  @Prop({ required: true, default: false })
  isDeleted: boolean;

  @Prop({
    type: String,
    enum: PlanStatus,
    default: PlanStatus.ACTIVE,
  })
  status: PlanStatus;
}

export const PlanSchema = SchemaFactory.createForClass(Plan);
