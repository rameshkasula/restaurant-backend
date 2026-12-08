/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable prettier/prettier */
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MenuItem, MenuItemDocument } from './schemas/menu-item.schema';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { MenuItemStatus } from './enums/menu-item-status.enum';
import { toPlainObject } from '../utils/mongoose.util';
import { Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class MenuItemService {
  private readonly logger = new Logger(MenuItemService.name);
  constructor(
    @InjectModel(MenuItem.name)
    private readonly menuItemModel: Model<MenuItemDocument>,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(): Promise<void> {
    await this.redisService.delByPattern(`${CACHE_PREFIX.MENU_ITEMS}:*`);
  }

  async create(createMenuItemDto: CreateMenuItemDto): Promise<any> {
    const createdMenuItem = new this.menuItemModel(createMenuItemDto);
    const saved = await createdMenuItem.save();
    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async bulkCreate(createMenuItemDtos: CreateMenuItemDto[]): Promise<any[]> {
    const createdMenuItems =
      await this.menuItemModel.insertMany(createMenuItemDtos);
    await this.invalidateCache();
    return toPlainObject(createdMenuItems);
  }

  async findAll(outletId?: string, includeDeleted = false): Promise<any[]> {
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.MENU_ITEMS,
      'list',
      outletId,
      includeDeleted,
    );
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.MENU_ITEMS,
      async () => {
        const filter: any = {};
        if (!includeDeleted) {
          filter.isDeleted = false;
        }
        if (outletId) {
          filter.outletId = { $in: [outletId, new Types.ObjectId(outletId)] };
        }
        const items = await this.menuItemModel.collection
          .find(filter)
          .toArray();

        return toPlainObject(items);
      },
    );
  }

  async findOne(id: string): Promise<any> {
    const cacheKey = buildCacheKey(CACHE_PREFIX.MENU_ITEMS, 'id', id);
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.MENU_ITEMS,
      async () => {
        const menuItem = await this.menuItemModel
          .findOne({ _id: id, isDeleted: false })
          .exec();
        if (!menuItem) {
          throw new NotFoundException(`MenuItem with ID ${id} not found`);
        }
        return toPlainObject(menuItem);
      },
    );
  }

  async update(id: string, updateMenuItemDto: UpdateMenuItemDto): Promise<any> {
    const updatedMenuItem = await this.menuItemModel
      .findOneAndUpdate({ _id: id, isDeleted: false }, updateMenuItemDto, {
        new: true,
      })
      .exec();
    if (!updatedMenuItem) {
      throw new NotFoundException(`MenuItem with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updatedMenuItem);
  }

  async updateStatus(id: string, status: MenuItemStatus): Promise<any> {
    const updatedMenuItem = await this.menuItemModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { status },
        { new: true },
      )
      .exec();
    if (!updatedMenuItem) {
      throw new NotFoundException(`MenuItem with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updatedMenuItem);
  }

  async softDelete(id: string): Promise<{ message: string }> {
    const menuItem = await this.menuItemModel
      .findOneAndUpdate({ _id: id, isDeleted: false }, { isDeleted: true })
      .exec();
    if (!menuItem) {
      throw new NotFoundException(`MenuItem with ID ${id} not found`);
    }
    await this.invalidateCache();
    return { message: `MenuItem with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    const menuItem = await this.menuItemModel
      .findOneAndUpdate(
        { _id: id, isDeleted: true },
        { isDeleted: false },
        { new: true },
      )
      .exec();
    if (!menuItem) {
      throw new NotFoundException(`Deleted MenuItem with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(menuItem);
  }
}
