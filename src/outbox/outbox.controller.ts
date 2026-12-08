import { Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { OutboxService } from './outbox.service';
import { OutboxRelayService } from './outbox-relay.service';
import { OutboxEventStatus } from './enums/outbox-event-status.enum';

@ApiTags('Outbox')
@Controller('outbox')
export class OutboxController {
  constructor(
    private readonly outboxService: OutboxService,
    private readonly outboxRelayService: OutboxRelayService,
  ) {}

  @Get()
  findEvents(
    @Query('status') status?: OutboxEventStatus,
    @Query('limit') limit?: string,
  ) {
    return this.outboxService.findEvents(
      status,
      limit ? Number(limit) : undefined,
    );
  }

  @Post('process')
  async processPending() {
    const processed = await this.outboxRelayService.processPendingBatch();
    return { processed };
  }

  @Post('retry-failed')
  retryFailed() {
    return this.outboxService.retryFailedEvents();
  }
}
