/** Server-only contract. Checkout and generation code must not depend on a vendor SDK. */
export interface BillingProvider {
  isCompletedCheckout(checkoutId: string, userId: string, requestId: string): Promise<boolean>;
  createGenerationProduct(input: { name: string; sku: string; priceCents: number; credits: number }): Promise<string>;
  getGenerationProduct(productId: string, billingType?: 'onetime' | 'monthly'): Promise<{ id: string; priceCents: number; credits: number }>;
  createCustomer(input: { email: string; name?: string; externalId: string }): Promise<string>;
  findCustomerByEmail(email: string): Promise<string | null>;
  createGenerationWallet(customerId: string): Promise<string>;
  findGenerationWallet(customerId: string): Promise<string | null>;
  balance(walletId: string): Promise<number>;
  createCheckout(input: { productId: string; customerId: string; successUrl: string; requestId: string; referenceId: string }): Promise<{ id: string; url: string }>;
  debit(input: { walletId: string; amount: number; reference: string; idempotencyKey: string; moderationId: string }): Promise<string>;
  reverse(input: { walletId: string; transactionId: string }): Promise<void>;
}
