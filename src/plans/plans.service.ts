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
import {
  DEFAULT_LAUNCH_PLANS,
  LAUNCH_PRICING_META,
} from './constants/launch-pricing.constants';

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
    const derivedSlug =
      createPlanDto.slug?.toLowerCase().trim() ||
      createPlanDto.name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

    const plan = new this.planModel({
      slug: derivedSlug,
      name: createPlanDto.name,
      description: createPlanDto.description ?? null,
      badge: createPlanDto.badge ?? null,
      price: createPlanDto.price,
      currency: createPlanDto.currency ?? 'INR',
      currencySymbol: createPlanDto.currencySymbol ?? '₹',
      billingCycle: createPlanDto.billingCycle,
      features: createPlanDto.features ?? [],
      isRecommended: createPlanDto.isRecommended ?? false,
      maxOutlets:
        createPlanDto.maxOutlets !== undefined ? createPlanDto.maxOutlets : 1,
      displayOrder: createPlanDto.displayOrder ?? 0,
      isPublic: createPlanDto.isPublic ?? true,
      status: createPlanDto.status,
    });
    const saved = await plan.save();
    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async getPublicPricing(): Promise<{
    meta: typeof LAUNCH_PRICING_META;
    plans: any[];
  }> {
    const cacheKey = buildCacheKey(CACHE_PREFIX.PLANS, 'public', 'list');
    return this.redisService.getOrSet(cacheKey, CACHE_TTL.PLANS, async () => {
      const dbPlans = await this.planModel
        .find({
          isDeleted: false,
          isActive: true,
          isPublic: true,
          status: PlanStatus.ACTIVE,
        })
        .sort({ displayOrder: 1, price: 1 })
        .lean()
        .exec();

      const plans =
        dbPlans.length > 0 ? toPlainObject(dbPlans) : DEFAULT_LAUNCH_PLANS;

      return {
        meta: LAUNCH_PRICING_META,
        plans,
      };
    });
  }

  async getPublicPlanBySlugOrId(identifier: string): Promise<{
    meta: typeof LAUNCH_PRICING_META;
    plan: any;
  }> {
    const normalized = identifier.toLowerCase().trim();
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.PLANS,
      'public',
      'item',
      normalized,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.PLANS, async () => {
      const baseFilter = {
        isDeleted: false,
        isActive: true,
        isPublic: true,
        status: PlanStatus.ACTIVE,
      };

      const filter = isValidObjectId(identifier)
        ? { ...baseFilter, $or: [{ _id: identifier }, { slug: normalized }] }
        : { ...baseFilter, slug: normalized };

      const dbPlan = await this.planModel.findOne(filter).lean().exec();
      if (dbPlan) {
        return {
          meta: LAUNCH_PRICING_META,
          plan: toPlainObject(dbPlan),
        };
      }

      const fallback = DEFAULT_LAUNCH_PLANS.find((p) => p.slug === normalized);
      if (fallback) {
        const anyDbPlans = await this.planModel.countDocuments(baseFilter).exec();
        if (anyDbPlans === 0) {
          return {
            meta: LAUNCH_PRICING_META,
            plan: fallback,
          };
        }
      }

      throw new NotFoundException(`Pricing plan "${identifier}" not found`);
    });
  }

  async seedDefaultPlans(): Promise<{
    message: string;
    plans: any[];
  }> {
    const results: any[] = [];
    for (const planData of DEFAULT_LAUNCH_PLANS) {
      const upserted = await this.planModel
        .findOneAndUpdate(
          { slug: planData.slug },
          {
            $set: {
              ...planData,
              isDeleted: false,
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean()
        .exec();
      results.push(toPlainObject(upserted));
    }

    await this.invalidateCache();
    return {
      message: 'Default launch pricing plans synced successfully',
      plans: results,
    };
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
          slug: updatePlanDto.slug ?? plan.slug,
          name: updatePlanDto.name ?? plan.name,
          description:
            updatePlanDto.description !== undefined
              ? updatePlanDto.description ?? null
              : plan.description,
          badge:
            updatePlanDto.badge !== undefined
              ? updatePlanDto.badge ?? null
              : plan.badge,
          price: updatePlanDto.price ?? plan.price,
          currency: updatePlanDto.currency ?? plan.currency,
          currencySymbol: updatePlanDto.currencySymbol ?? plan.currencySymbol,
          billingCycle: updatePlanDto.billingCycle ?? plan.billingCycle,
          features: updatePlanDto.features ?? plan.features,
          isRecommended: updatePlanDto.isRecommended ?? plan.isRecommended,
          maxOutlets:
            updatePlanDto.maxOutlets !== undefined
              ? updatePlanDto.maxOutlets
              : plan.maxOutlets,
          displayOrder: updatePlanDto.displayOrder ?? plan.displayOrder,
          isPublic: updatePlanDto.isPublic ?? plan.isPublic,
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
