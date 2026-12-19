import type { BillingProvider } from './billingProvider';

export class BillingProviderError extends Error {
  constructor(public readonly code: string, message = 'Billing provider is unavailable') {
    super(message);
    this.name = 'BillingProviderError';
  }
}

function checkedId(value: unknown, prefix: string): string {
  if (typeof value !== 'string' || !value.startsWith(prefix)) throw new BillingProviderError('INVALID_RESPONSE');
  return value;
}

function positiveInteger(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0) throw new BillingProviderError('INVALID_AMOUNT');
  return String(value);
}

/** This implementation is intentionally server-only; never expose the API key to Vite. */
export function createCreemBillingProvider(apiKey: string | undefined): BillingProvider {
  const baseUrl = apiKey?.startsWith('creem_test_') ? 'https://test-api.creem.io' : 'https://api.creem.io';

  async function request(path: string, method = 'GET', body?: unknown): Promise<Record<string, unknown>> {
    if (!apiKey || !/^creem_(?:test_)?[A-Za-z0-9_-]+$/.test(apiKey)) throw new BillingProviderError('NOT_CONFIGURED');
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BillingProviderError('NETWORK_ERROR');
    }
    if (!response.ok) {
      // Do not log the body: payment API errors can contain customer information.
      throw new BillingProviderError(response.status === 402 ? 'INSUFFICIENT_CREDITS' : 'PROVIDER_ERROR');
    }
    const json: unknown = await response.json().catch(() => null);
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new BillingProviderError('INVALID_RESPONSE');
    return json as Record<string, unknown>;
  }

  return {
    async createGenerationProduct({ name, sku, priceCents, credits }) {
      if (!/^[a-z0-9-]{5,80}$/.test(sku) || !name.trim() || name.length > 100
        || !Number.isSafeInteger(priceCents) || priceCents < 199 || priceCents > 100000) {
        throw new BillingProviderError('INVALID_PRODUCT');
      }
      const result = await request('/v1/products', 'POST', {
        name: name.trim(),
        description: `Dogmilk AI one-time generation credits (${sku}). No subscription.`,
        price: priceCents,
        currency: 'USD',
        billing_type: 'onetime',
        features: [{
          type: 'customerCredits',
          description: `${positiveInteger(credits)} AI generation credits for ${sku}`,
          customer_credits: {
            amount: positiveInteger(credits),
            unit_label: 'credits',
            requires_moderation: true,
          },
        }],
      });
      return checkedId(result.id, 'prod_');
    },
    async createCustomer({ email, name, externalId }) {
      const result = await request('/v1/customers', 'POST', { email, ...(name ? { name } : {}), external_id: externalId });
      return checkedId(result.id, 'cust_');
    },
    async createGenerationWallet(customerId) {
      checkedId(customerId, 'cust_');
      const result = await request('/v1/customer-credits/accounts', 'POST', {
        customer_id: customerId, name: 'generation', unit_label: 'credits',
      });
      return checkedId(result.id, 'cca_');
    },
    async balance(walletId) {
      checkedId(walletId, 'cca_');
      const result = await request(`/v1/customer-credits/accounts/${walletId}/balance`);
      const balance = Number(result.balance);
      if (!Number.isSafeInteger(balance) || balance < 0) throw new BillingProviderError('INVALID_RESPONSE');
      return balance;
    },
    async createCheckout({ productId, customerId, successUrl, referenceId }) {
      checkedId(productId, 'prod_');
      checkedId(customerId, 'cust_');
      const result = await request('/v1/checkouts', 'POST', {
        product_id: productId, customer: { id: customerId }, success_url: successUrl,
        metadata: { referenceId },
      });
      const url = result.checkout_url;
      if (typeof url !== 'string') throw new BillingProviderError('INVALID_RESPONSE');
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new BillingProviderError('INVALID_RESPONSE');
      return url;
    },
    async debit({ walletId, amount, reference, idempotencyKey, moderationId }) {
      checkedId(walletId, 'cca_');
      if (!moderationId) throw new BillingProviderError('MODERATION_REQUIRED');
      const result = await request(`/v1/customer-credits/accounts/${walletId}/debit`, 'POST', {
        amount: positiveInteger(amount), reference, idempotency_key: idempotencyKey, moderation_id: moderationId,
      });
      return checkedId(result.id, 'cct_');
    },
    async reverse({ walletId, transactionId }) {
      checkedId(walletId, 'cca_');
      checkedId(transactionId, 'cct_');
      await request(`/v1/customer-credits/accounts/${walletId}/reverse`, 'POST', { transaction_id: transactionId });
    },
  };
}
