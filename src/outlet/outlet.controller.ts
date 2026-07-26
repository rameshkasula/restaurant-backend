/* eslint-disable prettier/prettier */
import { Controller, Get, Post, Patch, Delete, Param, Body, Query } from '@nestjs/common';
import { OutletService } from './outlet.service';
import { CreateOutletDto } from './dto/create-outlet.dto';
import { UpdateOutletDto } from './dto/update-outlet.dto';

@Controller('outlet')
export class OutletController {
  constructor(private readonly outletService: OutletService) {}

  @Post()
  create(@Body() createOutletDto: CreateOutletDto) {
    return this.outletService.create(createOutletDto);
  }

  @Get()
  findAll(
    @Query('includeDeleted') includeDeleted?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('skip') skip?: string,
  ) {
    const shouldIncludeDeleted = includeDeleted === 'true';
    const pageNum = page !== undefined ? Number(page) : 1;
    const limitNum = limit !== undefined ? Number(limit) : 10;
    const skipNum = skip !== undefined ? Number(skip) : undefined;
    return this.outletService.findAll(
      shouldIncludeDeleted,
      pageNum,
      limitNum,
      skipNum,
    );
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Query('includeDeleted') includeDeleted?: string) {
    const shouldIncludeDeleted = includeDeleted === 'true';
    return this.outletService.findOne(id, shouldIncludeDeleted);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateOutletDto: UpdateOutletDto) {
    return this.outletService.update(id, updateOutletDto);
  }

  @Patch(':id/status')
  updateStatus(@Param('id') id: string, @Body('status') status: string) {
    return this.outletService.updateStatus(id, status);
  }

  @Delete(':id')
  softDelete(@Param('id') id: string) {
    return this.outletService.softDelete(id);
  }

  @Post(':id/restore')
  restore(@Param('id') id: string) {
    return this.outletService.restore(id);
  }
}
