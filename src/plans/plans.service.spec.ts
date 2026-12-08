import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { PlansService } from './plans.service';
import { Plan } from './schemas/plan.schema';
import { RedisService } from '../redis/redis.service';

describe('PlansService', () => {
  let service: PlansService;
  let mockPlanModel: any;
  let mockRedisService: any;

  beforeEach(async () => {
    const mockQuery = (value: any) => ({
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(value),
    });

    const planFactory: any = jest.fn().mockImplementation((dto) => ({
      ...dto,
      save: jest.fn().mockResolvedValue({
        _id: '60d5ecb862d512a8a816174a',
        ...dto,
      }),
    }));

    planFactory.find = jest
      .fn()
      .mockReturnValue(mockQuery([{ _id: '60d5ecb862d512a8a816174a', name: 'Pro' }]));
    planFactory.countDocuments = jest
      .fn()
      .mockReturnValue({ exec: jest.fn().mockResolvedValue(1) });
    planFactory.findOne = jest
      .fn()
      .mockReturnValue(
        mockQuery({ _id: '60d5ecb862d512a8a816174a', name: 'Pro', isDeleted: false }),
      );
    planFactory.findByIdAndUpdate = jest
      .fn()
      .mockReturnValue(
        mockQuery({ _id: '60d5ecb862d512a8a816174a', name: 'Pro+', isDeleted: false }),
      );

    mockPlanModel = planFactory;

    mockRedisService = {
      getOrSet: jest.fn(
        (_key: string, _ttl: number, fn: () => Promise<any>) => fn(),
      ),
      delByPattern: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlansService,
        { provide: getModelToken(Plan.name), useValue: mockPlanModel },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    service = module.get<PlansService>(PlansService);
  });

  it('findAll should use Redis cache-aside with plans list key', async () => {
    const result = await service.findAll(false, 1, 10);

    expect(mockRedisService.getOrSet).toHaveBeenCalledWith(
      'plans:list:false:1:10',
      1800,
      expect.any(Function),
    );
    expect(result.data).toHaveLength(1);
    expect(result.pagination.total).toBe(1);
  });

  it('findOne should use Redis cache-aside with plan id key', async () => {
    const id = '60d5ecb862d512a8a816174a';
    const result = await service.findOne(id);

    expect(mockRedisService.getOrSet).toHaveBeenCalledWith(
      `plans:id:${id}:false`,
      1800,
      expect.any(Function),
    );
    expect(result.name).toBe('Pro');
  });

  it('create should invalidate plans:* cache', async () => {
    await service.create({
      name: 'Enterprise',
      price: 99,
      billingCycle: 'monthly' as any,
    });

    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('plans:*');
  });

  it('softDelete should invalidate plans:* cache', async () => {
    const id = '60d5ecb862d512a8a816174a';
    await service.softDelete(id);

    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('plans:*');
  });
});
