/* eslint-disable prettier/prettier */
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlanBillingCycle } from '../enums/plan-billing-cycle.enum';
import { PlanStatus } from '../enums/plan-status.enum';

export class CreatePlanDto {
  @ApiProperty({ example: 'Starter Plan' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Best for small restaurants' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ example: 999 })
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ enum: PlanBillingCycle, example: PlanBillingCycle.MONTHLY })
  @IsEnum(PlanBillingCycle)
  @IsOptional()
  billingCycle?: PlanBillingCycle;

  @ApiPropertyOptional({ example: ['Unlimited menu items', 'Analytics dashboard'] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  features?: string[];

  @ApiPropertyOptional({ enum: PlanStatus, example: PlanStatus.ACTIVE })
  @IsEnum(PlanStatus)
  @IsOptional()
  status?: PlanStatus;
}
