/* eslint-disable prettier/prettier */
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import {
  Organization,
  OrganizationDocument,
} from './schemas/organization.schema';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { toPlainObject } from '../utils/mongoose.util';
import { OrganizationStatus } from './enums/organization-status.enum';
import { PlansService } from '../plans/plans.service';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class OrganizationService {
  constructor(
    @InjectModel(Organization.name)
    private readonly organizationModel: Model<OrganizationDocument>,
    private readonly plansService: PlansService,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(): Promise<void> {
    await Promise.all([
      this.redisService.delByPattern(`${CACHE_PREFIX.ORGANIZATIONS}:*`),
      this.redisService.delByPattern(`${CACHE_PREFIX.OUTLETS}:list:*`),
      this.redisService.delByPattern(`${CACHE_PREFIX.AUTH_PROFILE}:*`),
    ]);
  }

  async create(
    createOrganizationDto: CreateOrganizationDto,
  ): Promise<any> {
    if (createOrganizationDto.planId) {
      await this.plansService.findOne(createOrganizationDto.planId);
    }

    const newOrg = new this.organizationModel({
      name: createOrganizationDto.name,
      planId: createOrganizationDto.planId || null,
      status: createOrganizationDto.status || undefined,
    });
    const saved = await newOrg.save();
    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async findAll(includeDeleted = false): Promise<any[]> {
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.ORGANIZATIONS,
      'list',
      includeDeleted,
    );
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.ORGANIZATIONS,
      async () => {
        const query = includeDeleted ? {} : { isDeleted: false };
        const orgs = await this.organizationModel.find(query).lean().exec();
        return toPlainObject(orgs);
      },
    );
  }

  async findOne(id: string, includeDeleted = false): Promise<any> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`Organization with ID ${id} not found`);
    }
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.ORGANIZATIONS,
      'id',
      id,
      includeDeleted,
    );
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.ORGANIZATIONS,
      async () => {
        const query = includeDeleted
          ? { _id: id }
          : { _id: id, isDeleted: false };
        const org = await this.organizationModel.findOne(query).lean().exec();
        if (!org) {
          throw new NotFoundException(`Organization with ID ${id} not found`);
        }
        return toPlainObject(org);
      },
    );
  }

  async update(id: string, updateDto: UpdateOrganizationDto): Promise<any> {
    const org = await this.findOne(id); // Throws 404 if not found or soft-deleted

    if (updateDto.planId) {
      await this.plansService.findOne(updateDto.planId);
    }

    const updated = await this.organizationModel
      .findByIdAndUpdate(
        id,
        {
          name: updateDto.name !== undefined ? updateDto.name : org.name,
          planId:
            updateDto.planId !== undefined
              ? updateDto.planId || null
              : org.planId,
          status: updateDto.status !== undefined ? updateDto.status : org.status,
        },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Organization with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async updateStatus(id: string, status: string): Promise<any> {
    const normalizedStatus = status?.toLowerCase() as OrganizationStatus;
    if (!Object.values(OrganizationStatus).includes(normalizedStatus)) {
      throw new BadRequestException(`Invalid status value: ${status}`);
    }

    await this.findOne(id); // Throws 404 if not found or soft-deleted

    const updated = await this.organizationModel
      .findByIdAndUpdate(
        id,
        { status: normalizedStatus },
        { returnDocument: 'after' },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException(`Organization with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(updated);
  }

  async softDelete(id: string): Promise<{ message: string }> {
    await this.findOne(id); // Throws 404 if not found or already deleted
    await this.organizationModel
      .findByIdAndUpdate(id, { isDeleted: true })
      .exec();
    await this.invalidateCache();
    return { message: `Organization with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    const org = await this.findOne(id, true); // Include deleted to find it
    if (!org.isDeleted) {
      return org; // Already active
    }
    const restored = await this.organizationModel
      .findByIdAndUpdate(id, { isDeleted: false }, { returnDocument: 'after' })
      .lean()
      .exec();
    if (!restored) {
      throw new NotFoundException(`Organization with ID ${id} not found`);
    }
    await this.invalidateCache();
    return toPlainObject(restored);
  }
}
