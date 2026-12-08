/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable prettier/prettier */
import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  RestaurantRequest,
  RestaurantRequestDocument,
} from './schemas/restaurant-request.schema';
import { CreateRestaurantRequestDto } from './dto/create-restaurant-request.dto';
import { UpdateRestaurantRequestDto } from './dto/update-restaurant-request.dto';
import { MailService } from '../mail/mail.service';
import { RestaurantRequestStatus } from './enums/restaurant-request-status.enum';
import { toPlainObject } from '../utils/mongoose.util';
import { RedisService } from '../redis/redis.service';
import {
  CACHE_PREFIX,
  CACHE_TTL,
  buildCacheKey,
} from '../redis/redis.constants';

@Injectable()
export class RestaurantRequestService {
  private readonly logger = new Logger(RestaurantRequestService.name);

  constructor(
    @InjectModel(RestaurantRequest.name)
    private readonly restaurantRequestModel: Model<RestaurantRequestDocument>,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCache(): Promise<void> {
    await this.redisService.delByPattern(
      `${CACHE_PREFIX.RESTAURANT_REQUESTS}:*`,
    );
  }

  // ─── Create ────────────────────────────────────────────────────────────────

  async create(dto: CreateRestaurantRequestDto): Promise<any> {
    // Check email uniqueness
    const emailExists = await this.restaurantRequestModel.findOne({
      email: dto.email.toLowerCase().trim(),
      isDeleted: false,
    });
    if (emailExists) {
      throw new ConflictException('A request with this email already exists.');
    }

    // Check phone uniqueness
    const phoneExists = await this.restaurantRequestModel.findOne({
      phone: dto.phone.trim(),
      isDeleted: false,
    });
    if (phoneExists) {
      throw new ConflictException(
        'A request with this phone number already exists.',
      );
    }

    const request = await this.restaurantRequestModel.create(dto);
    await this.invalidateCache();

    const _updatedRequest = toPlainObject(request);

    try {
      await this.mailService.sendRestaurantRequestReceived(
        _updatedRequest.email,
        _updatedRequest.name,
        _updatedRequest.restaurantName,
        _updatedRequest.phone,
        _updatedRequest.city || undefined,
        _updatedRequest.state || undefined,
        _updatedRequest.message || undefined,
      );
    } catch (err) {
      this.logger.error(
        `Failed to send request confirmation email to ${_updatedRequest.email}: ${err.message}`,
        err.stack,
      );
    }

    return _updatedRequest;
  }

  // ─── Find All (active, non-deleted) ────────────────────────────────────────

  async findAll(query: {
    page?: string;
    limit?: string;
    status?: string;
    search?: string;
  }): Promise<any> {
    const page = parseInt(query?.page || '1', 10) || 1;
    const limit = parseInt(query?.limit || '10', 10) || 10;
    const status = query?.status;
    const search = query?.search;
    const skip = (page - 1) * limit;

    const cacheKey = buildCacheKey(
      CACHE_PREFIX.RESTAURANT_REQUESTS,
      'list',
      page,
      limit,
      status,
      search,
    );

    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.RESTAURANT_REQUESTS,
      async () => {
        const filter: any = { isDeleted: false };
        if (status) {
          filter.status = status;
        }
        if (search) {
          filter.name = { $regex: search, $options: 'i' };
        }

        const [requests, total] = await Promise.all([
          this.restaurantRequestModel
            .find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          this.restaurantRequestModel.countDocuments(filter),
        ]);

        return {
          data: toPlainObject(requests),
          pagination: {
            total,
            page,
            limit,
            skip,
          },
        };
      },
    );
  }

  // ─── Find One ──────────────────────────────────────────────────────────────

  async findOne(id: string): Promise<any> {
    const cacheKey = buildCacheKey(
      CACHE_PREFIX.RESTAURANT_REQUESTS,
      'id',
      id,
    );
    return this.redisService.getOrSet(
      cacheKey,
      CACHE_TTL.RESTAURANT_REQUESTS,
      async () => {
        const request = await this.restaurantRequestModel.findOne({
          _id: id,
          isDeleted: false,
        });
        if (!request) {
          throw new NotFoundException(
            `Restaurant request with ID "${id}" not found.`,
          );
        }
        return toPlainObject(request);
      },
    );
  }

  // ─── Update ────────────────────────────────────────────────────────────────

  async update(id: string, dto: UpdateRestaurantRequestDto): Promise<any> {
    await this.findOne(id); // throws 404 if not found

    // Check email uniqueness if email is being updated
    if (dto.email) {
      const emailExists = await this.restaurantRequestModel.findOne({
        email: dto.email.toLowerCase().trim(),
        _id: { $ne: id },
        isDeleted: false,
      });
      if (emailExists) {
        throw new ConflictException(
          'A request with this email already exists.',
        );
      }
    }

    // Check phone uniqueness if phone is being updated
    if (dto.phone) {
      const phoneExists = await this.restaurantRequestModel.findOne({
        phone: dto.phone.trim(),
        _id: { $ne: id },
        isDeleted: false,
      });
      if (phoneExists) {
        throw new ConflictException(
          'A request with this phone number already exists.',
        );
      }
    }

    const updated = await this.restaurantRequestModel.findByIdAndUpdate(
      id,
      { $set: dto },
      { new: true },
    );
    await this.invalidateCache();
    return toPlainObject(updated!);
  }

  // ─── Update Status ─────────────────────────────────────────────────────────

  async updateStatus(
    id: string,
    status: RestaurantRequestStatus,
  ): Promise<any> {
    const updated = await this.restaurantRequestModel.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true },
    );
    await this.invalidateCache();

    const _plainUpdated = toPlainObject(updated!);

    if (
      status === RestaurantRequestStatus.APPROVED ||
      status === RestaurantRequestStatus.CONTACTED
    ) {
      // Send onboarding approval email (await to guarantee delivery)
      try {
        await this.mailService.sendRestaurantRequestApproved(
          _plainUpdated.email,
          _plainUpdated.name,
          _plainUpdated.restaurantName,
        );
      } catch (err) {
        this.logger.error(
          `Failed to send approval email to ${_plainUpdated.email}: ${err.message}`,
          err.stack,
        );
      }
    } else if (status === RestaurantRequestStatus.DECLINED) {
      // Send decline email (await to guarantee delivery)
      try {
        await this.mailService.sendRestaurantRequestDeclined(
          _plainUpdated.email,
          _plainUpdated.name,
          _plainUpdated.restaurantName,
        );
      } catch (err) {
        this.logger.error(
          `Failed to send decline email to ${_plainUpdated.email}: ${err.message}`,
          err.stack,
        );
      }
    }

    return _plainUpdated;
  }

  // ─── Soft Delete ───────────────────────────────────────────────────────────

  async remove(id: string): Promise<{ message: string }> {
    await this.findOne(id); // throws 404 if not found
    await this.restaurantRequestModel.findByIdAndUpdate(id, {
      $set: { isDeleted: true },
    });
    await this.invalidateCache();
    return { message: `Restaurant request "${id}" deleted successfully.` };
  }
}
