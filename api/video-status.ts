import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSeedanceTask, SEEDANCE_ENDPOINT, seedanceResultUrl } from './_seedanceReference.js';
import { createCreemBillingProvider } from './_shared/creemBilling.js';
import { usableCreemKey } from './_shared/creemEnvironment.js';
import { finishMediaGeneration } from './_shared/creemMediaCharge.js';

type RequestBody = {
  requestId?: string;
  endpoint?: string;
  statusUrl?: string;
  responseUrl?: string;
  createdAt?: number;
};

const FAL_QUEUE_BASE_URL = 'https://queue.fal.run';

const ALLOWED_ENDPOINTS = new Set<string>([
  SEEDANCE_ENDPOINT,
  'fal-ai/kling-video/v3/standard/image-to-video',
  'fal-ai/kling-video/v3/pro/image-to-video',
  'fal-ai/kling-video/v3/standard/motion-control',
  'fal-ai/kling-video/v3/pro/motion-control',
  'fal-ai/kling-video/lipsync/audio-to-video',
  'fal-ai/kling-video/ai-avatar/v2/standard',
]);

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

class ApiError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
  }

  let activeUserId = '';
  let activeRequestId = '';
  let activeEndpoint = '';
  let db: any;
  try {
    if (!supabaseUrl || !supabaseServiceKey) {
      console.error('[video-status] Supabase credentials not configured');
      return sendError(res, 500, 'CONFIG_ERROR', 'Server configuration error');
    }

    const authHeader = getHeaderValue(req.headers.authorization);
    if (!authHeader?.startsWith('Bearer ')) {
      return sendError(res, 401, 'AUTH_REQUIRED', 'Authentication required');
    }

    const token = authHeader.substring(7);

    const supabase = createClient(
      supabaseUrl as string,
      supabaseServiceKey as string
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      console.error('[video-status] Auth verification failed:', authError?.message);
      return sendError(res, 401, 'INVALID_TOKEN', 'Invalid or expired token');
    }
    activeUserId = user.id;
    db = supabase;

    const body = parseBody(req.body);
    const requestId = validateRequestId(body.requestId);
    activeRequestId = requestId;
    const endpoint = validateEndpoint(body.endpoint);
    activeEndpoint = endpoint;
    if (endpoint === SEEDANCE_ENDPOINT) {
      return await readSeedanceVideoStatus(supabase, user.id, requestId, res);
    }
    const falKey = process.env.FAL_KEY;
    if (!falKey) return sendError(res, 500, 'CONFIG_ERROR', 'Video service is temporarily unavailable');
    const statusUrl = validateOptionalFalQueueUrl(body.statusUrl, 'statusUrl');
    const responseUrl = validateOptionalFalQueueUrl(body.responseUrl, 'responseUrl');

    const statusData = await getFalStatus(endpoint, requestId, falKey, statusUrl);
    const status = extractFalStatus(statusData);

    console.log('[video-status] Fal parsed status:', {
      userId: user.id,
      requestId,
      endpoint,
      status,
      usingReturnedStatusUrl: Boolean(statusUrl),
    });

    if (status === 'COMPLETED') {
      const videoUrl = await fetchResultVideoUrl(endpoint, requestId, falKey, responseUrl, statusData);

      if (!videoUrl) {
        const refund = await settleFalVideo(supabase, user.id, requestId, false);
        return res.status(200).json({
          status: 'FAILED',
          error: 'Generation failed. Your credits have been returned.',
          newCredits: refund?.new_balance,
        });
      }

      await settleFalVideo(supabase, user.id, requestId, true);

      return res.status(200).json({
        status: 'COMPLETED',
        videoUrl,
      });
    }

    // Some Fal video endpoints, especially ai-avatar, can keep returning IN_PROGRESS from the
    // status URL even after the response/result URL is already available. If the frontend tells
    // us the job is older than 5 minutes, proactively probe the result URL before saying it is
    // still running. This fixes stuck pending cards after long Lip Sync / AI Avatar runs.
    if ((status === 'IN_PROGRESS' || status === 'IN_QUEUE') && body.createdAt) {
      const jobAgeMs = Date.now() - Number(body.createdAt);
      if (Number.isFinite(jobAgeMs) && jobAgeMs > 5 * 60 * 1000) {
        try {
          const probeResult = await getFalResult(endpoint, requestId, falKey, responseUrl);
          const probeVideoUrl = extractVideoUrl(probeResult);

          if (probeVideoUrl) {
            console.log('[video-status] Proactive result fetch found playable video despite status:', {
              status,
              requestId,
              endpoint,
              jobAgeMs,
              videoUrl: probeVideoUrl,
            });

            await settleFalVideo(supabase, user.id, requestId, true);
            return res.status(200).json({
              status: 'COMPLETED',
              videoUrl: probeVideoUrl,
            });
          }

          console.log('[video-status] Proactive result fetch returned no playable video yet:', {
            status,
            requestId,
            endpoint,
            jobAgeMs,
          });
        } catch (probeErr) {
          console.log(
            '[video-status] Proactive result fetch failed; job may truly still be running:',
            probeErr instanceof Error ? probeErr.message : probeErr
          );
        }
      }
    }

    if (status === 'FAILED' || status === 'CANCELLED') {
      const refund = await settleFalVideo(supabase, user.id, requestId, false);
      return res.status(200).json({
        status: 'FAILED',
        error: 'Generation failed. Your credits have been returned.',
        creditsRefunded: true,
        newCredits: refund?.new_balance,
      });
    }

    return res.status(200).json({
      status: status || 'IN_PROGRESS',
    });
  } catch (err) {
    if (err instanceof ApiError) {
      console.error('[video-status] ApiError:', {
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        details: err.details,
      });

      if (db && activeUserId && activeRequestId && [404, 422].includes(err.statusCode)) {
        const refund = activeEndpoint === SEEDANCE_ENDPOINT
          ? await refundSeedanceGeneration(db, activeUserId, activeRequestId)
          : null;
        const legacyRefund = activeEndpoint === SEEDANCE_ENDPOINT
          ? null : await settleFalVideo(db, activeUserId, activeRequestId, false);
        if (refund && !refund.refunded) {
          return sendError(res, 503, 'REFUND_PENDING', 'Generation failed. Credit reversal is pending support review.');
        }
        return res.status(200).json({
          status: 'FAILED',
          error: err.statusCode === 422
            ? 'The uploaded image does not meet the generation requirements. Your credits have been returned.'
            : 'Generation failed. Your credits have been returned.',
          creditsRefunded: true,
          newCredits: refund?.newBalance ?? legacyRefund?.new_balance,
        });
      }
      return sendError(res, err.statusCode, err.code, 'Unable to check generation status. Please try again later.');
    }

    console.error('[video-status] Unexpected error:', err);

    return sendError(
      res,
      500,
      'VIDEO_STATUS_FAILED',
      'Unable to check generation status. Please try again later.'
    );
  }
}

function parseBody(body: unknown): RequestBody {
  if (!body) return {};

  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as RequestBody;
    } catch {
      throw new ApiError(400, 'INVALID_JSON', 'Invalid JSON request body');
    }
  }

  if (typeof body === 'object') {
    return body as RequestBody;
  }

  throw new ApiError(400, 'INVALID_INPUT', 'Invalid request body');
}

function validateRequestId(value: unknown): string {
  if (!value || typeof value !== 'string' || !value.trim()) {
    throw new ApiError(400, 'INVALID_INPUT', 'requestId is required');
  }

  return value.trim();
}

function validateEndpoint(value: unknown): string {
  if (!value || typeof value !== 'string' || !value.trim()) {
    throw new ApiError(400, 'INVALID_INPUT', 'endpoint is required');
  }

  const endpoint = value.trim();

  if (!ALLOWED_ENDPOINTS.has(endpoint)) {
    throw new ApiError(400, 'INVALID_ENDPOINT', 'Unsupported video endpoint');
  }

  return endpoint;
}

function validateOptionalFalQueueUrl(value: unknown, fieldName: string): string | undefined {
  if (!value) return undefined;

  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_INPUT', `${fieldName} must be a string`);
  }

  const url = value.trim();
  if (!url) return undefined;

  if (!url.startsWith(FAL_QUEUE_BASE_URL)) {
    throw new ApiError(400, 'INVALID_INPUT', `${fieldName} must be a Fal queue URL`);
  }

  return url;
}

function getHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

async function fetchResultVideoUrl(
  endpoint: string,
  requestId: string,
  falKey: string,
  responseUrl: string | undefined,
  statusData: Record<string, unknown>
): Promise<string | null> {
  // Do not use status_url / response_url as the playable video URL.
  // Fal status payloads often include response_url, and using that URL in a <video> tag causes a visible-but-unplayable card.
  const result = await getFalResult(endpoint, requestId, falKey, responseUrl);
  const videoUrl = extractVideoUrl(result) || extractVideoUrlFromCompletedStatus(statusData);

  if (!videoUrl) {
    console.error(
      '[video-status] Fal result missing playable video URL:',
      safeStringify({ statusData, result }).slice(0, 3500)
    );
    return null;
  }

  console.log('[video-status] Extracted playable video URL:', videoUrl);
  return videoUrl;
}

async function getFalStatus(
  endpoint: string,
  requestId: string,
  falKey: string,
  statusUrl?: string
): Promise<Record<string, unknown>> {
  const url = statusUrl || `${FAL_QUEUE_BASE_URL}/${endpoint}/requests/${requestId}/status`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Key ${falKey}`,
    },
  });

  const data = await readJsonOrText(response);

  console.log('[video-status] Raw Fal response:', safeStringify(data).slice(0, 4000));

  if (!response.ok) {
    console.error('[video-status] Fal status HTTP error:', {
      falHttpStatus: response.status,
      falStatusText: response.statusText,
      url,
      endpoint,
      requestId,
      falBody: data,
    });

    throw new ApiError(
      mapFalStatusToHttp(response.status),
      response.status === 404 ? 'FAL_STATUS_NOT_FOUND' : 'FAL_STATUS_FAILED',
      `Fal status failed. HTTP ${response.status} ${response.statusText}: ${extractFalErrorMessage(data)}`,
      {
        falHttpStatus: response.status,
        falStatusText: response.statusText,
        url,
        endpoint,
        requestId,
        falBody: data,
      }
    );
  }

  if (!isRecord(data)) {
    throw new ApiError(
      502,
      'FAL_STATUS_INVALID_RESPONSE',
      'Invalid Fal status response',
      data
    );
  }

  return data;
}

async function getFalResult(
  endpoint: string,
  requestId: string,
  falKey: string,
  responseUrl?: string
): Promise<unknown> {
  const url = responseUrl || `${FAL_QUEUE_BASE_URL}/${endpoint}/requests/${requestId}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Key ${falKey}`,
    },
  });

  const data = await readJsonOrText(response);

  console.log('[video-status] Raw Fal result response:', safeStringify(data).slice(0, 4000));

  if (!response.ok) {
    console.error('[video-status] Fal result HTTP error:', {
      falHttpStatus: response.status,
      falStatusText: response.statusText,
      url,
      endpoint,
      requestId,
      falBody: data,
    });

    throw new ApiError(
      mapFalStatusToHttp(response.status),
      response.status === 404 ? 'FAL_RESULT_NOT_FOUND' : 'FAL_RESULT_FAILED',
      `Fal result failed. HTTP ${response.status} ${response.statusText}: ${extractFalErrorMessage(data)}`,
      {
        falHttpStatus: response.status,
        falStatusText: response.statusText,
        url,
        endpoint,
        requestId,
        falBody: data,
      }
    );
  }

  return data;
}

function extractFalStatus(data: unknown): string {
  const candidates = [
    ['status'],
    ['data', 'status'],
    ['result', 'status'],
    ['output', 'status'],
    ['queue_status'],
    ['queueStatus'],
    ['state'],
    ['data', 'state'],
    ['request', 'status'],
  ];

  for (const path of candidates) {
    const value = getNestedString(data, path);
    if (value) return normalizeFalStatus(value);
  }

  const completed = getNestedBoolean(data, ['completed']) || getNestedBoolean(data, ['done']);
  if (completed) return 'COMPLETED';

  const failed = getNestedBoolean(data, ['failed']) || getNestedBoolean(data, ['error']);
  if (failed) return 'FAILED';

  return 'IN_PROGRESS';
}

function normalizeFalStatus(value: string): string {
  const normalized = value.trim().toUpperCase().replace(/-/g, '_').replace(/\s+/g, '_');

  if (normalized === 'OK' || normalized === 'SUCCESS' || normalized === 'SUCCEEDED' || normalized === 'COMPLETE') {
    return 'COMPLETED';
  }

  if (normalized === 'RUNNING' || normalized === 'PROCESSING' || normalized === 'IN_PROGRESS') {
    return 'IN_PROGRESS';
  }

  if (normalized === 'QUEUED' || normalized === 'PENDING' || normalized === 'IN_QUEUE') {
    return 'IN_QUEUE';
  }

  if (normalized === 'CANCELED') return 'CANCELLED';

  return normalized;
}

function extractVideoUrl(result: unknown): string | null {
  const candidates = [
    ['video', 'url'],
    ['data', 'video', 'url'],
    ['output', 'video', 'url'],
    ['result', 'video', 'url'],
    ['data', 'result', 'video', 'url'],
    ['response', 'video', 'url'],
    ['video_url'],
    ['videoUrl'],
    ['data', 'video_url'],
    ['data', 'videoUrl'],
    ['output', 'video_url'],
    ['result', 'video_url'],
    ['videos', '0', 'url'],
    ['data', 'videos', '0', 'url'],
    ['output', 'videos', '0', 'url'],
  ];

  for (const path of candidates) {
    const value = getNestedString(result, path);
    if (isPlayableVideoUrl(value, path)) return value;
  }

  return findVideoUrlDeep(result, []);
}

function extractVideoUrlFromCompletedStatus(statusData: unknown): string | null {
  // Only accept explicit output video fields from the status response.
  // Never accept response_url/status_url/cancel_url here.
  const candidates = [
    ['video', 'url'],
    ['data', 'video', 'url'],
    ['output', 'video', 'url'],
    ['result', 'video', 'url'],
    ['video_url'],
    ['videoUrl'],
    ['data', 'video_url'],
    ['data', 'videoUrl'],
  ];

  for (const path of candidates) {
    const value = getNestedString(statusData, path);
    if (isPlayableVideoUrl(value, path)) return value;
  }

  return null;
}

function findVideoUrlDeep(value: unknown, path: string[]): string | null {
  if (!value) return null;

  if (typeof value === 'string') {
    return isPlayableVideoUrl(value, path) ? value : null;
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findVideoUrlDeep(value[index], [...path, String(index)]);
      if (found) return found;
    }
    return null;
  }

  if (isRecord(value)) {
    for (const [key, nested] of Object.entries(value)) {
      const nextPath = [...path, key];
      if (shouldSkipUrlKey(key)) continue;
      if (typeof nested === 'string' && isPlayableVideoUrl(nested, nextPath)) return nested;
    }

    for (const [key, nested] of Object.entries(value)) {
      if (shouldSkipUrlKey(key)) continue;
      const found = findVideoUrlDeep(nested, [...path, key]);
      if (found) return found;
    }
  }

  return null;
}

function shouldSkipUrlKey(key: string): boolean {
  return /^(status_url|response_url|cancel_url|logs_url|request_url|queue_url|webhook_url)$/i.test(key);
}

function isPlayableVideoUrl(value: string | null, path: string[] = []): value is string {
  if (!value || typeof value !== 'string') return false;
  const url = value.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) return false;

  // Queue/API URLs are JSON endpoints, not playable media files.
  if (/queue\.fal\.run/i.test(url) || /\/requests\//i.test(url)) return false;
  if (/status_url|response_url|cancel_url|request_url|queue_url/i.test(path.join('.'))) return false;

  const pathText = path.join('.').toLowerCase();
  const pathLooksLikeVideo = /video|output|result|file/.test(pathText);
  const urlLooksLikeVideo = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
  const isFalMedia = /fal\.media/i.test(url);

  return urlLooksLikeVideo || (isFalMedia && pathLooksLikeVideo);
}

async function readJsonOrText(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function extractFalErrorMessage(data: unknown): string {
  if (!data) return 'Unknown Fal error';

  if (typeof data === 'string') return data;

  if (isRecord(data)) {
    const direct =
      getNestedString(data, ['error']) ||
      getNestedString(data, ['message']) ||
      getNestedString(data, ['detail']) ||
      getNestedString(data, ['detail', 'message']) ||
      getNestedString(data, ['detail', 'error']) ||
      getNestedString(data, ['data', 'error']) ||
      getNestedString(data, ['data', 'message']);

    if (direct) return direct;

    try {
      return JSON.stringify(data).slice(0, 500);
    } catch {
      return 'Unknown Fal error';
    }
  }

  return 'Unknown Fal error';
}

function getNestedString(obj: unknown, path: string[]): string | null {
  let current: unknown = obj;

  for (const key of path) {
    if (!isRecord(current)) return null;
    current = current[key];
  }

  return typeof current === 'string' && current.trim() ? current.trim() : null;
}

function getNestedBoolean(obj: unknown, path: string[]): boolean {
  let current: unknown = obj;

  for (const key of path) {
    if (!isRecord(current)) return false;
    current = current[key];
  }

  return current === true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function mapFalStatusToHttp(status: number): number {
  if (status === 400) return 400;
  if (status === 401 || status === 403) return 502;
  if (status === 404) return 404;
  if (status === 408) return 504;
  if (status === 429) return 503;
  if (status >= 500) return 503;
  return 502;
}


type StatusResponse = { status(code: number): { json(payload: Record<string, unknown>): unknown } };

export async function readSeedanceVideoStatus(supabase: SupabaseClient, userId: string, requestId: string, res: StatusResponse) {
  const apiKey = process.env.EVOLINK_API_KEY;
  if (!apiKey) return sendError(res, 500, 'CONFIG_ERROR', 'Seedance service is not configured');
  let { data: job, error: jobError } = await supabase.from('seedance_reference_jobs')
    .select('request_id,video_url')
    .eq('request_id', requestId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!job && !jobError) {
    // A model submission may succeed while registration briefly fails. Recover only
    // from a debit already tied to this authenticated user and request ID.
    const { data: debit } = await supabase.from('creem_generation_debits')
      .select('template_run_id').eq('request_id', requestId).eq('user_id', userId)
      .eq('status', 'submitted').maybeSingle();
    if (debit) {
      const { error: recoveryError } = await supabase.from('seedance_reference_jobs').upsert({
        request_id: requestId, user_id: userId, template_run_id: debit.template_run_id,
      }, { onConflict: 'request_id', ignoreDuplicates: true });
      if (recoveryError) return sendError(res, 503, 'JOB_REGISTRATION_PENDING', 'Video was submitted. Please retry its status shortly.');
      job = { request_id: requestId, video_url: null };
    }
  }
  if (jobError || !job) return sendError(res, 404, 'JOB_NOT_FOUND', 'This video task does not belong to your account.');
  if (job.video_url) {
    const { error: settlementError } = await supabase.from('creem_generation_debits')
      .update({ status: 'completed', updated_at: new Date().toISOString() })
      .eq('request_id', requestId).eq('user_id', userId).eq('status', 'submitted');
    if (settlementError) {
      console.error('[video-status] Seedance settlement update failed:', settlementError.code);
      return sendError(res, 503, 'SETTLEMENT_UNAVAILABLE', 'Video is saved. Retry status to finish settlement.');
    }
    await attachSeedanceResult(supabase, requestId, userId);
    return res.status(200).json({ status: 'COMPLETED', videoUrl: job.video_url });
  }
  const task = await getSeedanceTask(apiKey, requestId);
  const state = String(task.status || '').toLowerCase();
  if (state === 'failed' || state === 'cancelled' || state === 'canceled') {
    const refund = await refundSeedanceGeneration(supabase, userId, requestId);
    if (!refund.refunded) return sendError(res, 503, 'REFUND_PENDING', 'Generation failed. Credit reversal is pending support review.');
    return res.status(200).json({ status: 'FAILED', error: 'Generation failed. Your credits have been returned.', creditsRefunded: true, newCredits: refund.newBalance });
  }
  if (state !== 'completed') return res.status(200).json({ status: state === 'pending' ? 'IN_QUEUE' : 'IN_PROGRESS' });
  const providerUrl = seedanceResultUrl(task);
  if (!providerUrl) return sendError(res, 502, 'RESULT_MISSING', 'EvoLink completed without a playable video.');
  let videoUrl: string;
  try {
    const response = await fetch(providerUrl, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Download failed (${response.status})`);
    const length = Number(response.headers.get('content-length') || 0);
    if (length > 60 * 1024 * 1024) throw new Error('Result exceeds the storage size limit.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 60 * 1024 * 1024) throw new Error('Result exceeds the storage size limit.');
    const path = `${userId}/seedance-reference/${encodeURIComponent(requestId)}.mp4`;
    const { error: storageError } = await supabase.storage.from('workflow-final-videos')
      .upload(path, bytes, { contentType: 'video/mp4', upsert: true });
    if (storageError) throw storageError;
    videoUrl = supabase.storage.from('workflow-final-videos').getPublicUrl(path).data.publicUrl;
  } catch (storageError) {
    console.error('[video-status] Seedance result could not be archived:', storageError);
    return sendError(res, 503, 'RESULT_STORAGE_UNAVAILABLE', 'Video is ready but could not be saved yet. Please retry shortly.');
  }
  const { error: updateError } = await supabase.from('seedance_reference_jobs').update({ video_url: videoUrl }).eq('request_id', requestId).eq('user_id', userId);
  if (updateError) return sendError(res, 503, 'RESULT_SAVE_FAILED', 'Video is ready but could not be saved yet. Please retry shortly.');
  const { error: settlementError } = await supabase.from('creem_generation_debits')
    .update({ status: 'completed', updated_at: new Date().toISOString() })
    .eq('request_id', requestId).eq('user_id', userId).eq('status', 'submitted');
  if (settlementError) {
    console.error('[video-status] Seedance settlement update failed:', settlementError.code);
    return sendError(res, 503, 'SETTLEMENT_UNAVAILABLE', 'Video is saved. Retry status to finish settlement.');
  }
  await supabase.rpc('complete_video_generation', { p_user_id: userId, p_request_id: requestId });
  await attachSeedanceResult(supabase, requestId, userId);
  return res.status(200).json({ status: 'COMPLETED', videoUrl });
}

async function attachSeedanceResult(supabase: SupabaseClient, requestId: string, userId: string) {
  const { data, error } = await supabase.from('creem_generation_debits').select('request_id')
    .eq('request_id', requestId).eq('user_id', userId).eq('status', 'completed').maybeSingle();
  if (error) throw error;
  if (!data) return;
  const result = await supabase.rpc('service_attach_seedance_result', { p_request_id: requestId });
  if (result.error) throw result.error;
}

function sendError(
  res: StatusResponse,
  statusCode: number,
  code: string,
  error: string,
  _details?: unknown
) {
  return res.status(statusCode).json({
    success: false,
    error,
    code,
  });
}

async function refundSeedanceGeneration(
  supabase: any, userId: string, requestId: string,
): Promise<{ refunded: boolean; newBalance?: number }> {
  const { data: debit, error: lookupError } = await supabase.from('creem_generation_debits')
    .select('wallet_id,debit_id,status').eq('request_id', requestId).eq('user_id', userId).maybeSingle();
  if (lookupError) {
    console.error('[video-status] Could not check Creem settlement:', lookupError);
    if (lookupError.code === '42P01' || lookupError.code === 'PGRST205') {
      const legacy = await refundFailedGeneration(supabase, userId, requestId);
      return { refunded: Boolean(legacy && legacy.success !== false), newBalance: Number(legacy?.new_balance) };
    }
    return { refunded: false };
  }
  if (!debit) {
    const legacy = await refundFailedGeneration(supabase, userId, requestId);
    return { refunded: Boolean(legacy && legacy.success !== false), newBalance: Number(legacy?.new_balance) };
  }
  const key = process.env.CREEM_API_KEY;
  if (!usableCreemKey(key) || !debit.debit_id) return { refunded: false };
  const provider = createCreemBillingProvider(key);
  try {
    if (debit.status !== 'reversed') {
      await provider.reverse({ walletId: debit.wallet_id, transactionId: debit.debit_id });
      const { error: saveError } = await supabase.from('creem_generation_debits')
        .update({ status: 'reversed', updated_at: new Date().toISOString() })
        .eq('request_id', requestId).eq('user_id', userId);
      if (saveError) throw saveError;
    }
    return { refunded: true, newBalance: await provider.balance(debit.wallet_id) };
  } catch (error) {
    console.error('[video-status] Creem reversal needs reconciliation:', error);
    return { refunded: false };
  }
}

async function refundFailedGeneration(supabase: any, userId: string, requestId: string) {
  const { data, error } = await supabase.rpc('refund_failed_video_generation', {
    p_user_id: userId,
    p_request_id: requestId,
  });
  if (error) console.error('[video-status] Credit refund failed:', { userId, requestId, error });
  return data;
}

async function settleFalVideo(supabase: any, userId: string, providerRequestId: string, success: boolean) {
  const { data: charge, error } = await supabase.from('creem_media_debits')
    .select('request_id').eq('provider_request_id', providerRequestId).eq('user_id', userId).maybeSingle();
  if (error || !charge) throw new Error('SETTLEMENT_UNAVAILABLE');
  const result = await finishMediaGeneration(supabase, userId, charge.request_id, success);
  return { new_balance: result.balance };
}
