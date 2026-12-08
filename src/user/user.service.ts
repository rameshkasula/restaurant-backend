/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable prettier/prettier */
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { User, UserDocument } from './schemas/user.schema';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { toPlainObject } from '../utils/mongoose.util';
import { UserStatus } from './enums/user-status.enum';

import { Organization } from '../organization/schemas/organization.schema';
import { Outlet } from '../outlet/schemas/outlet.schema';
import { MailService } from '../mail/mail.service';
import { hashPassword } from '../utils/hash.util';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class UserService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Organization.name) private organizationModel: Model<any>,
    @InjectModel(Outlet.name) private outletModel: Model<any>,
    private readonly mailService: MailService,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(userId?: string): Promise<void> {
    const tasks: Promise<void>[] = [
      this.redisService.delByPattern(`${CACHE_PREFIX.USERS}:*`),
    ];
    if (userId) {
      tasks.push(
        this.redisService.del(
          buildCacheKey(CACHE_PREFIX.AUTH_PROFILE, userId),
        ),
      );
    }
    await Promise.all(tasks);
  }

  async create(createUserDto: CreateUserDto): Promise<any> {
    const plainPassword = createUserDto.password || createUserDto.passwordHash || '';
    const hashedPassword = plainPassword ? hashPassword(plainPassword) : '';

    const created = new this.userModel({
      organizationId: createUserDto.organizationId ?? null,
      outletId: createUserDto.outletId ?? null,
      role: createUserDto.role,
      email: createUserDto.email,
      passwordHash: hashedPassword,
      status: createUserDto.status ?? UserStatus.ACTIVE,
      isVerified: true,
    });
    const saved = await created.save();

    // Fetch org and outlet details if they exist
    let orgName = '';
    let outletName = '';

    if (
      createUserDto.organizationId &&
      isValidObjectId(createUserDto.organizationId)
    ) {
      const org = await this.organizationModel
        .findById(createUserDto.organizationId)
        .lean()
        .exec();
      if (org) orgName = org.name;
    }

    if (createUserDto.outletId && isValidObjectId(createUserDto.outletId)) {
      const outlet = await this.outletModel
        .findById(createUserDto.outletId)
        .lean()
        .exec();
      if (outlet) outletName = outlet.name;
    }

    try {
      await this.mailService.sendAccountCreated(
        createUserDto.email,
        createUserDto.email,
        plainPassword || undefined,
        orgName || undefined,
        outletName || undefined,
      );
    } catch (err) {
      // Log error but do not fail user creation
      console.error('Failed to send registration email:', err);
    }

    await this.invalidateCache();
    return toPlainObject(saved);
  }

  async findAll(
    includeDeleted = false,
    page = 1,
    limit = 10,
    skip?: number,
  ): Promise<any> {
    const filter = includeDeleted ? {} : { isDeleted: false };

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
      CACHE_PREFIX.USERS,
      'list',
      includeDeleted,
      effectivePage,
      effectiveLimit,
      effectiveSkip,
    );

    return this.redisService.getOrSet(cacheKey, CACHE_TTL.USERS, async () => {
      const [users, total] = await Promise.all([
        this.userModel
          .find(filter)
          .skip(effectiveSkip)
          .limit(effectiveLimit)
          .lean()
          .exec(),
        this.userModel.countDocuments(filter).exec(),
      ]);

      return {
        data: toPlainObject(users),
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
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.USERS,
      'id',
      id,
      includeDeleted,
    );
    return this.redisService.getOrSet(cacheKey, CACHE_TTL.USERS, async () => {
      const filter = includeDeleted
        ? { _id: id }
        : { _id: id, isDeleted: false };
      const user = await this.userModel.findOne(filter).lean().exec();
      if (!user) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }
      return toPlainObject(user);
    });
  }

  async update(id: string, updateUserDto: UpdateUserDto): Promise<any> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const updated = await this.userModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        {
          ...(updateUserDto.organizationId !== undefined && {
            organizationId: updateUserDto.organizationId ?? null,
          }),
          ...(updateUserDto.outletId !== undefined && {
            outletId: updateUserDto.outletId ?? null,
          }),
          ...(updateUserDto.role !== undefined && { role: updateUserDto.role }),
          ...(updateUserDto.email !== undefined && {
            email: updateUserDto.email,
          }),
          ...(updateUserDto.passwordHash !== undefined && {
            passwordHash: updateUserDto.passwordHash,
          }),
          ...(updateUserDto.status !== undefined && {
            status: updateUserDto.status,
          }),
        },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    await this.invalidateCache(id);
    return toPlainObject(updated);
  }

  async updateStatus(id: string, status: UserStatus): Promise<any> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const updated = await this.userModel
      .findOneAndUpdate(
        { _id: id, isDeleted: false },
        { status },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    await this.invalidateCache(id);
    return toPlainObject(updated);
  }

  async softDelete(id: string): Promise<{ message: string }> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const user = await this.userModel
      .findOneAndUpdate({ _id: id, isDeleted: false }, { isDeleted: true })
      .lean()
      .exec();
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    await this.invalidateCache(id);
    return { message: `User with ID ${id} has been soft deleted` };
  }

  async restore(id: string): Promise<any> {
    if (!isValidObjectId(id)) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    const restored = await this.userModel
      .findOneAndUpdate(
        { _id: id, isDeleted: true },
        { isDeleted: false },
        { new: true },
      )
      .lean()
      .exec();
    if (!restored) {
      throw new NotFoundException(`Deleted User with ID ${id} not found`);
    }
    await this.invalidateCache(id);
    return toPlainObject(restored);
  }
}
