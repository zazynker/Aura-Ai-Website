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
      throw new BillingProviderError(response.status === 404 ? 'NOT_FOUND'
        : response.status === 422 ? 'UNPROCESSABLE' : 'PROVIDER_ERROR');
    }
    const json: unknown = await response.json().catch(() => null);
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new BillingProviderError('INVALID_RESPONSE');
    return json as Record<string, unknown>;
  }

  return {
    async isCompletedCheckout(checkoutId: string, userId: string, requestId: string) {
      const checkout = await request(`/v1/checkouts?checkout_id=${encodeURIComponent(checkoutId)}`);
      const metadata = checkout.metadata as Record<string, unknown> | undefined;
      return checkout.id === checkoutId && checkout.status === 'completed'
        && checkout.request_id === `${userId}:${requestId}`
        && metadata?.referenceId === userId;
    },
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
    async getGenerationProduct(productId, billingType = 'onetime') {
      checkedId(productId, 'prod_');
      const result = await request(`/v1/products?product_id=${encodeURIComponent(productId)}`);
      const features = Array.isArray(result.features) ? result.features : [];
      const generationCredits = features.filter((feature): feature is Record<string, unknown> =>
        Boolean(feature && typeof feature === 'object' && !Array.isArray(feature)
          && (feature as Record<string, unknown>).type === 'customerCredits'));
      const delivery = generationCredits[0]?.customer_credits;
      const details = delivery && typeof delivery === 'object' && !Array.isArray(delivery)
        ? delivery as Record<string, unknown> : null;
      const credits = Number(details?.amount);
      const priceCents = Number(result.price);
      if (result.id !== productId || result.status !== 'active'
        || result.billing_type !== (billingType === 'monthly' ? 'recurring' : 'onetime')
        || (billingType === 'monthly' && result.billing_period !== 'every-month')
        || result.currency !== 'USD' || generationCredits.length !== 1
        || details?.requires_moderation !== true || !Number.isSafeInteger(credits) || credits <= 0
        || !Number.isSafeInteger(priceCents) || priceCents < 199) {
        throw new BillingProviderError('PRODUCT_MISMATCH');
      }
      return { id: productId, priceCents, credits };
    },
    async createCustomer({ email, name, externalId }) {
      const result = await request('/v1/customers', 'POST', { email, ...(name ? { name } : {}), external_id: externalId });
      return checkedId(result.id, 'cust_');
    },
    async findCustomerByEmail(email) {
      if (!email || !email.includes('@')) throw new BillingProviderError('INVALID_EMAIL');
      try {
        const result = await request(`/v1/customers?email=${encodeURIComponent(email)}`);
        return checkedId(result.id, 'cust_');
      } catch (error) {
        if (error instanceof BillingProviderError && error.code === 'NOT_FOUND') return null;
        throw error;
      }
    },
    async createGenerationWallet(customerId) {
      checkedId(customerId, 'cust_');
      const result = await request('/v1/customer-credits/accounts', 'POST', {
        customer_id: customerId, name: 'generation', unit_label: 'credits',
      });
      return checkedId(result.id, 'cca_');
    },
    async findGenerationWallet(customerId) {
      checkedId(customerId, 'cust_');
      const result = await request(`/v1/customer-credits/accounts?customer_id=${encodeURIComponent(customerId)}&limit=100`);
      const accounts = Array.isArray(result.data) ? result.data
        : Array.isArray(result.items) ? result.items
          : result.data && typeof result.data === 'object' && Array.isArray((result.data as Record<string, unknown>).items)
            ? (result.data as Record<string, unknown>).items as unknown[] : [];
      const wallets = accounts.filter((account): account is Record<string, unknown> =>
        Boolean(account && typeof account === 'object' && !Array.isArray(account)
          && (account as Record<string, unknown>).name === 'generation'
          && (account as Record<string, unknown>).customer_id === customerId
          && (account as Record<string, unknown>).status === 'active'));
      if (wallets.length > 1) throw new BillingProviderError('INVALID_RESPONSE');
      return wallets.length ? checkedId(wallets[0].id, 'cca_') : null;
    },
    async balance(walletId) {
      checkedId(walletId, 'cca_');
      const result = await request(`/v1/customer-credits/accounts/${walletId}/balance`);
      const balance = Number(result.balance);
      if (!Number.isSafeInteger(balance) || balance < 0) throw new BillingProviderError('INVALID_RESPONSE');
      return balance;
    },
    async createCheckout({ productId, customerId, successUrl, requestId, referenceId }) {
      checkedId(productId, 'prod_');
      checkedId(customerId, 'cust_');
      if (!/^[a-zA-Z0-9:_-]{8,128}$/.test(requestId)) throw new BillingProviderError('INVALID_REQUEST_ID');
      const result = await request('/v1/checkouts', 'POST', {
        product_id: productId, customer: { id: customerId }, success_url: successUrl,
        request_id: requestId, units: 1,
        metadata: { referenceId },
      });
      const url = result.checkout_url;
      if (typeof url !== 'string') throw new BillingProviderError('INVALID_RESPONSE');
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new BillingProviderError('INVALID_RESPONSE');
      return { id: checkedId(result.id, 'ch_'), url };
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
