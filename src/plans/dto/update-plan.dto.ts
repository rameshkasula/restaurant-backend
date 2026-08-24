/* eslint-disable prettier/prettier */
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PlanBillingCycle } from '../enums/plan-billing-cycle.enum';
import { PlanStatus } from '../enums/plan-status.enum';

export class UpdatePlanDto {
  @ApiPropertyOptional({ example: 'Pro Plan' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ example: 'Best for growing restaurants' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ example: 1999 })
  @IsNumber()
  @Min(0)
  @IsOptional()
  price?: number;

  @ApiPropertyOptional({ enum: PlanBillingCycle })
  @IsEnum(PlanBillingCycle)
  @IsOptional()
  billingCycle?: PlanBillingCycle;

  @ApiPropertyOptional({ example: ['Priority support', 'Custom branding'] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  features?: string[];

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: PlanStatus })
  @IsEnum(PlanStatus)
  @IsOptional()
  status?: PlanStatus;
}
