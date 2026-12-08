import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';
import { buildCacheKey } from './redis.constants';

describe('RedisService', () => {
  let service: RedisService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RedisService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<RedisService>(RedisService);
  });

  afterEach(async () => {
    await service.onModuleDestroy();
  });

  it('should be defined and fail-open when REDIS_HOST is not configured', async () => {
    expect(service).toBeDefined();
    expect(service.isAvailable()).toBe(false);
    expect(await service.ping()).toBe(false);
    expect(await service.get('any-key')).toBeNull();
  });

  it('getOrSet should execute factory when cache is unavailable', async () => {
    const factory = jest.fn().mockResolvedValue({ id: 1, name: 'Test' });
    const result = await service.getOrSet('test:key', 60, factory);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: 1, name: 'Test' });
  });

  it('getOrSet should return cached value on cache hit without calling factory', async () => {
    const cachedValue = { id: 2, name: 'Cached' };
    jest.spyOn(service, 'get').mockResolvedValueOnce(cachedValue);
    const factory = jest.fn();

    const result = await service.getOrSet('test:hit', 60, factory);

    expect(result).toEqual(cachedValue);
    expect(factory).not.toHaveBeenCalled();
  });

  it('getOrSet should store fresh value on cache miss', async () => {
    const freshValue = { id: 3, name: 'Fresh' };
    jest.spyOn(service, 'get').mockResolvedValueOnce(null);
    const setSpy = jest.spyOn(service, 'set').mockResolvedValueOnce();
    const factory = jest.fn().mockResolvedValue(freshValue);

    const result = await service.getOrSet('test:miss', 120, factory);

    expect(result).toEqual(freshValue);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith('test:miss', freshValue, 120);
  });

  it('buildCacheKey should normalize undefined, null, and empty segments', () => {
    expect(buildCacheKey('menu-items', 'list', undefined, false)).toBe(
      'menu-items:list:_:false',
    );
    expect(buildCacheKey('orders', 'id', '123', null, '')).toBe(
      'orders:id:123:_:_',
    );
  });
});
