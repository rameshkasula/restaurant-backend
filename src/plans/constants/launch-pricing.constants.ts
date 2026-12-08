import { PlanBillingCycle } from '../enums/plan-billing-cycle.enum';
import { PlanStatus } from '../enums/plan-status.enum';

export const LAUNCH_PRICING_META = {
  title: 'Simple, transparent pricing',
  pricingUnit: 'Per restaurant outlet, excluding GST',
  currency: 'INR',
  currencySymbol: '₹',
  taxExcluded: true,
} as const;

export interface LaunchPlanSeed {
  slug: string;
  name: string;
  description: string;
  badge: string | null;
  price: number;
  currency: string;
  currencySymbol: string;
  billingCycle: PlanBillingCycle;
  isRecommended: boolean;
  maxOutlets: number | null;
  displayOrder: number;
  isPublic: boolean;
  isActive: boolean;
  status: PlanStatus;
  features: string[];
}

export const DEFAULT_LAUNCH_PLANS: LaunchPlanSeed[] = [
  {
    slug: 'starter',
    name: 'Starter',
    description: 'Everything a single-outlet restaurant needs to get started.',
    badge: 'Launch offer',
    price: 599,
    currency: 'INR',
    currencySymbol: '₹',
    billingCycle: PlanBillingCycle.MONTHLY,
    isRecommended: false,
    maxOutlets: 1,
    displayOrder: 1,
    isPublic: true,
    isActive: true,
    status: PlanStatus.ACTIVE,
    features: [
      'QR digital menu',
      'Table-based ordering',
      'Live order management',
      'Basic billing',
      'Basic sales reports',
      '1 outlet',
    ],
  },
  {
    slug: 'growth',
    name: 'Growth',
    description: 'Advanced analytics and staff tools for growing restaurants.',
    badge: 'Recommended',
    price: 999,
    currency: 'INR',
    currencySymbol: '₹',
    billingCycle: PlanBillingCycle.MONTHLY,
    isRecommended: true,
    maxOutlets: 1,
    displayOrder: 2,
    isPublic: true,
    isActive: true,
    status: PlanStatus.ACTIVE,
    features: [
      'Everything in Starter',
      'Advanced sales analytics',
      'Best and worst-selling products',
      'Peak-hour reports',
      'Staff management',
      'Exportable reports',
      'More staff accounts',
    ],
  },
  {
    slug: 'business',
    name: 'Business',
    description: 'Multi-outlet operations, permissions, and priority support.',
    badge: null,
    price: 1999,
    currency: 'INR',
    currencySymbol: '₹',
    billingCycle: PlanBillingCycle.MONTHLY,
    isRecommended: false,
    maxOutlets: null,
    displayOrder: 3,
    isPublic: true,
    isActive: true,
    status: PlanStatus.ACTIVE,
    features: [
      'Everything in Growth',
      'Multiple outlets',
      'Advanced permissions',
      'Consolidated reporting',
      'Priority support',
    ],
  },
];
