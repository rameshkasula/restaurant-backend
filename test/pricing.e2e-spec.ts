import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { PricingController } from '../src/plans/pricing.controller';
import { PlansController } from '../src/plans/plans.controller';
import { PlansService } from '../src/plans/plans.service';
import { Plan } from '../src/plans/schemas/plan.schema';
import { RedisService } from '../src/redis/redis.service';

describe('Public Pricing APIs (e2e)', () => {
  let app: INestApplication<App>;
  let plansDb: any[];
  let cache: Map<string, any>;

  beforeEach(async () => {
    plansDb = [];
    cache = new Map();

    const mockPlanModel = {
      find: jest.fn((filter: any) => ({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: async () =>
          plansDb
            .filter((p) => {
              if (filter.isDeleted === false && p.isDeleted) return false;
              if (filter.isPublic === true && !p.isPublic) return false;
              if (filter.isActive === true && !p.isActive) return false;
              if (filter.status && p.status !== filter.status) return false;
              return true;
            })
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
      })),
      findOne: jest.fn((filter: any) => ({
        lean: jest.fn().mockReturnThis(),
        exec: async () =>
          plansDb.find((p) => {
            if (filter.isDeleted === false && p.isDeleted) return false;
            if (filter.isPublic === true && !p.isPublic) return false;
            if (filter.slug && p.slug !== filter.slug) return false;
            return true;
          }) || null,
      })),
      countDocuments: jest.fn(() => ({
        exec: async () => plansDb.length,
      })),
      findOneAndUpdate: jest.fn((filter: any, update: any) => ({
        lean: jest.fn().mockReturnThis(),
        exec: async () => {
          const existingIdx = plansDb.findIndex((p) => p.slug === filter.slug);
          const doc = {
            _id: existingIdx >= 0 ? plansDb[existingIdx]._id : `plan-${filter.slug}`,
            ...update.$set,
          };
          if (existingIdx >= 0) {
            plansDb[existingIdx] = doc;
          } else {
            plansDb.push(doc);
          }
          return doc;
        },
      })),
    };

    const mockRedisService = {
      getOrSet: jest.fn(
        async (key: string, _ttl: number, factory: () => Promise<any>) => {
          if (cache.has(key)) return cache.get(key);
          const value = await factory();
          cache.set(key, value);
          return value;
        },
      ),
      delByPattern: jest.fn(async (pattern: string) => {
        const prefix = pattern.replace(/\*$/, '');
        for (const k of Array.from(cache.keys())) {
          if (k.startsWith(prefix)) cache.delete(k);
        }
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [PricingController, PlansController],
      providers: [
        PlansService,
        { provide: getModelToken(Plan.name), useValue: mockPlanModel },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /api/v1/pricing is public and returns Starter, Growth, and Business launch pricing', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing')
      .expect(200);

    expect(res.body.meta).toEqual(
      expect.objectContaining({
        pricingUnit: 'Per restaurant outlet, excluding GST',
        currency: 'INR',
        currencySymbol: '₹',
        taxExcluded: true,
      }),
    );

    expect(res.body.plans).toHaveLength(3);
    expect(res.body.plans[0]).toEqual(
      expect.objectContaining({
        slug: 'starter',
        name: 'Starter',
        badge: 'Launch offer',
        price: 599,
        billingCycle: 'monthly',
        isRecommended: false,
      }),
    );
    expect(res.body.plans[1]).toEqual(
      expect.objectContaining({
        slug: 'growth',
        name: 'Growth',
        badge: 'Recommended',
        price: 999,
        billingCycle: 'monthly',
        isRecommended: true,
      }),
    );
    expect(res.body.plans[2]).toEqual(
      expect.objectContaining({
        slug: 'business',
        name: 'Business',
        badge: null,
        price: 1999,
        billingCycle: 'monthly',
        isRecommended: false,
      }),
    );
  });

  it('GET /api/v1/pricing/:slug returns a single public plan without authentication', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/pricing/growth')
      .expect(200);

    expect(res.body.plan.name).toBe('Growth');
    expect(res.body.plan.price).toBe(999);
    expect(res.body.plan.features).toContain('Peak-hour reports');
  });

  it('GET /api/v1/pricing/:slug returns 404 for unknown slug', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/pricing/enterprise-nonexistent')
      .expect(404);
  });

  it('POST /api/v1/plans/seed-defaults syncs the 3 plans into MongoDB', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/plans/seed-defaults')
      .expect(201);

    expect(res.body.plans).toHaveLength(3);
    expect(plansDb).toHaveLength(3);
  });
});
