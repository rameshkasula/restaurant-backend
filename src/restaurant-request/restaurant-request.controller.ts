/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable prettier/prettier */
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { RestaurantRequestService } from './restaurant-request.service';
import { CreateRestaurantRequestDto } from './dto/create-restaurant-request.dto';
import { UpdateRestaurantRequestDto } from './dto/update-restaurant-request.dto';
import { RestaurantRequestResponseDto } from './dto/restaurant-request-response.dto';
import { UpdateRestaurantRequestStatusDto } from './dto/update-restaurant-request-status.dto';
import { ParseObjectIdPipe } from '../utils/parse-object-id.pipe';

@ApiTags('Restaurant Requests')
@Controller('restaurant-requests')
export class RestaurantRequestController {
  constructor(private readonly service: RestaurantRequestService) {}

  // POST /api/v1/restaurant-requests
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Submit a new restaurant partner request' })
  @ApiResponse({
    status: 201,
    description: 'Request created successfully.',
    type: RestaurantRequestResponseDto,
  })
  @ApiResponse({ status: 409, description: 'Email or phone already exists.' })
  async create(@Body() dto: CreateRestaurantRequestDto) {
    return this.service.create(dto);
  }

  // GET /api/v1/restaurant-requests
  @Get()
  @ApiOperation({ summary: 'Get all restaurant partner requests' })
  @ApiResponse({
    status: 200,
    description: 'List of all requests.',
    type: [RestaurantRequestResponseDto],
  })
  async findAll(
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('status') status: string,
    @Query('search') search: string,
  ) {
    const data = await this.service.findAll({
      page,
      limit,
      status,
      search,
    });
    return data;
  }

  // GET /api/v1/restaurant-requests/:id
  @Get(':id')
  @ApiOperation({ summary: 'Get a single restaurant request by ID' })
  @ApiResponse({
    status: 200,
    description: 'Request found.',
    type: RestaurantRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Request not found.' })
  async findOne(@Param('id', ParseObjectIdPipe) id: string) {
    return this.service.findOne(id);
  }

  // PATCH /api/v1/restaurant-requests/:id
  @Patch(':id')
  @ApiOperation({ summary: 'Update a restaurant request by ID' })
  @ApiResponse({
    status: 200,
    description: 'Request updated successfully.',
    type: RestaurantRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Request not found.' })
  @ApiResponse({ status: 409, description: 'Email or phone already exists.' })
  async update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateRestaurantRequestDto,
  ) {
    return this.service.update(id, dto);
  }

  // PATCH /api/v1/restaurant-requests/:id/status
  @Patch(':id/status')
  @ApiOperation({ summary: 'Update the status of a restaurant request by ID' })
  @ApiResponse({
    status: 200,
    description: 'Request status updated successfully.',
    type: RestaurantRequestResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Request not found.' })
  async updateStatus(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateRestaurantRequestStatusDto,
  ) {
    return this.service.updateStatus(id, dto.status);
  }

  // DELETE /api/v1/restaurant-requests/:id
  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete a restaurant request by ID' })
  @ApiResponse({ status: 200, description: 'Request deleted successfully.' })
  @ApiResponse({ status: 404, description: 'Request not found.' })
  remove(@Param('id', ParseObjectIdPipe) id: string) {
    return this.service.remove(id);
  }
}
