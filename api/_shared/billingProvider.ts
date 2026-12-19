/** Server-only contract. Checkout and generation code must not depend on a vendor SDK. */
export interface BillingProvider {
  createGenerationProduct(input: { name: string; sku: string; priceCents: number; credits: number }): Promise<string>;
  createCustomer(input: { email: string; name?: string; externalId: string }): Promise<string>;
  createGenerationWallet(customerId: string): Promise<string>;
  balance(walletId: string): Promise<number>;
  createCheckout(input: { productId: string; customerId: string; successUrl: string; referenceId: string }): Promise<string>;
  debit(input: { walletId: string; amount: number; reference: string; idempotencyKey: string; moderationId: string }): Promise<string>;
  reverse(input: { walletId: string; transactionId: string }): Promise<void>;
}
