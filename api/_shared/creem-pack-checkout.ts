import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { BillingProviderError, createCreemBillingProvider } from './creemBilling.js';
import { ensureCreemGenerationWallet } from './creemWallet.js';
import { findCreditPackOffer } from '../../utils/creditPackOffers.js';
import { usableCreemKey } from './creemEnvironment.js';

/** A credit pack is a fixed, one-unit CREEM product. Credits are granted by CREEM after payment. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (process.env.CREEM_CHECKOUT_ENABLED !== 'true') {
    return res.status(503).json({ error: 'Credit packs are not available yet.' });
  }
  const key = process.env.CREEM_API_KEY;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!usableCreemKey(key) || !supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: 'Credit packs are not configured.' });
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
  const offer = findCreditPackOffer(body.credits);
  const requestId = body.requestId;
  if (!offer || typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    return res.status(400).json({ error: 'Invalid credit pack or checkout request ID.' });
  }
  const productId = process.env[offer.productEnv];
  if (!productId) return res.status(503).json({ error: 'This credit pack is not available yet.' });
  const provider = createCreemBillingProvider(key);
  try {
    const product = await provider.getGenerationProduct(productId);
    if (product.priceCents !== offer.priceCents || product.credits !== offer.credits) {
      return res.status(503).json({ error: 'The credit pack does not match the displayed offer.' });
    }
    const { customerId } = await ensureCreemGenerationWallet(provider, { id: user.id, email: user.email });
    const checkout = await provider.createCheckout({
      productId,
      customerId,
      successUrl: 'https://www.dogmilkai.com/#/pricing',
      requestId: `${user.id}:${requestId}`,
      referenceId: user.id,
    });
    return res.status(200).json({ checkoutUrl: checkout.url, checkoutId: checkout.id, credits: offer.credits, priceCents: offer.priceCents });
  } catch (error) {
    console.error('[creem-pack-checkout] Checkout failed:', error instanceof BillingProviderError ? error.code : 'UNEXPECTED');
    return res.status(503).json({ error: 'Checkout could not be started. No payment was made.' });
  }
}
