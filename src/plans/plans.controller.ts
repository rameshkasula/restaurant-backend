/* eslint-disable prettier/prettier */
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { PlansService } from './plans.service';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';

@ApiTags('Plans')
@Controller('plans')
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Post('seed-defaults')
  @ApiOperation({
    summary: 'Seed or reset default launch pricing plans (Starter, Growth, Business)',
  })
  seedDefaults() {
    return this.plansService.seedDefaultPlans();
  }

  @Post()
  @ApiOperation({ summary: 'Create a new plan' })
  create(@Body() createPlanDto: CreatePlanDto) {
    return this.plansService.create(createPlanDto);
  }

  @Get()
  @ApiOperation({ summary: 'List all plans (paginated)' })
  @ApiQuery({ name: 'includeDeleted', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(
    @Query('includeDeleted') includeDeleted?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.plansService.findAll(
      includeDeleted === 'true',
      page !== undefined ? Number(page) : 1,
      limit !== undefined ? Number(limit) : 10,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single plan by ID' })
  @ApiQuery({ name: 'includeDeleted', required: false, type: String })
  findOne(
    @Param('id') id: string,
    @Query('includeDeleted') includeDeleted?: string,
  ) {
    return this.plansService.findOne(id, includeDeleted === 'true');
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a plan' })
  update(@Param('id') id: string, @Body() updatePlanDto: UpdatePlanDto) {
    return this.plansService.update(id, updatePlanDto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update plan status (active / inactive)' })
  updateStatus(@Param('id') id: string, @Body('status') status: string) {
    return this.plansService.updateStatus(id, status);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete a plan' })
  softDelete(@Param('id') id: string) {
    return this.plansService.softDelete(id);
  }

  @Post(':id/restore')
  @ApiOperation({ summary: 'Restore a soft-deleted plan' })
  restore(@Param('id') id: string) {
    return this.plansService.restore(id);
  }
}
