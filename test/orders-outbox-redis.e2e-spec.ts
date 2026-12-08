import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { Types } from 'mongoose';
import { OrderController } from '../src/order/order.controller';
import { OrderService } from '../src/order/order.service';
import { Order } from '../src/order/schemas/order.schema';
import { MenuItem } from '../src/menu-item/schemas/menu-item.schema';
import { OutboxController } from '../src/outbox/outbox.controller';
import { OutboxService } from '../src/outbox/outbox.service';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service';
import { OutboxEvent } from '../src/outbox/schemas/outbox-event.schema';
import { OutboxEventStatus } from '../src/outbox/enums/outbox-event-status.enum';
import { OutboxEventType } from '../src/outbox/enums/outbox-event-type.enum';
import { RedisService } from '../src/redis/redis.service';
import { OrderStatus } from '../src/order/enums/order-status.enum';

/**
 * In-memory ACID store + Redis fake for deterministic HTTP E2E testing
 * of Order ACID transactions, Transactional Outbox, and Redis Caching.
 */
class InMemoryStore {
  orders = new Map<string, any>();
  menuItems = new Map<string, any>();
  outboxEvents = new Map<string, any>();

  snapshot() {
    return {
      orders: structuredClone(this.orders),
      menuItems: structuredClone(this.menuItems),
      outboxEvents: structuredClone(this.outboxEvents),
    };
  }

  restore(snap: ReturnType<InMemoryStore['snapshot']>) {
    this.orders = snap.orders;
    this.menuItems = snap.menuItems;
    this.outboxEvents = snap.outboxEvents;
  }
}

class InMemoryRedis {
  cache = new Map<string, any>();
  published: Array<{ channel: string; message: any }> = [];

  async ping() {
    return true;
  }

  async get<T>(key: string): Promise<T | null> {
    return this.cache.has(key) ? (structuredClone(this.cache.get(key)) as T) : null;
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.cache.set(key, structuredClone(value));
  }

  async del(...keys: string[]): Promise<void> {
    for (const k of keys) this.cache.delete(k);
  }

  async delByPattern(pattern: string): Promise<void> {
    const prefix = pattern.replace(/\*$/, '');
    for (const key of Array.from(this.cache.keys())) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  async getOrSet<T>(
    key: string,
    _ttl: number,
    factory: () => Promise<T>,
  ): Promise<T> {
    const existing = await this.get<T>(key);
    if (existing !== null) return existing;
    const fresh = await factory();
    await this.set(key, fresh);
    return fresh;
  }

  async publish(channel: string, message: unknown): Promise<boolean> {
    this.published.push({ channel, message: structuredClone(message) });
    return true;
  }
}

describe('Orders ACID + Outbox + Redis Caching (e2e)', () => {
  let app: INestApplication<App>;
  let store: InMemoryStore;
  let redis: InMemoryRedis;
  let orderFindOneCalls: number;

  const OUTLET_ID = new Types.ObjectId().toString();
  const ITEM_A_ID = new Types.ObjectId().toString();
  const ITEM_B_ID = new Types.ObjectId().toString();

  beforeEach(async () => {
    store = new InMemoryStore();
    redis = new InMemoryRedis();
    orderFindOneCalls = 0;

    store.menuItems.set(ITEM_A_ID, {
      _id: ITEM_A_ID,
      outletId: OUTLET_ID,
      name: 'Paneer Tikka',
      price: 250,
      stock: 10,
      isDeleted: false,
    });
    store.menuItems.set(ITEM_B_ID, {
      _id: ITEM_B_ID,
      outletId: OUTLET_ID,
      name: 'Masala Dosa',
      price: 150,
      stock: 2,
      isDeleted: false,
    });

    // Transactional Mongoose Connection fake with real rollback on error
    const mockConnection = {
      startSession: jest.fn(async () => ({
        withTransaction: async (cb: () => Promise<void>) => {
          const snap = store.snapshot();
          try {
            await cb();
          } catch (err) {
            store.restore(snap);
            throw err;
          }
        },
        endSession: jest.fn().mockResolvedValue(undefined),
      })),
    };

    const mockMenuItemModel = {
      findOneAndUpdate: jest.fn((filter: any, update: any) => ({
        exec: async () => {
          const item = store.menuItems.get(filter._id?.toString());
          if (!item) return null;
          if (filter.isDeleted === false && item.isDeleted) return null;
          if (filter.stock?.$gte !== undefined && item.stock < filter.stock.$gte) {
            return null;
          }
          if (update.$inc?.stock !== undefined) {
            item.stock += update.$inc.stock;
          }
          return structuredClone(item);
        },
      })),
      updateOne: jest.fn((filter: any, update: any) => ({
        exec: async () => {
          const item = store.menuItems.get(filter._id?.toString());
          if (item && update.$inc?.stock !== undefined) {
            item.stock += update.$inc.stock;
          }
          return { modifiedCount: item ? 1 : 0 };
        },
      })),
    };

    const mockOrderModel = {
      create: jest.fn(async (docs: any[]) => {
        return docs.map((d) => {
          const id = new Types.ObjectId().toString();
          const doc = {
            _id: id,
            isDeleted: false,
            status: d.status ?? OrderStatus.PENDING,
            createdAt: new Date(),
            ...structuredClone(d),
          };
          store.orders.set(id, doc);
          return structuredClone(doc);
        });
      }),
      findOne: jest.fn((filter: any) => {
        orderFindOneCalls++;
        const execFn = async () => {
          const order = store.orders.get(filter._id?.toString());
          if (!order) return null;
          if (filter.isDeleted !== undefined && order.isDeleted !== filter.isDeleted) {
            return null;
          }
          return structuredClone(order);
        };
        return {
          session: jest.fn().mockReturnThis(),
          populate: jest.fn().mockReturnThis(),
          exec: execFn,
        };
      }),
      findOneAndUpdate: jest.fn((filter: any, update: any) => {
        const execFn = async () => {
          const order = store.orders.get(filter._id?.toString());
          if (!order) return null;
          if (filter.isDeleted !== undefined && order.isDeleted !== filter.isDeleted) {
            return null;
          }
          Object.assign(order, structuredClone(update));
          return structuredClone(order);
        };
        return {
          populate: jest.fn().mockReturnThis(),
          exec: execFn,
        };
      }),
    };

    const mockOutboxModel = {
      create: jest.fn(async (docs: any[]) => {
        return docs.map((d) => {
          const id = new Types.ObjectId().toString();
          const doc = {
            _id: id,
            createdAt: new Date(),
            ...structuredClone(d),
          };
          store.outboxEvents.set(id, doc);
          return structuredClone(doc);
        });
      }),
      find: jest.fn((filter: any) => ({
        sort: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        lean: jest.fn().mockReturnThis(),
        exec: async () => {
          return Array.from(store.outboxEvents.values())
            .filter((e) => (!filter.status ? true : e.status === filter.status))
            .map((e) => structuredClone(e));
        },
      })),
      findOneAndUpdate: jest.fn((filter: any, update: any) => ({
        exec: async () => {
          const match = Array.from(store.outboxEvents.values()).find(
            (e) =>
              e.status === filter.status &&
              (!filter.nextRetryAt?.$lte ||
                new Date(e.nextRetryAt) <= filter.nextRetryAt.$lte),
          );
          if (!match) return null;
          if (update.$set) Object.assign(match, structuredClone(update.$set));
          if (update.$inc?.attempts) match.attempts += update.$inc.attempts;
          return structuredClone(match);
        },
      })),
      updateOne: jest.fn((filter: any, update: any) => ({
        exec: async () => {
          const doc = store.outboxEvents.get(filter._id?.toString());
          if (doc && update.$set) {
            Object.assign(doc, structuredClone(update.$set));
          }
          return { modifiedCount: doc ? 1 : 0 };
        },
      })),
      updateMany: jest.fn((filter: any, update: any) => ({
        exec: async () => {
          let count = 0;
          for (const doc of store.outboxEvents.values()) {
            if (!filter.status || doc.status === filter.status) {
              if (update.$set) Object.assign(doc, structuredClone(update.$set));
              count++;
            }
          }
          return { modifiedCount: count };
        },
      })),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [OrderController, OutboxController],
      providers: [
        OrderService,
        OutboxService,
        OutboxRelayService,
        { provide: getModelToken(Order.name), useValue: mockOrderModel },
        { provide: getModelToken(MenuItem.name), useValue: mockMenuItemModel },
        { provide: getModelToken(OutboxEvent.name), useValue: mockOutboxModel },
        { provide: getConnectionToken(), useValue: mockConnection },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    // Prevent immediate background trigger from racing explicit relay assertions
    const relay = moduleFixture.get(OutboxRelayService);
    jest.spyOn(relay, 'triggerAsync').mockImplementation(() => {});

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

  it('creates an order atomically, deducts stock, records outbox event, and relays it to Redis', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/order')
      .send({
        outletId: OUTLET_ID,
        items: [
          { menuItemId: ITEM_A_ID, quantity: 3, price: 250 },
          { menuItemId: ITEM_B_ID, quantity: 1, price: 150 },
        ],
        bill: { subtotal: 900, tax: 45, total: 945 },
      })
      .expect(201);

    const orderId = createRes.body._id;
    expect(orderId).toBeDefined();
    expect(store.menuItems.get(ITEM_A_ID).stock).toBe(7);
    expect(store.menuItems.get(ITEM_B_ID).stock).toBe(1);

    // Outbox has 1 PENDING ORDER_CREATED event
    const pendingRes = await request(app.getHttpServer())
      .get('/api/v1/outbox?status=PENDING')
      .expect(200);
    expect(pendingRes.body).toHaveLength(1);
    expect(pendingRes.body[0].eventType).toBe(OutboxEventType.ORDER_CREATED);
    expect(pendingRes.body[0].aggregateId).toBe(orderId);

    // Trigger relay via HTTP endpoint
    await request(app.getHttpServer())
      .post('/api/v1/outbox/process')
      .expect(201)
      .expect({ processed: 1 });

    // Event is now PROCESSED and published to Redis channel events:order
    const processedRes = await request(app.getHttpServer())
      .get('/api/v1/outbox?status=PROCESSED')
      .expect(200);
    expect(processedRes.body).toHaveLength(1);
    expect(redis.published).toHaveLength(1);
    expect(redis.published[0].channel).toBe('events:order');
    expect(redis.published[0].message.eventType).toBe(
      OutboxEventType.ORDER_CREATED,
    );
  });

  it('rolls back ALL stock deductions and writes NO order or outbox event when any item lacks stock', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/order')
      .send({
        outletId: OUTLET_ID,
        items: [
          { menuItemId: ITEM_A_ID, quantity: 4, price: 250 }, // valid (10 >= 4)
          { menuItemId: ITEM_B_ID, quantity: 99, price: 150 }, // fails (2 < 99)
        ],
        bill: { subtotal: 15850, tax: 0, total: 15850 },
      })
      .expect(400);

    // ACID rollback verified: Item A stock is untouched, no order, no outbox event
    expect(store.menuItems.get(ITEM_A_ID).stock).toBe(10);
    expect(store.menuItems.get(ITEM_B_ID).stock).toBe(2);
    expect(store.orders.size).toBe(0);
    expect(store.outboxEvents.size).toBe(0);
  });

  it('caches GET /api/v1/order/:id in Redis and invalidates cache on update & cancellation', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/order')
      .send({
        outletId: OUTLET_ID,
        items: [{ menuItemId: ITEM_A_ID, quantity: 2, price: 250 }],
        bill: { subtotal: 500, tax: 25, total: 525 },
      })
      .expect(201);

    const orderId = createRes.body._id;
    expect(store.menuItems.get(ITEM_A_ID).stock).toBe(8);

    // 1st GET -> DB miss, populates Redis cache
    await request(app.getHttpServer())
      .get(`/api/v1/order/${orderId}`)
      .expect(200);
    expect(orderFindOneCalls).toBe(1);

    // 2nd GET -> served directly from Redis cache (no additional DB call!)
    await request(app.getHttpServer())
      .get(`/api/v1/order/${orderId}`)
      .expect(200);
    expect(orderFindOneCalls).toBe(1);

    // PATCH order items -> adjusts stock (+2 more => stock 6), invalidates cache
    await request(app.getHttpServer())
      .patch(`/api/v1/order/${orderId}`)
      .send({
        items: [{ menuItemId: ITEM_A_ID, quantity: 4, price: 250 }],
      })
      .expect(200);
    expect(store.menuItems.get(ITEM_A_ID).stock).toBe(6);

    // Cancel order -> restores all 4 units back to stock (stock 10)
    const cancelRes = await request(app.getHttpServer())
      .patch(`/api/v1/order/${orderId}/status`)
      .send({ status: OrderStatus.CANCELLED })
      .expect(200);
    expect(cancelRes.body.status).toBe(OrderStatus.CANCELLED);
    expect(store.menuItems.get(ITEM_A_ID).stock).toBe(10);

    // Next GET reads fresh CANCELLED status (cache was invalidated)
    const afterCancel = await request(app.getHttpServer())
      .get(`/api/v1/order/${orderId}`)
      .expect(200);
    expect(afterCancel.body.status).toBe(OrderStatus.CANCELLED);
  });

  it('soft deletes and restores an order with matching outbox events', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/order')
      .send({
        outletId: OUTLET_ID,
        items: [{ menuItemId: ITEM_A_ID, quantity: 1, price: 250 }],
        bill: { subtotal: 250, tax: 0, total: 250 },
      })
      .expect(201);

    const orderId = createRes.body._id;

    await request(app.getHttpServer())
      .delete(`/api/v1/order/${orderId}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/order/${orderId}/restore`)
      .expect(201);

    const eventsRes = await request(app.getHttpServer())
      .get('/api/v1/outbox')
      .expect(200);

    const eventTypes = eventsRes.body.map((e: any) => e.eventType);
    expect(eventTypes).toEqual(
      expect.arrayContaining([
        OutboxEventType.ORDER_CREATED,
        OutboxEventType.ORDER_DELETED,
        OutboxEventType.ORDER_RESTORED,
      ]),
    );
  });

  it('requeues FAILED outbox events via POST /api/v1/outbox/retry-failed', async () => {
    store.outboxEvents.set('dead-1', {
      _id: 'dead-1',
      eventId: 'evt-dead-1',
      aggregateType: 'Order',
      aggregateId: 'ord-1',
      eventType: OutboxEventType.ORDER_CREATED,
      payload: { orderId: 'ord-1' },
      status: OutboxEventStatus.FAILED,
      attempts: 5,
      maxAttempts: 5,
      nextRetryAt: new Date(),
      lastError: 'Simulated failure',
    });

    await request(app.getHttpServer())
      .post('/api/v1/outbox/retry-failed')
      .expect(201)
      .expect({ requeued: 1 });

    const pendingRes = await request(app.getHttpServer())
      .get('/api/v1/outbox?status=PENDING')
      .expect(200);
    expect(pendingRes.body).toHaveLength(1);
    expect(pendingRes.body[0].attempts).toBe(0);
  });

  it('rejects malformed order payloads via ValidationPipe (400)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/order')
      .send({
        outletId: '',
        items: 'not-an-array',
      })
      .expect(400);
  });
});
