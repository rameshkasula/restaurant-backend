import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PlansService } from './plans.service';

@ApiTags('Pricing (Public)')
@Controller('pricing')
export class PricingController {
  constructor(private readonly plansService: PlansService) {}

  @Get()
  @ApiOperation({
    summary: 'Get public launch pricing plans (no authentication required)',
  })
  getPublicPricing() {
    return this.plansService.getPublicPricing();
  }

  @Get(':slug')
  @ApiOperation({
    summary:
      'Get a single public pricing plan by slug (starter, growth, business) or ID',
  })
  @ApiParam({
    name: 'slug',
    example: 'growth',
    description: 'Plan slug (starter, growth, business) or MongoDB ObjectId',
  })
  getPublicPlan(@Param('slug') slug: string) {
    return this.plansService.getPublicPlanBySlugOrId(slug);
  }
}
