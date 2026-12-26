import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkflowDefinition, WorkflowStep } from '../workflows/types.js';
import type { QuickUseDefinition } from '../workflows/quickUseTypes.js';
import { estimateSeedanceCredits, priceSeedanceCredits, SEEDANCE_CREDITS, type SeedanceQuality } from '../utils/seedancePricing.js';
import { GENERIC_VIDEO_TEMPLATE_ID } from '../utils/genericVideoTemplate.js';
import { readMp4DurationSeconds } from '../supabase/functions/_shared/mp4Duration.js';

export { SEEDANCE_CREDITS };
export const SEEDANCE_TEMPLATE_ID = '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600';
export const SEEDANCE_ENDPOINT = 'evolink/seedance-2.0-reference-to-video';
export const SEEDANCE_MODEL = 'seedance-2.0-reference-to-video';

type ReferenceType = 'image' | 'video' | 'audio';
type SeedancePayload = {
  prompt: string;
  image_urls: string[];
  video_urls: string[];
  audio_urls: string[];
  duration: number;
  quality: SeedanceQuality;
  aspect_ratio: string;
  generate_audio: boolean;
};

const extensions = {
  image: new Set(['jpg', 'jpeg', 'png', 'webp']),
  video: new Set(['mp4', 'mov']),
  audio: new Set(['mp3', 'wav']),
};
const isSupportedImage = (bytes: Uint8Array): boolean => (
  bytes.length >= 12 && (
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    || (String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
      && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP')
  )
);
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function validatePrompt(prompt: unknown, step: WorkflowStep, definition: QuickUseDefinition): string {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) throw new Error('The Seedance prompt is missing or too long.');
  const authored = step.parameters.prompt;
  if (typeof authored !== 'string') throw new Error('The published template has no prompt.');
  const editable = definition.promptTemplates?.find((item) => item.stepId === step.id && item.parameterKey === 'prompt');
  if (!editable) {
    if (prompt !== authored) throw new Error('This template does not allow editing its prompt.');
    return prompt;
  }
  const variables = new Map(editable.variables.map((variable) => [variable.key, variable]));
  const parts = editable.template.split(/(\{\{quick_use\.[a-z][a-z0-9_]*\}\})/g);
  const pattern = parts.map((part) => {
    const variable = /^\{\{quick_use\.([a-z][a-z0-9_]*)\}\}$/.exec(part);
    if (!variable) return escapeRegex(part);
    const definitionForVariable = variables.get(variable[1]);
    if (!definitionForVariable) throw new Error('The published prompt contains an unknown editable field.');
    const candidateId = `quick-use:prompt:${encodeURIComponent(step.id)}:${encodeURIComponent('prompt')}:${encodeURIComponent(variable[1])}`;
    const exposed = definition.blocks.some((block) => block.candidateId === candidateId);
    return exposed ? '[\\s\\S]{0,2000}' : escapeRegex(definitionForVariable.defaultValue);
  }).join('');
  if (!new RegExp(`^${pattern}$`).test(prompt)) throw new Error('The prompt changed outside the parts allowed by this template.');
  return prompt;
}

function checkedUploadUrl(value: unknown, origin: string, userId: string, type: ReferenceType): string {
  if (typeof value !== 'string') throw new Error(`Upload a ${type} reference.`);
  const url = new URL(value);
  const root = new URL(origin);
  if (url.protocol !== 'https:' && root.protocol === 'https:') throw new Error('Reference links must use HTTPS.');
  if (url.origin !== root.origin || !url.pathname.startsWith(`/storage/v1/object/sign/user-uploads/${userId}/`) || !url.searchParams.has('token')) {
    throw new Error('The reference must be a signed upload belonging to the current user.');
  }
  const extension = decodeURIComponent(url.pathname).split('.').pop()?.toLowerCase() || '';
  if (!extensions[type].has(extension)) throw new Error(`This ${type} file format is not supported by Seedance.`);
  return url.toString();
}

function inputPromptTokens(prompt: string, slots: Array<{ slot: string; assetType: ReferenceType }>): string {
  const counts = { image: 0, video: 0, audio: 0 };
  const tags = new Map(slots.map(({ slot, assetType }) => {
    counts[assetType] += 1;
    return [slot, `@${assetType}${counts[assetType]}`];
  }));
  return prompt.replace(/\{\{input\.([a-z][a-z0-9_]*)\}\}/g, (_token, slot: string) => {
    const tag = tags.get(slot);
    if (!tag) throw new Error(`Prompt references an unavailable input: ${slot}.`);
    return tag;
  });
}

export async function prepareSeedanceTemplateRequest(
  supabase: SupabaseClient,
  userId: string,
  runId: string | undefined,
  stepId: string | undefined,
  capability: string | undefined,
  prompt: unknown,
  referenceInputs: Record<string, unknown> | undefined,
  storageUrl: string,
  requestedDuration?: number,
): Promise<{ payload: SeedancePayload; credits: number; templateId: string }> {
  if (!runId || !stepId || capability !== 'video.seedance_reference') throw new Error('Seedance is available only through a published template.');
  const { data: run, error: runError } = await supabase.from('template_runs')
    .select('template_id,template_version_id,user_id')
    .eq('id', runId).eq('user_id', userId).maybeSingle();
  if (runError || !run?.template_id || !run.template_version_id) throw new Error('The template run could not be verified.');
  const { data: version, error: versionError } = await supabase.from('template_versions')
    .select('workflow,quick_use_definition,version_status')
    .eq('id', run.template_version_id).eq('template_id', run.template_id).maybeSingle();
  if (versionError || !version || !['published', 'archived'].includes(version.version_status)) throw new Error('The published template version is unavailable.');
  const workflow = version.workflow as WorkflowDefinition;
  const definition = version.quick_use_definition as QuickUseDefinition | null;
  const step = workflow?.steps?.find((item) => item.id === stepId && item.capability === capability);
  if (!step || !definition) throw new Error('The Seedance step is not in this template version.');
  const allowedReplacements = new Set((definition.replaceableMaterials || [])
    .filter((item) => item.binding.stepId === stepId)
    .filter((item) => definition.blocks.some((block) => block.candidateId === `quick-use:input:${encodeURIComponent(stepId)}:${encodeURIComponent(item.binding.slot)}`))
    .map((item) => item.binding.slot));
  const supplied = referenceInputs && typeof referenceInputs === 'object' ? referenceInputs : {};
  const knownSlots = new Set(step.inputs.map((input) => input.slot));
  if (Object.keys(supplied).some((slot) => !knownSlots.has(slot))) throw new Error('The request contains an unconfigured reference.');

  const references: Record<ReferenceType, string[]> = { image: [], video: [], audio: [] };
  const orderedSlots: Array<{ slot: string; assetType: ReferenceType }> = [];
  let fixedVideoSeconds = 0;
  let hasUserVideo = false;
  let genericSourceSeconds = 0;
  for (const input of step.inputs) {
    const type = input.assetType;
    const replacement = supplied[input.slot];
    if (replacement && !allowedReplacements.has(input.slot)) {
      throw new Error(`This template does not allow replacing ${input.slot}.`);
    }
    let url: string | undefined;
    if (replacement) {
      url = checkedUploadUrl(replacement, storageUrl, userId, type);
      if (type === 'video') hasUserVideo = true;
      if (run.template_id === GENERIC_VIDEO_TEMPLATE_ID) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not verify ${input.slot}.`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (type === 'video') {
          if (input.slot !== 'source_video' || bytes.length === 0 || bytes.length > 25 * 1024 * 1024) throw new Error('Original video must be at most 25 MB.');
          genericSourceSeconds = readMp4DurationSeconds(bytes);
          if (genericSourceSeconds < 4 || genericSourceSeconds > 15) throw new Error('Original video must be 4–15 seconds.');
        } else if (type === 'image' && (bytes.length >= 10_000_000 || !isSupportedImage(bytes))) {
          throw new Error('Each reference image must be JPG, PNG or WebP and under 10 MB.');
        }
      }
    } else if (input.source === 'previous_step') {
      if (!input.fromStepId) throw new Error(`The upstream reference ${input.slot} has no source step.`);
      const sourceStep = workflow.steps.find((item) => item.id === input.fromStepId);
      if (!sourceStep || sourceStep.order >= step.order || sourceStep.output.assetType !== type) {
        throw new Error(`The upstream reference ${input.slot} is invalid.`);
      }
      const { data: runStep, error: runStepError } = await supabase.from('template_run_steps')
        .select('status,generation_id,result_url')
        .eq('run_id', runId).eq('step_id', input.fromStepId).maybeSingle();
      if (runStepError || runStep?.status !== 'completed') {
        throw new Error(`The upstream reference ${input.slot} is not ready.`);
      }
      let upstreamSeconds = Number(sourceStep.parameters.duration);
      if (runStep.generation_id) {
        const { data: generation, error: generationError } = await supabase.from('generations')
          .select('user_id,template_run_id,image_url,video_url,audio_url,video_duration')
          .eq('id', runStep.generation_id).eq('user_id', userId).maybeSingle();
        if (generationError || !generation || generation.template_run_id !== runId) {
          throw new Error(`The upstream result ${input.slot} could not be verified.`);
        }
        url = type === 'video' ? generation.video_url || generation.image_url
          : type === 'audio' ? generation.audio_url || generation.image_url
            : generation.image_url;
        if (type === 'video' && Number(generation.video_duration) > 0) upstreamSeconds = Number(generation.video_duration);
      } else {
        url = runStep.result_url || undefined;
      }
      if (!url || new URL(url).protocol !== 'https:') throw new Error(`The upstream reference ${input.slot} has no usable result.`);
      if (type === 'video') {
        if (!Number.isFinite(upstreamSeconds) || upstreamSeconds < 2 || upstreamSeconds > 15) {
          throw new Error(`The upstream video ${input.slot} must be 2–15 seconds.`);
        }
        fixedVideoSeconds += upstreamSeconds;
      }
    } else if (input.source === 'template_asset' && input.templateAssetId) {
      const { data: asset, error: assetError } = await supabase.from('template_assets')
        .select('asset_type,mime_type,storage_bucket,storage_path,public_url,duration_seconds')
        .eq('id', input.templateAssetId).eq('template_id', run.template_id).eq('version_id', run.template_version_id).maybeSingle();
      if (assetError || !asset || asset.asset_type !== type) throw new Error(`The template reference ${input.slot} is unavailable.`);
      const allowedMime = type === 'image'
        ? ['image/jpeg', 'image/png', 'image/webp']
        : type === 'video'
          ? ['video/mp4', 'video/quicktime']
          : ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav'];
      if (asset.mime_type && !allowedMime.includes(asset.mime_type)) throw new Error(`The template reference ${input.slot} has an unsupported format.`);
      if (asset.storage_bucket && asset.storage_path) {
        const { data: signed, error: signError } = await supabase.storage.from(asset.storage_bucket).createSignedUrl(asset.storage_path, 6 * 60 * 60);
        if (signError || !signed?.signedUrl) throw new Error(`Could not access ${input.slot}.`);
        url = signed.signedUrl;
      } else if (asset.public_url?.startsWith('https://')) url = asset.public_url;
      if (type === 'video') {
        const seconds = asset.duration_seconds == null && run.template_id === SEEDANCE_TEMPLATE_ID
          ? 6.04 : Number(asset.duration_seconds);
        if (!Number.isFinite(seconds) || seconds < 2 || seconds > 15) throw new Error(`Reference video ${input.slot} must be 2–15 seconds.`);
        fixedVideoSeconds += seconds;
      }
    }
    if (!url && input.required) throw new Error(`Required reference ${input.slot} is missing.`);
    if (url) {
      references[type].push(url);
      orderedSlots.push({ slot: input.slot, assetType: type });
    }
  }
  if (references.video.length === 0) throw new Error('A Seedance reference video is required.');
  if (run.template_id === GENERIC_VIDEO_TEMPLATE_ID && (references.video.length !== 1 || references.image.length > 3 || references.audio.length > 0 || genericSourceSeconds === 0)) {
    throw new Error('This template accepts one original video and up to three reference images.');
  }
  if (references.image.length > 9 || references.video.length > 3 || references.audio.length > 3 || fixedVideoSeconds > 15) {
    throw new Error('The references exceed Seedance 2.0 limits.');
  }
  const duration = run.template_id === GENERIC_VIDEO_TEMPLATE_ID ? Number(requestedDuration) : Number(step.parameters.duration ?? 5);
  const quality = step.parameters.quality ?? '480p';
  const aspectRatio = step.parameters.aspectRatio ?? 'adaptive';
  if (!Number.isInteger(duration) || duration < 4 || duration > 15) throw new Error('Invalid Seedance output duration.');
  if (run.template_id === GENERIC_VIDEO_TEMPLATE_ID && (duration !== Math.max(5, Math.ceil(genericSourceSeconds)) || quality !== '480p')) {
    throw new Error('Output duration must match the uploaded video and quality must be 480p.');
  }
  if (!['480p', '720p', '1080p'].includes(String(quality))) throw new Error('Invalid Seedance quality.');
  if (!['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].includes(String(aspectRatio))) throw new Error('Invalid Seedance aspect ratio.');
  const validatedPrompt = validatePrompt(prompt, step, definition);
  const videoSecondsForQuote = run.template_id === GENERIC_VIDEO_TEMPLATE_ID ? genericSourceSeconds : hasUserVideo ? 15 : fixedVideoSeconds;
  const legacyPrice = run.template_id === SEEDANCE_TEMPLATE_ID
    && duration === 5 && quality === '480p' && !hasUserVideo && fixedVideoSeconds <= 7;
  const baseCredits = legacyPrice
    ? SEEDANCE_CREDITS
    : estimateSeedanceCredits(duration, videoSecondsForQuote, quality as SeedanceQuality);
  const credits = priceSeedanceCredits(baseCredits, step.parameters.priceAdjustmentCredits);
  return {
    credits,
    templateId: run.template_id,
    payload: {
      prompt: inputPromptTokens(validatedPrompt, orderedSlots),
      image_urls: references.image,
      video_urls: references.video,
      audio_urls: references.audio,
      duration,
      quality: quality as SeedanceQuality,
      aspect_ratio: String(aspectRatio),
      generate_audio: step.parameters.generateAudio !== false,
    },
  };
}

export async function submitSeedanceJob(apiKey: string, payload: SeedancePayload): Promise<string> {
  const response = await fetch('https://api.evolink.ai/v1/videos/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: SEEDANCE_MODEL,
      ...payload,
      image_urls: payload.image_urls.length ? payload.image_urls : undefined,
      audio_urls: payload.audio_urls.length ? payload.audio_urls : undefined,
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
    signal: AbortSignal.timeout(15_000),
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
