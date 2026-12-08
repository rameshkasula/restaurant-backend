import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { RedisService } from './redis/redis.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly redisService: RedisService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  async getHealth(): Promise<{
    status: string;
    redis: 'connected' | 'disconnected';
  }> {
    const redisConnected = await this.redisService.ping();
    return {
      status: 'ok',
      redis: redisConnected ? 'connected' : 'disconnected',
    };
  }
}
