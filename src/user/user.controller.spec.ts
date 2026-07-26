import { Test, TestingModule } from '@nestjs/testing';
import { UserController } from './user.controller';
import { UserService } from './user.service';

describe('UserController', () => {
  let controller: UserController;
  let service: any;

  beforeEach(async () => {
    const mockUserService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
      restore: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        {
          provide: UserService,
          useValue: mockUserService,
        },
      ],
    }).compile();

    controller = module.get<UserController>(UserController);
    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('findAll', () => {
    it('should parse and pass default query parameters to service', async () => {
      await controller.findAll();
      expect(service.findAll).toHaveBeenCalledWith(false, 1, 10, undefined);
    });

    it('should parse page, limit, and skip parameters', async () => {
      await controller.findAll('true', '3', '15', '30');
      expect(service.findAll).toHaveBeenCalledWith(true, 3, 15, 30);
    });
  });
});
