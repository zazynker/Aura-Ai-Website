import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { BillingProviderError, createCreemBillingProvider } from './creemBilling.js';
import { ensureCreemGenerationWallet } from './creemWallet.js';
import { usableCreemKey } from './creemEnvironment.js';

const PRO_PRICE_CENTS = 2990;
const PRO_MONTHLY_CREDITS = 3300;

/** Monthly plan checkout. CREEM grants its AI generation credits on payment and renewal. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (process.env.CREEM_CHECKOUT_ENABLED !== 'true') {
    return res.status(503).json({ error: 'Pro is not available yet.' });
  }
  const key = process.env.CREEM_API_KEY;
  const productId = process.env.CREEM_PRODUCT_PRO_MONTHLY;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!usableCreemKey(key) || !productId || !supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: 'Pro is not configured.' });
  }
  const token = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in before checkout.' });
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user?.email || !user.email_confirmed_at) {
    return res.status(401).json({ error: 'A verified account is required for checkout.' });
  }
  let body: Record<string, unknown>;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}; }
  catch { return res.status(400).json({ error: 'Invalid request.' }); }
  const requestId = body.requestId;
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    return res.status(400).json({ error: 'Invalid checkout request ID.' });
  }
  const provider = createCreemBillingProvider(key);
  try {
    const product = await provider.getGenerationProduct(productId, 'monthly');
    if (product.priceCents !== PRO_PRICE_CENTS || product.credits !== PRO_MONTHLY_CREDITS) {
      return res.status(503).json({ error: 'The Pro product does not match the displayed offer.' });
    }
    const { customerId } = await ensureCreemGenerationWallet(provider, { id: user.id, email: user.email });
    const checkout = await provider.createCheckout({
      productId,
      customerId,
      successUrl: 'https://www.dogmilkai.com/#/pricing',
      requestId: `${user.id}:${requestId}`,
      referenceId: user.id,
    });
    return res.status(200).json({ checkoutUrl: checkout.url, checkoutId: checkout.id, credits: PRO_MONTHLY_CREDITS, priceCents: PRO_PRICE_CENTS });
  } catch (error) {
    console.error('[creem-pro-checkout] Checkout failed:', error instanceof BillingProviderError ? error.code : 'UNEXPECTED');
    return res.status(503).json({ error: 'Checkout could not be started. No payment was made.' });
  }
}
