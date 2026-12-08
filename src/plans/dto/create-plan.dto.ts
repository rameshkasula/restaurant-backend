/* eslint-disable prettier/prettier */
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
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
  @ApiPropertyOptional({ example: 'starter' })
  @IsString()
  @IsOptional()
  slug?: string;

  @ApiProperty({ example: 'Starter' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Best for single-outlet restaurants' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ example: 'Launch offer' })
  @IsString()
  @IsOptional()
  badge?: string | null;

  @ApiProperty({ example: 599 })
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ example: 'INR' })
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ example: '₹' })
  @IsString()
  @IsOptional()
  currencySymbol?: string;

  @ApiPropertyOptional({ enum: PlanBillingCycle, example: PlanBillingCycle.MONTHLY })
  @IsEnum(PlanBillingCycle)
  @IsOptional()
  billingCycle?: PlanBillingCycle;

  @ApiPropertyOptional({ example: ['QR digital menu', 'Table-based ordering'] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  features?: string[];

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  isRecommended?: boolean;

  @ApiPropertyOptional({ example: 1, nullable: true })
  @IsInt()
  @Min(1)
  @IsOptional()
  maxOutlets?: number | null;

  @ApiPropertyOptional({ example: 1 })
  @IsInt()
  @Min(0)
  @IsOptional()
  displayOrder?: number;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isPublic?: boolean;

  @ApiPropertyOptional({ enum: PlanStatus, example: PlanStatus.ACTIVE })
  @IsEnum(PlanStatus)
  @IsOptional()
  status?: PlanStatus;
}
