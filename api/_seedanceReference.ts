import type { SupabaseClient } from '@supabase/supabase-js';
import { SEEDANCE_CREDITS } from '../utils/seedancePricing.js';

export { SEEDANCE_CREDITS };

export const SEEDANCE_TEMPLATE_ID = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
export const SEEDANCE_ENDPOINT = 'evolink/seedance-2.0-reference-to-video';
export const SEEDANCE_MODEL = 'seedance-2.0-reference-to-video';
export const SEEDANCE_SOURCE_BUCKET = 'template-assets';
export const SEEDANCE_SOURCE_PATH = '1205.mp4';
export const SEEDANCE_PROMPT = 'Replace the three little dancing cats in the box with the creatures from the picture.';
export const SEEDANCE_DURATION = 5;

export async function assertSeedanceTemplateRun(
  supabase: SupabaseClient,
  userId: string,
  runId: string | undefined,
  stepId: string | undefined,
  capability: string | undefined,
): Promise<void> {
  if (!runId || stepId !== 'seedance-reference' || capability !== 'video.seedance_reference') {
    throw new Error('This video mode is available only through its published template.');
  }
  const { data, error } = await supabase.from('template_runs')
    .select('id')
    .eq('id', runId)
    .eq('user_id', userId)
    .eq('template_id', SEEDANCE_TEMPLATE_ID)
    .maybeSingle();
  if (error || !data) throw new Error('The template run could not be verified.');
}

export async function createSourceVideoUrl(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase.storage
    .from(SEEDANCE_SOURCE_BUCKET)
    .createSignedUrl(SEEDANCE_SOURCE_PATH, 60 * 60);
  if (error || !data?.signedUrl) throw new Error('The template reference video is unavailable.');
  return data.signedUrl;
}

export function assertSeedanceImageUrl(value: unknown, supabaseUrl: string, userId: string): string {
  if (typeof value !== 'string') throw new Error('Upload one reference image.');
  const url = new URL(value);
  const storageOrigin = new URL(supabaseUrl).origin;
  if (url.origin !== storageOrigin || !url.pathname.startsWith(`/storage/v1/object/sign/user-uploads/${userId}/`)) {
    throw new Error('The reference image must be uploaded by the current user.');
  }
  if (!url.searchParams.has('token')) throw new Error('The image upload link is not signed.');
  return url.toString();
}

export async function submitSeedanceJob(apiKey: string, imageUrl: string, videoUrl: string): Promise<string> {
  const response = await fetch('https://api.evolink.ai/v1/videos/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: SEEDANCE_MODEL,
      prompt: SEEDANCE_PROMPT,
      image_urls: [imageUrl],
      video_urls: [videoUrl],
      duration: SEEDANCE_DURATION,
      quality: '480p',
      aspect_ratio: '9:16',
      generate_audio: true,
    }),
  });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`EvoLink submission failed (${response.status}): ${String(result.message || result.error || 'Unknown error')}`);
  if (typeof result.id !== 'string' || !result.id) throw new Error('EvoLink did not return a task ID.');
  return result.id;
}

export async function getSeedanceTask(apiKey: string, requestId: string): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.evolink.ai/v1/tasks/${encodeURIComponent(requestId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`EvoLink status failed (${response.status}).`);
  return result;
}

export function seedanceResultUrl(result: Record<string, unknown>): string | null {
  const items = result.results;
  const first = Array.isArray(items) ? items[0] : null;
  const url = typeof first === 'string' ? first : first && typeof first === 'object' ? (first as Record<string, unknown>).url : null;
  if (typeof url !== 'string') return null;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}
