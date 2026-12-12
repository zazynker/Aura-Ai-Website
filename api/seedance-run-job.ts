import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

/** Recover a paid task after the submission response or browser tab is lost. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return res.status(500).json({ error: 'Service unavailable' });
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Sign in required' });
  const runId = typeof req.query.runId === 'string' ? req.query.runId : '';
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return res.status(400).json({ error: 'Invalid run ID' });
  const db = createClient(url, key);
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return res.status(401).json({ error: 'Invalid session' });
  const { data: run } = await db.from('template_runs').select('id').eq('id', runId).eq('user_id', user.id).maybeSingle();
  if (!run) return res.status(404).json({ error: 'Run not found' });
  const { data: job, error } = await db.from('seedance_reference_jobs')
    .select('request_id,video_url,created_at')
    .eq('template_run_id', runId).eq('user_id', user.id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not recover video task' });
  return res.status(200).json({ job: job ? { requestId: job.request_id, videoUrl: job.video_url, createdAt: job.created_at } : null });
}
