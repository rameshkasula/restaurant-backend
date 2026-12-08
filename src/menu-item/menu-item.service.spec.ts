import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MenuItemService } from './menu-item.service';
import { MenuItem } from './schemas/menu-item.schema';
import { RedisService } from '../redis/redis.service';

describe('MenuItemService', () => {
  let service: MenuItemService;
  let mockMenuItemModel: any;
  let mockRedisService: any;

  beforeEach(async () => {
    const modelFactory: any = jest.fn().mockImplementation((dto) => ({
      ...dto,
      save: jest.fn().mockResolvedValue({ _id: 'item-1', ...dto }),
    }));
    modelFactory.find = jest.fn();
    modelFactory.findOne = jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue({ _id: 'item-1', name: 'Burger' }),
    });
    modelFactory.findOneAndUpdate = jest.fn().mockReturnValue({
      exec: jest
        .fn()
        .mockResolvedValue({ _id: 'item-1', name: 'Updated Burger' }),
    });
    modelFactory.collection = {
      find: jest.fn().mockReturnValue({
        toArray: jest.fn().mockResolvedValue([{ _id: 'item-1', name: 'Burger' }]),
      }),
    };
    mockMenuItemModel = modelFactory;

    mockRedisService = {
      getOrSet: jest.fn((_key: string, _ttl: number, fn: () => Promise<any>) =>
        fn(),
      ),
      del: jest.fn().mockResolvedValue(undefined),
      delByPattern: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MenuItemService,
        {
          provide: getModelToken(MenuItem.name),
          useValue: mockMenuItemModel,
        },
        {
          provide: RedisService,
          useValue: mockRedisService,
        },
      ],
    }).compile();

    service = module.get<MenuItemService>(MenuItemService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findAll should use Redis cache-aside', async () => {
    const items = await service.findAll(undefined, false);
    expect(mockRedisService.getOrSet).toHaveBeenCalledWith(
      'menu-items:list:_:false',
      300,
      expect.any(Function),
    );
    expect(items).toHaveLength(1);
  });

  it('findOne should use Redis cache-aside', async () => {
    const item = await service.findOne('item-1');
    expect(mockRedisService.getOrSet).toHaveBeenCalledWith(
      'menu-items:id:item-1',
      300,
      expect.any(Function),
    );
    expect(item.name).toBe('Burger');
  });

  it('create should invalidate menu-items:* cache', async () => {
    await service.create({ name: 'Pizza' } as any);
    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('menu-items:*');
  });

  it('update should invalidate menu-items:* cache', async () => {
    await service.update('item-1', { name: 'Updated Burger' } as any);
    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('menu-items:*');
  });

  it('softDelete should invalidate menu-items:* cache', async () => {
    await service.softDelete('item-1');
    expect(mockRedisService.delByPattern).toHaveBeenCalledWith('menu-items:*');
  });
});
