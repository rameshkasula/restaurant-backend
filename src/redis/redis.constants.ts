export const CACHE_PREFIX = {
  PLANS: 'plans',
  ORGANIZATIONS: 'organizations',
  OUTLETS: 'outlets',
  MENU_ITEMS: 'menu-items',
  ORDERS: 'orders',
  USERS: 'users',
  AUTH_PROFILE: 'auth:profile',
  CUSTOMERS: 'customers',
  RESTAURANT_REQUESTS: 'restaurant-requests',
} as const;

export const CACHE_TTL = {
  PLANS: 1800, // 30 minutes
  ORGANIZATIONS: 600, // 10 minutes
  OUTLETS: 600, // 10 minutes
  MENU_ITEMS: 300, // 5 minutes
  ORDERS: 60, // 1 minute
  LIVE_ORDERS: 15, // 15 seconds (near real-time)
  USERS: 300, // 5 minutes
  AUTH_PROFILE: 300, // 5 minutes
  CUSTOMERS: 300, // 5 minutes
  RESTAURANT_REQUESTS: 180, // 3 minutes
} as const;

export function buildCacheKey(
  prefix: string,
  ...parts: Array<string | number | boolean | null | undefined>
): string {
  const normalized = parts.map((part) =>
    part === undefined || part === null || part === '' ? '_' : String(part),
  );
  return [prefix, ...normalized].join(':');
}
