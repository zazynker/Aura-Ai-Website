import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createCreemBillingProvider } from './creemBilling.js';
import { usableCreemKey } from './creemEnvironment.js';

/** Read-only balance for the AI generation wallet. Creem is the source of truth. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const key = process.env.CREEM_API_KEY;
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!usableCreemKey(key) || !supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: 'Generation balance is unavailable.' });
  }
  const token = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in first.' });
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user?.email || !user.email_confirmed_at) return res.status(401).json({ error: 'Verified account required.' });
  try {
    const provider = createCreemBillingProvider(key);
    const environment = key.startsWith('creem_test_') ? 'sandbox' : 'production';
    const customerId = await provider.findCustomerByEmail(user.email);
    if (!customerId) return res.status(200).json({ credits: 0, state: 'customer_missing', environment });
    const walletId = await provider.findGenerationWallet(customerId);
    if (!walletId) return res.status(200).json({ credits: 0, state: 'wallet_missing', environment });
    return res.status(200).json({ credits: await provider.balance(walletId), state: 'ready', environment });
  } catch {
    return res.status(503).json({ error: 'Generation balance is temporarily unavailable.' });
  }
}
