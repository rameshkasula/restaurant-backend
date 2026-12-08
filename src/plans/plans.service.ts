/* eslint-disable prettier/prettier */
import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { Plan, PlanDocument } from './schemas/plan.schema';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { PlanStatus } from './enums/plan-status.enum';
import { toPlainObject } from '../utils/mongoose.util';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class PlansService {
  constructor(
    @InjectModel(Plan.name)
    private readonly planModel: Model<PlanDocument>,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(): Promise<void> {
    await this.redisService.delByPattern(`${CACHE_PREFIX.PLANS}:*`);
  }

  async create(createPlanDto: CreatePlanDto): Promise<any> {
    const plan = new this.planModel({
      name: createPlanDto.name,
      description: createPlanDto.description ?? null,
      price: createPlanDto.price,
      billingCycle: createPlanDto.billingCycle,
      features: createPlanDto.features ?? [],
      status: createPlanDto.status,
    });
    const saved = await plan.save();
    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async findAll(
    includeDeleted = false,
    page = 1,
    limit = 10,
  ): Promise<any> {
    const query = includeDeleted ? {} : { isDeleted: false };

    const effectiveLimit = !isNaN(limit) && limit > 0 ? limit : 10;
    const effectivePage = !isNaN(page) && page > 0 ? page : 1;
    const effectiveSkip = (effectivePage - 1) * effectiveLimit;

    const cacheKey = buildCacheKey(
      CACHE_PREFIX.PLANS,
      'list',
      includeDeleted,
      effectivePage,
      effectiveLimit,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.PLANS, async () => {
      const [plans, total] = await Promise.all([
        this.planModel
          .find(query)
          .skip(effectiveSkip)
          .limit(effectiveLimit)
          .lean()
          .exec(),
        this.planModel.countDocuments(query).exec(),
      ]);

      return {
        data: toPlainObject(plans),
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
      throw new NotFoundException(`Plan with ID ${id} not found`);
    }
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.PLANS,
      'id',
      id,
      includeDeleted,
    );
    return this.redisService.getOrSet(cacheKey, CACHE_TTL.PLANS, async () => {
      const query = includeDeleted
        ? { _id: id }
        : { _id: id, isDeleted: false };
      const plan = await this.planModel.findOne(query).lean().exec();
      if (!plan) {
        throw new NotFoundException(`Plan with ID ${id} not found`);
      }
      return toPlainObject(plan);
    });
  }

  async update(id: string, updatePlanDto: UpdatePlanDto): Promise<any> {
    const plan = await this.planModel
      .findOne({ _id: id, isDeleted: false })
      .lean()
      .exec();

    if (!plan) {
      throw new NotFoundException(`Plan with ID ${id} not found`);
    }

    const updated = await this.planModel
      .findByIdAndUpdate(
        id,
        {
          name: updatePlanDto.name ?? plan.name,
          description:
            updatePlanDto.description !== undefined
              ? updatePlanDto.description ?? null
              : plan.description,
          price: updatePlanDto.price ?? plan.price,
          billingCycle: updatePlanDto.billingCycle ?? plan.billingCycle,
          features: updatePlanDto.features ?? plan.features,
          isActive: updatePlanDto.isActive ?? plan.isActive,
          status: updatePlanDto.status ?? plan.status,
        },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Plan with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async updateStatus(id: string, status: string): Promise<any> {
    const normalizedStatus = status?.toLowerCase() as PlanStatus;
    if (!Object.values(PlanStatus).includes(normalizedStatus)) {
      throw new BadRequestException(`Invalid status value: ${status}`);
    }

    await this.findOne(id); // throws 404 if not found / deleted

    const updated = await this.planModel
      .findByIdAndUpdate(
        id,
        { status: normalizedStatus },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Plan with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async softDelete(id: string): Promise<{ message: string }> {
    await this.findOne(id); // throws 404 if already deleted
    await this.planModel.findByIdAndUpdate(id, { isDeleted: true }).exec();
    await this.invalidateCache();
    return { message: `Plan with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    const plan = await this.findOne(id, true); // include deleted
    if (!plan.isDeleted) {
      return plan;
    }
    const restored = await this.planModel
      .findByIdAndUpdate(
        id,
        { isDeleted: false },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();
    if (!restored) {
      throw new NotFoundException(`Plan with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(restored);
  }
}
