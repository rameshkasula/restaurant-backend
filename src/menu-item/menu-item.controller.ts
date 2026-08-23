import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { MenuItemService } from './menu-item.service';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { UpdateMenuItemStatusDto } from './dto/update-menu-item-status.dto';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
@Controller('menu-item')
export class MenuItemController {
  constructor(private readonly menuItemService: MenuItemService) {}

  @Post()
  create(@Body() createMenuItemDto: CreateMenuItemDto) {
    return this.menuItemService.create(createMenuItemDto);
  }

  @Post('bulk')
  bulkCreate(@Body() createMenuItemDtos: CreateMenuItemDto[]) {
    return this.menuItemService.bulkCreate(createMenuItemDtos);
  }

  @Get()
  @ApiOperation({ summary: 'Get all menu items' })
  @ApiResponse({
    status: 200,
    description: 'List of all menu items.',
  })
  findAll(
    @Query('outletId') outletId?: string,
    @Query('includeDeleted') includeDeleted?: string,
  ) {
    return this.menuItemService.findAll(outletId, includeDeleted === 'true');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single menu item by ID' })
  @ApiResponse({
    status: 200,
    description: 'Menu item found.',
  })
  @ApiResponse({ status: 404, description: 'Menu item not found.' })
  findOne(@Param('id') id: string) {
    return this.menuItemService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a menu item by ID' })
  @ApiResponse({
    status: 200,
    description: 'Menu item updated successfully.',
  })
  @ApiResponse({ status: 404, description: 'Menu item not found.' })
  update(
    @Param('id') id: string,
    @Body() updateMenuItemDto: UpdateMenuItemDto,
  ) {
    return this.menuItemService.update(id, updateMenuItemDto);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() updateMenuItemStatusDto: UpdateMenuItemStatusDto,
  ) {
    return this.menuItemService.updateStatus(
      id,
      updateMenuItemStatusDto.status,
    );
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.menuItemService.softDelete(id);
  }

  @Post(':id/restore')
  restore(@Param('id') id: string) {
    return this.menuItemService.restore(id);
  }
}
