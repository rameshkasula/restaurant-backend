import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { MenuItemService } from './menu-item.service';
import { MenuItem } from './schemas/menu-item.schema';
import { RedisService } from '../redis/redis.service';

describe('MenuItemService', () => {
  let service: MenuItemService;

  beforeEach(async () => {
    const mockMenuItemModel = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };

    const mockRedisService = {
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
});
