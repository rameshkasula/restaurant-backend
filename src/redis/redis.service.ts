import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis, { RedisOptions } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis | null;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('redis.host');
    const port = this.configService.get<number>('redis.port') || 6379;
    const username = this.configService.get<string>('redis.username');
    const password = this.configService.get<string>('redis.password');
    const useTls = this.configService.get<string>('REDIS_TLS') === 'true';

    if (!host) {
      this.logger.warn(
        'REDIS_HOST is not configured. Running without Redis cache.',
      );
      this.client = null;
      return;
    }

    const options: RedisOptions = {
      host,
      port,
      username: username || undefined,
      password: password || undefined,
      maxRetriesPerRequest: 1,
      connectTimeout: 5000,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => Math.min(times * 200, 5000),
      ...(useTls ? { tls: {} } : {}),
    };

    this.client = new Redis(options);

    this.client.on('connect', () => {
      this.logger.log(`Connecting to Redis at ${host}:${port}`);
    });

    this.client.on('ready', () => {
      this.logger.log('Redis connection ready');
    });

    this.client.on('error', (err: Error) => {
      this.logger.warn(`Redis error: ${err.message}`);
    });

    this.client.on('close', () => {
      this.logger.warn('Redis connection closed');
    });
  }

  isAvailable(): boolean {
    return this.client !== null && this.client.status === 'ready';
  }

  async ping(): Promise<boolean> {
    if (!this.isAvailable() || !this.client) {
      return false;
    }
    try {
      const response = await this.client.ping();
      return response === 'PONG';
    } catch (err) {
      this.logger.warn(`Redis ping failed: ${(err as Error).message}`);
      return false;
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.isAvailable() || !this.client) {
      return null;
    }
    try {
      const raw = await this.client.get(key);
      if (raw === null) {
        return null;
      }
      return JSON.parse(raw) as T;
    } catch (err) {
      this.logger.warn(
        `Redis GET failed for key "${key}": ${(err as Error).message}`,
      );
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds = 300): Promise<void> {
    if (!this.isAvailable() || !this.client) {
      return;
    }
    try {
      const serialized = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await this.client.set(key, serialized, 'EX', ttlSeconds);
      } else {
        await this.client.set(key, serialized);
      }
    } catch (err) {
      this.logger.warn(
        `Redis SET failed for key "${key}": ${(err as Error).message}`,
      );
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.isAvailable() || !this.client || keys.length === 0) {
      return;
    }
    try {
      await this.client.del(...keys);
    } catch (err) {
      this.logger.warn(
        `Redis DEL failed for keys "${keys.join(', ')}": ${(err as Error).message}`,
      );
    }
  }

  async delByPattern(pattern: string): Promise<void> {
    if (!this.isAvailable() || !this.client) {
      return;
    }
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.client.unlink(...keys);
        }
      } while (cursor !== '0');
    } catch (err) {
      this.logger.warn(
        `Redis delByPattern failed for "${pattern}": ${(err as Error).message}`,
      );
    }
  }

  async getOrSet<T>(
    key: string,
    ttlSeconds: number,
    factory: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }
    const fresh = await factory();
    await this.set(key, fresh, ttlSeconds);
    return fresh;
  }

  async publish(channel: string, message: unknown): Promise<boolean> {
    if (!this.isAvailable() || !this.client) {
      return false;
    }
    try {
      const payload =
        typeof message === 'string' ? message : JSON.stringify(message);
      await this.client.publish(channel, payload);
      return true;
    } catch (err) {
      this.logger.warn(
        `Redis PUBLISH failed for channel "${channel}": ${(err as Error).message}`,
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) {
      return;
    }
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
