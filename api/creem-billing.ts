import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { BillingProviderError, createCreemBillingProvider } from './_shared/creemBilling.js';
import { ensureCreemGenerationWallet } from './_shared/creemWallet.js';
import { quoteGenericVideo, quotePublishedVideo, type SingleGenerationQuote, type TemplateCreemProduct } from '../utils/singleGenerationQuote.js';
import type { WorkflowDefinition } from '../workflows/types.js';
import type { QuickUseDefinition } from '../workflows/quickUseTypes.js';
import packCheckout from './_shared/creem-pack-checkout.js';
import proCheckout from './_shared/creem-pro-checkout.js';
import generationBalance from './_shared/creem-generation-balance.js';
import { usableCreemKey } from './_shared/creemEnvironment.js';
import { readTemplateCreemProduct, templateProductIds, templateQuoteProductId } from './_shared/templateCreemProducts.js';


/** Creates only a fixed-price, one-unit checkout. Paid credits are granted by CREEM, never here. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') return generationBalance(req, res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  let body: Record<string, unknown>;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}; }
  catch { return res.status(400).json({ error: 'Invalid request.' }); }
  if (body.kind === 'pack') return packCheckout(req, res);
  if (body.kind === 'pro') return proCheckout(req, res);
  const isAuthoring = body.kind === 'template_products' || body.kind === 'validate_template_product';
  if (!isAuthoring && body.kind !== 'video' && body.kind !== 'template_video' && body.kind !== 'video_checkout_status') return res.status(400).json({ error: 'Invalid checkout type.' });
  if (!isAuthoring && body.kind !== 'video_checkout_status' && process.env.CREEM_CHECKOUT_ENABLED !== 'true') {
    return res.status(503).json({ error: 'One-time checkout is not available yet.' });
  }
  const key = process.env.CREEM_API_KEY;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey || (body.kind !== 'validate_template_product' && !usableCreemKey(key))) {
    return res.status(503).json({ error: 'One-time checkout is not configured.' });
  }
  const token = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in before checkout.' });
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user?.email || !user.email_confirmed_at) {
    return res.status(401).json({ error: 'A verified account is required for checkout.' });
  }
  if (isAuthoring) {
    res.setHeader('Cache-Control', 'no-store');
    if (body.kind === 'template_products') {
      const { data: profile } = await supabase.from('users').select('is_admin').eq('id', user.id).maybeSingle();
      if (!profile?.is_admin) return res.status(403).json({ error: 'Admin access is required.' });
      const results = await Promise.allSettled(templateProductIds().map(readTemplateCreemProduct));
      const products = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
      return res.status(200).json({ products, partial: results.some((result) => result.status === 'rejected') });
    }
    return validateTemplateProduct(supabase, res, user.id, body);
  }
  const seconds = Number(body?.sourceSeconds);
  const requestId = body?.requestId;
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    return res.status(400).json({ error: 'Invalid checkout request ID.' });
  }
  const provider = createCreemBillingProvider(key);
  if (body.kind === 'video_checkout_status') {
    const { checkoutId } = body;
    if (typeof checkoutId !== 'string' || !/^ch_[a-zA-Z0-9_-]{1,100}$/.test(checkoutId)) {
      return res.status(400).json({ error: 'Invalid checkout ID.' });
    }
    try {
      const completed = await provider.isCompletedCheckout(checkoutId, user.id, requestId);
      return res.status(200).json({ completed });
    } catch {
      return res.status(503).json({ error: 'Payment confirmation is temporarily unavailable.' });
    }
  }
  let quote: SingleGenerationQuote | null;
  let selectedProduct: TemplateCreemProduct | null = null;
  if (body.kind === 'template_video') {
    const { templateId, versionId } = body;
    const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    if (typeof templateId !== 'string' || typeof versionId !== 'string' || !uuid.test(templateId) || !uuid.test(versionId)) {
      return res.status(400).json({ error: 'A published template version is required.' });
    }
    const { data: template, error: templateError } = await supabase.from('templates')
      .select('current_version_id').eq('id', templateId).eq('status', 'published').maybeSingle();
    if (templateError) return res.status(503).json({ error: 'The template price is temporarily unavailable.' });
    if (template?.current_version_id !== versionId) {
      return res.status(409).json({ error: 'This template has changed. Reopen it to get the current price.' });
    }
    const [{ data: version, error: versionError }, { data: assets, error: assetError }] = await Promise.all([
      supabase.from('template_versions').select('workflow,quick_use_definition')
        .eq('id', versionId).eq('template_id', templateId).eq('version_status', 'published').maybeSingle(),
      supabase.from('template_assets').select('id,asset_type,duration_seconds')
        .eq('template_id', templateId).eq('version_id', versionId),
    ]);
    if (versionError || assetError) return res.status(503).json({ error: 'The template price is temporarily unavailable.' });
    const steps = (version?.workflow as WorkflowDefinition | undefined)?.steps ?? [];
    const selected = steps[0]?.parameters.creemProductId;
    selectedProduct = await readTemplateCreemProduct(selected).catch(() => null);
    quote = quotePublishedVideo(templateId, steps,
      (version?.quick_use_definition as QuickUseDefinition | null) ?? null, assets ?? [], selectedProduct);
    if (!quote) return res.status(400).json({ error: 'This template uses credit packs for generation.' });
  } else {
    try { quote = quoteGenericVideo(seconds); }
    catch { return res.status(400).json({ error: 'Original video must be 4–15 seconds.' }); }
  }
  const productId = templateQuoteProductId(quote);
  if (!productId) return res.status(503).json({ error: 'This one-time option is not available for checkout yet.' });
  try {
    const product = selectedProduct ?? await provider.getGenerationProduct(productId);
    if (product.priceCents !== quote.priceCents || product.credits !== quote.credits) {
      return res.status(503).json({ error: 'The checkout product does not match the displayed offer.' });
    }
    const { customerId } = await ensureCreemGenerationWallet(provider, { id: user.id, email: user.email });
    const checkout = await provider.createCheckout({
      productId,
      customerId,
      successUrl: 'https://www.dogmilkai.com/',
      requestId: `${user.id}:${requestId}`,
      referenceId: user.id,
    });
    return res.status(200).json({ checkoutUrl: checkout.url, checkoutId: checkout.id, credits: quote.credits, priceCents: quote.priceCents });
  } catch (error) {
    console.error('[creem-video-checkout] Checkout failed:', error instanceof BillingProviderError ? error.code : 'UNEXPECTED');
    return res.status(503).json({ error: 'Checkout could not be started. No payment was made.' });
  }
}

async function validateTemplateProduct(
  supabase: SupabaseClient, res: VercelResponse, userId: string, body: Record<string, unknown>,
) {
  const { templateId, versionId } = body;
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  if (typeof templateId !== 'string' || typeof versionId !== 'string' || !uuid.test(templateId) || !uuid.test(versionId)) {
    return res.status(400).json({ error: 'A saved template version is required.' });
  }
  const { data: template } = await supabase.from('templates').select('creator_id').eq('id', templateId).maybeSingle();
  if (template?.creator_id !== userId) {
    const { data: profile } = await supabase.from('users').select('is_admin').eq('id', userId).maybeSingle();
    if (!profile?.is_admin) return res.status(403).json({ error: 'Template access is required.' });
  }
  const [{ data: version, error: versionError }, { data: assets, error: assetError }] = await Promise.all([
    supabase.from('template_versions').select('workflow,quick_use_definition').eq('id', versionId).eq('template_id', templateId).maybeSingle(),
    supabase.from('template_assets').select('id,asset_type,duration_seconds').eq('template_id', templateId).eq('version_id', versionId),
  ]);
  if (versionError || !version || assetError) return res.status(503).json({ error: 'Could not verify the saved template.' });
  const steps = (version.workflow as WorkflowDefinition).steps;
  const selected = steps.find((step) => step.parameters.creemProductId)?.parameters.creemProductId;
  if (!selected) return res.status(200).json({ valid: true });
  const product = await readTemplateCreemProduct(selected).catch(() => null);
  if (!product || !quotePublishedVideo(templateId, steps, version.quick_use_definition as QuickUseDefinition | null, assets ?? [], product)) {
    return res.status(409).json({ error: 'The selected Creem product is unavailable or no longer matches this fixed-video template. Reselect a product in Builder.' });
  }
  return res.status(200).json({ valid: true });
}
