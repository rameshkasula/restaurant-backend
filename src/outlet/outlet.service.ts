/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable prettier/prettier */
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { Outlet, OutletDocument } from './schemas/outlet.schema';
import { CreateOutletDto } from './dto/create-outlet.dto';
import { UpdateOutletDto } from './dto/update-outlet.dto';
import { OrganizationService } from '../organization/organization.service';
import { PlansService } from '../plans/plans.service';
import { toPlainObject } from '../utils/mongoose.util';
import { OutletStatus } from './enums/outlet-status.enum';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class OutletService {
  constructor(
    @InjectModel(Outlet.name)
    private readonly outletModel: Model<OutletDocument>,
    private readonly organizationService: OrganizationService,
    private readonly plansService: PlansService,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(): Promise<void> {
    await Promise.all([
      this.redisService.delByPattern(`${CACHE_PREFIX.OUTLETS}:*`),
      this.redisService.delByPattern(`${CACHE_PREFIX.AUTH_PROFILE}:*`),
    ]);
  }

  async create(createOutletDto: CreateOutletDto): Promise<any> {
    if (createOutletDto.organizationId) {
      await this.organizationService.findOne(createOutletDto.organizationId);
    }

    if (createOutletDto.planId) {
      await this.plansService.findOne(createOutletDto.planId);
    }

    const newOutlet = new this.outletModel({
      organizationId: createOutletDto.organizationId || null,
      name: createOutletDto.name,
      address: createOutletDto.address,
      isCustomerapp: createOutletDto.isCustomerapp ?? false,
      gstin: createOutletDto.gstin || null,
      pan: createOutletDto.pan || null,
      planId: createOutletDto.planId || null,
      status: createOutletDto.status || undefined,
      categories: createOutletDto.categories !== undefined ? createOutletDto.categories : undefined,
    });

    const saved = await newOutlet.save();
    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async findAll(
    includeDeleted = false,
    page = 1,
    limit = 10,
    skip?: number,
  ): Promise<any> {
    const query = includeDeleted ? {} : { isDeleted: false };

    const effectiveLimit = !isNaN(limit) && limit > 0 ? limit : 10;
    let effectiveSkip = 0;
    let effectivePage = 1;

    if (skip !== undefined && !isNaN(skip)) {
      effectiveSkip = skip;
      effectivePage = Math.floor(effectiveSkip / effectiveLimit) + 1;
    } else {
      effectivePage = !isNaN(page) && page > 0 ? page : 1;
      effectiveSkip = (effectivePage - 1) * effectiveLimit;
    }

    const cacheKey = buildCacheKey(
      CACHE_PREFIX.OUTLETS,
      'list',
      includeDeleted,
      effectivePage,
      effectiveLimit,
      effectiveSkip,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.OUTLETS, async () => {
      const [outlets, total] = await Promise.all([
        this.outletModel
          .find(query)
          .skip(effectiveSkip)
          .limit(effectiveLimit)
          .populate('organizationId')
          .lean()
          .exec(),
        this.outletModel.countDocuments(query).exec(),
      ]);

      return {
        data: toPlainObject(outlets),
        pagination: {
          total,
          page: effectivePage,
          limit: effectiveLimit,
          skip: effectiveSkip,
          totalPages: Math.ceil(total / effectiveLimit),
        },
      };
    });
  }

  async findOne(id: string, includeDeleted = false): Promise<any> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`Outlet with ID ${id} not found`);
    }
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.OUTLETS,
      'id',
      id,
      includeDeleted,
    );
    return this.redisService.getOrSet(cacheKey, CACHE_TTL.OUTLETS, async () => {
      const query = includeDeleted
        ? { _id: id }
        : { _id: id, isDeleted: false };
      const outlet = await this.outletModel.findOne(query).lean().exec();
      if (!outlet) {
        throw new NotFoundException(`Outlet with ID ${id} not found`);
      }
      return toPlainObject(outlet);
    });
  }

  async update(id: string, updateOutletDto: UpdateOutletDto): Promise<any> {
    const outlet = await this.outletModel
      .findOne({ _id: id, isDeleted: false })
      .lean()
      .exec();

    if (!outlet) {
      throw new NotFoundException(`Outlet with ID ${id} not found`);
    }

    if (updateOutletDto.organizationId) {
      await this.organizationService.findOne(updateOutletDto.organizationId);
    }

    if (updateOutletDto.planId) {
      await this.plansService.findOne(updateOutletDto.planId);
    }

    const updated = await this.outletModel
      .findByIdAndUpdate(
        id,
        {
          organizationId:
            updateOutletDto.organizationId !== undefined
              ? updateOutletDto.organizationId || null
              : outlet.organizationId,
          name: updateOutletDto.name ?? outlet.name,
          address: updateOutletDto.address ?? outlet.address,
          isCustomerapp: updateOutletDto.isCustomerapp ?? outlet.isCustomerapp,
          gstin:
            updateOutletDto.gstin !== undefined
              ? updateOutletDto.gstin || null
              : outlet.gstin,
          pan:
            updateOutletDto.pan !== undefined
              ? updateOutletDto.pan || null
              : outlet.pan,
          planId:
            updateOutletDto.planId !== undefined
              ? updateOutletDto.planId || null
              : outlet.planId,
          status:
            updateOutletDto.status !== undefined
              ? updateOutletDto.status
              : outlet.status,
          categories:
            updateOutletDto.categories !== undefined
              ? updateOutletDto.categories
              : outlet.categories,
        },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Outlet with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async updateStatus(id: string, status: string): Promise<any> {
    const normalizedStatus = status?.toLowerCase() as OutletStatus;
    if (!Object.values(OutletStatus).includes(normalizedStatus)) {
      throw new BadRequestException(`Invalid status value: ${status}`);
    }

    await this.findOne(id); // Throws 404 if not found or soft-deleted

    const updated = await this.outletModel
      .findByIdAndUpdate(
        id,
        { status: normalizedStatus },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Outlet with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async softDelete(id: string): Promise<{ message: string }> {
    await this.findOne(id); // Throws 404 if not found or already deleted
    await this.outletModel.findByIdAndUpdate(id, { isDeleted: true }).exec();
    await this.invalidateCache();
    return { message: `Outlet with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    const outlet = await this.findOne(id, true); // Find including deleted
    if (!outlet.isDeleted) {
      return outlet;
    }
    const restored = await this.outletModel
      .findByIdAndUpdate(id, { isDeleted: false }, { returnDocument: 'after' })
      .lean()
      .exec();
    if (!restored) {
      throw new NotFoundException(`Outlet with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(restored);
  }
}
