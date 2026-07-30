import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CustomerDocument = Customer & Document;

@Schema({ timestamps: true })
export class Customer {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, unique: true, index: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: false, trim: true })
  phone?: string;

  @Prop({ required: false })
  otp?: string;

  @Prop({ required: false })
  otpExpiresAt?: Date;

  @Prop({ type: [String], default: [] })
  refreshTokens: string[];

  @Prop({ required: true, default: false })
  isDeleted: boolean;
}

export const CustomerSchema = SchemaFactory.createForClass(Customer);
