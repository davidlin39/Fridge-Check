/**
 * Optional GroceryProvider interface for future authorized retailer integrations.
 *
 * - External retailer integrations are DISABLED by default.
 * - No API keys are required for normal app functionality.
 * - No paid or usage-based provider is registered or enabled.
 * - Never scrapes external websites.
 */

export interface LiveInventoryLookupRequest {
  storeExternalId: string;
  itemNames: string[];
}

export interface LiveInventoryLookupResult {
  itemName: string;
  inStock: boolean | null;
  priceCents?: number;
  currency?: string;
  observedAt: string;
  sourceLabel: string;
}

export interface GroceryProvider {
  readonly id: string;
  readonly displayName: string;
  /** Whether this provider is authorized and explicitly enabled by configuration. */
  isEnabled(): boolean;
  /** Optional future authorized lookup; returns empty array when disabled. */
  lookupAvailability(
    request: LiveInventoryLookupRequest,
  ): Promise<LiveInventoryLookupResult[]>;
}

/**
 * Default no-op provider: external retailer integrations are disabled by default
 * and normal functionality relies strictly on local historical user data.
 */
export const DISABLED_GROCERY_PROVIDER: GroceryProvider = {
  id: 'disabled',
  displayName: 'Local historical data only (external providers disabled)',
  isEnabled: () => false,
  lookupAvailability: async () => [],
};

let activeProvider: GroceryProvider = DISABLED_GROCERY_PROVIDER;

export function getGroceryProvider(): GroceryProvider {
  return activeProvider;
}

/** Allows future authorized non-paid integrations to be opted in explicitly. */
export function registerGroceryProvider(provider: GroceryProvider | null): void {
  activeProvider = provider ?? DISABLED_GROCERY_PROVIDER;
}
