import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UserService } from './user.service';
import { User } from './schemas/user.schema';
import { Organization } from '../organization/schemas/organization.schema';
import { Outlet } from '../outlet/schemas/outlet.schema';
import { MailService } from '../mail/mail.service';
import { RedisService } from '../redis/redis.service';

const mockUser = (
  id = '60d5ecb862d512a8a816174a',
  email = 'test@example.com',
  isDeleted = false,
) => ({
  _id: id,
  email,
  isDeleted,
});

describe('UserService', () => {
  let service: UserService;
  let model: any;

  const mockQuery = (resolvedValue: any) => ({
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(resolvedValue),
  });

  const mockUserModel = {
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    countDocuments: jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(1),
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
        {
          provide: getModelToken(Organization.name),
          useValue: { findById: jest.fn() },
        },
        {
          provide: getModelToken(Outlet.name),
          useValue: { findById: jest.fn() },
        },
        {
          provide: MailService,
          useValue: { sendAccountCreated: jest.fn() },
        },
        {
          provide: RedisService,
          useValue: {
            getOrSet: jest.fn(
              (_key: string, _ttl: number, fn: () => Promise<any>) => fn(),
            ),
            del: jest.fn().mockResolvedValue(undefined),
            delByPattern: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
    model = module.get(getModelToken(User.name));

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should return active users paginated by default (page 1, limit 10)', async () => {
      const activeUser = mockUser('60d5ecb862d512a8a816174a', 'test@example.com');
      model.find.mockReturnValue(mockQuery([activeUser]));

      const result = await service.findAll();
      expect(model.find).toHaveBeenCalledWith({ isDeleted: false });
      expect(result.data).toHaveLength(1);
      expect(result.data[0]._id).toBe(activeUser._id);
      expect(result.pagination).toEqual({
        total: 1,
        page: 1,
        limit: 10,
        skip: 0,
        totalPages: 1,
      });
    });

    it('should return paginated result when page and limit are provided', async () => {
      const activeUser = mockUser('60d5ecb862d512a8a816174a', 'test@example.com');
      model.find.mockReturnValue(mockQuery([activeUser]));

      const result = await service.findAll(false, 2, 5);
      expect(model.find).toHaveBeenCalledWith({ isDeleted: false });
      expect(result.data).toHaveLength(1);
      expect(result.pagination).toEqual({
        total: 1,
        page: 2,
        limit: 5,
        skip: 5,
        totalPages: 1,
      });
    });

    it('should calculate page correctly when skip is provided', async () => {
      const activeUser = mockUser('60d5ecb862d512a8a816174a', 'test@example.com');
      model.find.mockReturnValue(mockQuery([activeUser]));

      const result = await service.findAll(false, undefined, 5, 10);
      expect(model.find).toHaveBeenCalledWith({ isDeleted: false });
      expect(result.data).toHaveLength(1);
      expect(result.pagination).toEqual({
        total: 1,
        page: 3,
        limit: 5,
        skip: 10,
        totalPages: 1,
      });
    });
  });
});
