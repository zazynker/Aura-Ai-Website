import { supabase } from './supabase';
import { fetchPublicProfiles } from './profileApi';
import type {
  QuickUseDefinition,
  QuickUsePresentationDefinition,
} from '../workflows/quickUseTypes';
import {
  QUICK_USE_EXAMPLE_ASSET_KEY_PREFIX,
  deriveQuickUseCandidates,
  toQuickUsePresentationDefinition,
} from '../workflows/quickUseCandidates';
import { validateQuickUseDefinition } from '../workflows/quickUseValidators';
import type { WorkflowCapabilityKey } from '../workflows/types';

export interface TemplateDetailMaterial {
  id: string;
  name: string;
  type: 'image' | 'video' | 'audio';
  permission: 'preview' | 'download';
  url: string;
}

export interface TemplateDetailResult {
  id: string;
  type: 'image' | 'video' | 'audio';
  url: string;
  thumbnail?: string;
  thumbnailIsFallback?: boolean;
}

export interface TemplateDetailStep {
  id: string;
  name: string;
  featureName: string;
  materials: TemplateDetailMaterial[];
  prompt: string;
  settings: Record<string, unknown>;
  results: TemplateDetailResult[];
  locked?: boolean;
}

export interface TemplateQuickUseCreditStep {
  id: string;
  capability: WorkflowCapabilityKey;
  parameters: Record<string, unknown>;
  imageInputs: Array<{ slot: string; hasDefault: boolean }>;
  seedanceLegacyPrice?: boolean;
  seedanceVideoInputs?: Array<{ slot: string; durationSeconds: number; required: boolean }>;
  /**
   * Steps this one consumes through a previous_step input. If any of them has
   * to be regenerated, so does this one — which is what makes the credit quote
   * match what the run actually charges.
   */
  dependsOnStepIds: string[];
  /**
   * Whether the template ships its own result for this step. Without one there
   * is nothing to reuse and the step always runs.
   */
  hasTemplateResult: boolean;
}

export interface RealTemplateDetail {
  id: string;
  versionId: string;
  slug: string;
  name: string;
  status: 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';
  creatorId: string | null;
  creatorName?: string;
  creatorAvatarUrl?: string | null;
  usageCount: number;
  description: string;
  finalResult: TemplateDetailResult;
  steps: TemplateDetailStep[];
  quickUseCreditSteps: TemplateQuickUseCreditStep[];
  singleGenerationQuote?: import('./singleGenerationQuote').SingleGenerationQuote | null;
  quickUseDefinition: QuickUsePresentationDefinition | null;
  quickUseUnavailableReason?: string;
  quickUseExampleUrls: Record<string, string>;
  /** False when the admin turned step reuse off for this published version. */
  quickUseStepReuseEnabled: boolean;
}

interface AssetRow {
  id: string;
  asset_key: string;
  asset_type: 'image' | 'video' | 'audio';
  generation_id: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  public_url: string | null;
  is_reusable: boolean;
  duration_seconds: number | null;
}

const FEATURE_NAMES: Record<string, string> = {
  'image.text_to_image': 'Image Generation',
  'image.replace_product': 'Replace Product',
  'image.modify': 'Modify Image',
  'video.image_to_video': 'Image to Video',
  'video.seedance_reference': 'Seedance 2.0 Reference to Video',
  'video.motion_control': 'Motion Control',
  'video.lip_sync_image': 'Image Lip Sync',
  'video.lip_sync_video': 'Video Lip Sync',
  'audio.text_to_speech': 'Text to Speech',
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VIDEO_URL_PATTERN = /\.(mp4|webm|mov|m4v)(?:$|[?#])/i;

function displaySettings(
  parameters: Record<string, unknown> | undefined,
  capability: string,
) {
  const settings = Object.fromEntries(
    Object.entries(parameters || {}).filter(([key, value]) => (
      key !== 'prompt'
      && (typeof value === 'string'
        || typeof value === 'number'
        || typeof value === 'boolean')
    )),
  );
  if (capability === 'image.text_to_image' && !settings.model) {
    settings.model = 'gpt-image-2';
  }
  return settings;
}

const creditParameters = (parameters: Record<string, unknown> | undefined) => Object.fromEntries(
  Object.entries(parameters || {}).filter(([key, value]) => (
    ['model', 'quality', 'resolution', 'ratio', 'outputCount', 'duration', 'generateAudio', 'priceAdjustmentCredits', 'cashPriceCents'].includes(key)
    && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
  )),
);

export async function fetchPublicTemplateDetail(
  idOrSlug: string,
): Promise<RealTemplateDetail> {
  const response = await fetch(`/api/public-template-detail?id=${encodeURIComponent(idOrSlug)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => ({})) as {
    success?: boolean;
    template?: RealTemplateDetail;
    error?: unknown;
  };
  if (!response.ok || !payload.success || !payload.template) {
    throw new Error(readApiErrorMessage(payload.error, 'This published template could not be loaded.'));
  }
  return payload.template;
}

function readApiErrorMessage(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['message', 'error', 'details', 'hint']) {
      const nested = record[key];
      if (typeof nested === 'string' && nested.trim()) return nested;
    }
  }
  return fallback;
}

async function createReadableUrls(assets: AssetRow[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  await Promise.all(
    assets.map(async (asset) => {
      if (asset.public_url) {
        urls.set(asset.id, asset.public_url);
        return;
      }
      if (!asset.storage_bucket || !asset.storage_path) return;
      const { data, error } = await supabase.storage
        .from(asset.storage_bucket)
        .createSignedUrl(asset.storage_path, 5 * 60);
      if (!error && data?.signedUrl) urls.set(asset.id, data.signedUrl);
    }),
  );
  return urls;
}

export async function fetchTemplateDetail(
  idOrSlug: string,
): Promise<RealTemplateDetail> {
  let query = supabase
    .from('templates')
    .select('id,slug,name,display_name,description,status,creator_id,use_count,current_version_id,draft_version_id,submitted_version_id,cover_url,thumb_url,cover_type,image_url,preview_url');
  query = UUID_PATTERN.test(idOrSlug)
    ? query.eq('id', idOrSlug)
    : query.eq('slug', idOrSlug);
  const { data: template, error: templateError } = await query.single();
  if (templateError || !template) {
    throw new Error('This template could not be found or you do not have permission to view it.');
  }
  const { data: authData } = await supabase.auth.getUser();
  const isOwner = authData.user?.id === template.creator_id;
  const selectedVersionId = template.current_version_id
    || (isOwner ? template.submitted_version_id || template.draft_version_id : null);
  if (!selectedVersionId) {
    throw new Error('This template has no workflow version.');
  }

  const [{ data: version, error: versionError }, { data: assetData, error: assetError }] =
    await Promise.all([
      supabase
        .from('template_versions')
        .select('id,workflow,quick_use_definition')
        .eq('id', selectedVersionId)
        .eq('template_id', template.id)
        .single(),
      supabase
        .from('template_assets')
        .select('id,asset_key,asset_type,generation_id,storage_bucket,storage_path,public_url,is_reusable,duration_seconds')
        .eq('template_id', template.id)
        .eq('version_id', selectedVersionId)
        .order('sort_order', { ascending: true }),
    ]);
  if (versionError || !version) {
    throw new Error('The workflow version could not be loaded.');
  }
  if (assetError) {
    throw new Error(`The template materials could not be loaded: ${assetError.message}`);
  }

  const workflow = version.workflow as {
    steps?: Array<{
      id: string;
      title?: string;
      capability: string;
      instruction?: string;
      parameters?: Record<string, unknown>;
      inputs?: Array<{ slot?: string; assetType?: string; source?: string; templateAssetId?: string; fromStepId?: string }>;
    }>;
  };
  if (!Array.isArray(workflow?.steps) || workflow.steps.length === 0) {
    throw new Error('This template has no workflow steps.');
  }
  const quickUseDefinition = version.quick_use_definition == null
    ? null
    : version.quick_use_definition as QuickUseDefinition;
  if (quickUseDefinition) {
    const validation = validateQuickUseDefinition(version.workflow, quickUseDefinition);
    if (!validation.valid) {
      throw new Error('This template has an invalid Quick Use definition.');
    }
  }
  const quickUseCandidates = quickUseDefinition
    ? deriveQuickUseCandidates(version.workflow, quickUseDefinition).candidates
    : [];

  const assets = (assetData || []) as AssetRow[];
  const urls = await createReadableUrls(assets);
  const quickUseExampleUrls = Object.fromEntries(
    assets
      .filter((asset) => asset.asset_key.startsWith(QUICK_USE_EXAMPLE_ASSET_KEY_PREFIX))
      .map((asset) => [asset.asset_key, urls.get(asset.id)])
      .filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  const generationIds = Array.from(new Set(
    assets
      .map((asset) => asset.generation_id)
      .filter((id): id is string => Boolean(id)),
  ));
  const generationPosters = new Map<string, string>();
  if (generationIds.length > 0) {
    const { data: generationData } = await supabase
      .from('generations')
      .select('id,thumbnail_url,image_url,video_url')
      .in('id', generationIds);
    for (const generation of generationData || []) {
      const poster = generation.thumbnail_url || (
        generation.image_url
        && generation.image_url !== generation.video_url
        && !VIDEO_URL_PATTERN.test(generation.image_url)
          ? generation.image_url
          : null
      );
      if (poster) generationPosters.set(generation.id, poster);
    }
  }
  const coverThumbnailAsset = assets.find((asset) => asset.asset_key === 'cover-thumbnail');
  const coverOriginalAsset = assets.find((asset) => asset.asset_key === 'cover-original');
  const safeTemplateImage = template.image_url && !VIDEO_URL_PATTERN.test(template.image_url)
    ? template.image_url
    : undefined;
  const safeImageCover = template.cover_type !== 'video'
    && template.cover_url
    && !VIDEO_URL_PATTERN.test(template.cover_url)
      ? template.cover_url
      : undefined;
  const coverThumbnail =
    (coverThumbnailAsset && urls.get(coverThumbnailAsset.id))
    || template.thumb_url
    || safeImageCover
    || safeTemplateImage
    || undefined;
  const coverOriginal =
    (coverOriginalAsset && urls.get(coverOriginalAsset.id)) || template.cover_url || '';

  const steps: TemplateDetailStep[] = workflow.steps.map((step, stepIndex) => {
    const materials = assets
      .filter((asset) => asset.asset_key.startsWith(`step-${stepIndex + 1}-material-`))
      .map((asset, materialIndex): TemplateDetailMaterial | null => {
        const url = urls.get(asset.id);
        if (!url) return null;
        return {
          id: asset.id,
          name: `Material ${materialIndex + 1}`,
          type: asset.asset_type,
          permission: asset.is_reusable ? 'download' : 'preview',
          url,
        };
      })
      .filter((material): material is TemplateDetailMaterial => Boolean(material));
    const resultChoiceGroup = quickUseDefinition?.timeline?.resultChoices?.find((group) => group.stepId === step.id);
    const defaultChoice = resultChoiceGroup?.options.find((option) => option.id === resultChoiceGroup.defaultOptionId);
    const stableResultPrefix = `${step.id}-result-`;
    const resultAsset = (defaultChoice ? assets.find((asset) => asset.asset_key === defaultChoice.assetKey) : undefined)
      || assets.find((asset) => asset.asset_key === `${stableResultPrefix}default`)
      || assets.find((asset) => asset.asset_key.startsWith(stableResultPrefix) && !asset.asset_key.endsWith('-thumbnail'))
      || assets.find((asset) => asset.asset_key === `step-${stepIndex + 1}-result`);
    const resultThumbnailAsset = resultAsset
      ? assets.find((asset) => asset.asset_key === `${resultAsset.asset_key}-thumbnail`)
        || assets.find((asset) => asset.asset_key === `step-${stepIndex + 1}-result-thumbnail`)
      : undefined;
    const resultUrl = resultAsset ? urls.get(resultAsset.id) : undefined;
    const resultThumbnail = resultThumbnailAsset
      ? urls.get(resultThumbnailAsset.id)
      : undefined;
    // Older saved Lip Sync/Motion Control rows may have been persisted with
    // asset_type=image. The workflow capability is the source of truth for
    // the generated result type, so those existing templates still play.
    const resultType = step.capability.startsWith('video.')
      ? 'video'
      : step.capability.startsWith('audio.')
        ? 'audio'
        : 'image';
    const results: TemplateDetailResult[] = resultAsset && resultUrl
      ? (() => {
          const dedicatedThumbnail = resultType === 'video'
            ? resultThumbnail
              || (resultAsset.generation_id
                ? generationPosters.get(resultAsset.generation_id)
                : undefined)
            : undefined;
          return [{
          id: resultAsset.id,
          type: resultType,
          url: resultUrl,
          thumbnail: resultType === 'video' ? dedicatedThumbnail || coverThumbnail : undefined,
          thumbnailIsFallback: resultType === 'video' && !dedicatedThumbnail,
        }];
        })()
      : [];
    const prompt = step.capability === 'video.seedance_reference' ? '' : typeof step.parameters?.prompt === 'string'
      ? step.parameters.prompt
      : step.instruction || '';
    return {
      id: step.id,
      name: FEATURE_NAMES[step.capability] || step.title || `Step ${stepIndex + 1}`,
      featureName: FEATURE_NAMES[step.capability] || step.capability,
      materials,
      prompt,
      settings: displaySettings(step.parameters, step.capability),
      results,
    };
  });

  const finalStepResult = [...steps]
    .reverse()
    .find((step) => step.results.length > 0)
    ?.results[0];
  const manualFinalResultAsset = assets.find((asset) => asset.asset_key === 'final-result');
  const manualFinalResultThumbnailAsset = assets.find(
    (asset) => asset.asset_key === 'final-result-thumbnail',
  );
  const manualFinalResultUrl = manualFinalResultAsset
    ? urls.get(manualFinalResultAsset.id)
    : undefined;
  const manualFinalResultThumbnail = manualFinalResultThumbnailAsset
    ? urls.get(manualFinalResultThumbnailAsset.id)
    : undefined;
  const manualFinalResult: TemplateDetailResult | undefined =
    manualFinalResultAsset && manualFinalResultUrl
      ? {
          id: manualFinalResultAsset.id,
          type: manualFinalResultAsset.asset_type === 'video' ? 'video' : 'image',
          url: manualFinalResultUrl,
          thumbnail: manualFinalResultAsset.asset_type === 'video'
            ? manualFinalResultThumbnail || coverThumbnail
            : undefined,
          thumbnailIsFallback:
            manualFinalResultAsset.asset_type === 'video'
            && !manualFinalResultThumbnail,
        }
      : undefined;
  const hasReadableStepResult = (step: { id: string }, stepIndex: number): boolean => {
    const stablePrefix = `${step.id}-result-`;
    const ordinalPrefix = `step-${stepIndex + 1}-result-`;
    const choiceAssetKeys = quickUseDefinition?.timeline?.resultChoices
      ?.filter((group) => group.stepId === step.id)
      .flatMap((group) => group.options.map((option) => option.assetKey)) || [];
    return assets.some((asset) => (
      (asset.asset_key.startsWith(stablePrefix) || asset.asset_key.startsWith(ordinalPrefix) || choiceAssetKeys.includes(asset.asset_key))
      // The storage row itself is enough to establish that a template result
      // exists.  A signed/public URL may be unavailable temporarily (or may
      // need to be signed again by the executor), and must not turn an
      // unchanged reusable step into a paid generation quote.
      && !asset.asset_key.endsWith('-thumbnail')
    ));
  };
  const fallbackType = coverOriginalAsset?.asset_type === 'video' || template.cover_type === 'video'
    ? 'video'
    : 'image';
  const creatorProfiles = await fetchPublicProfiles(
    template.creator_id ? [template.creator_id] : [],
  );
  const creatorProfile = template.creator_id
    ? creatorProfiles.get(template.creator_id)
    : undefined;

  return {
    id: template.id,
    versionId: selectedVersionId,
    slug: template.slug,
    name: template.display_name || template.name,
    status: template.status,
    creatorId: template.creator_id,
    creatorName: creatorProfile?.username,
    creatorAvatarUrl: creatorProfile?.avatarUrl || null,
    usageCount: Number(template.use_count || 0),
    description: template.description || '',
    finalResult: manualFinalResult || finalStepResult || {
      id: 'cover',
      type: fallbackType,
      url: coverOriginal,
      thumbnail: coverThumbnail,
    },
    steps,
    quickUseCreditSteps: workflow.steps.map((step, stepIndex) => ({
      id: step.id,
      capability: step.capability as WorkflowCapabilityKey,
      parameters: creditParameters(step.parameters),
      seedanceLegacyPrice: step.capability === 'video.seedance_reference'
        && template.id === '5a24ca4b-9159-4eb1-b9f4-7c1a397c2600'
        && Number(step.parameters?.duration ?? 5) === 5
        && (step.parameters?.quality ?? '480p') === '480p',
      seedanceVideoInputs: step.capability === 'video.seedance_reference'
        ? (step.inputs || []).filter((input) => input.assetType === 'video' && input.slot).map((input) => ({
            slot: input.slot!,
            durationSeconds: input.templateAssetId
              ? Number(assets.find((asset) => asset.id === input.templateAssetId)?.duration_seconds || 0)
              : 0,
            required: input.slot === 'source_video' || Boolean(quickUseDefinition?.blocks.some((block) =>
              block.candidateId === `quick-use:input:${encodeURIComponent(step.id)}:${encodeURIComponent(input.slot)}` && block.required)),
          }))
        : undefined,
      imageInputs: (step.inputs || []).filter((input) => input.assetType === 'image' && input.slot).map((input) => ({
        slot: input.slot!,
        hasDefault: input.source === 'previous_step'
          ? Boolean(input.fromStepId)
          : input.source === 'template_asset' && Boolean(input.templateAssetId),
      })),
      dependsOnStepIds: (step.inputs || [])
        .filter((input) => input.source === 'previous_step' && input.fromStepId)
        .map((input) => input.fromStepId!),
      hasTemplateResult: steps[stepIndex].results.length > 0 || hasReadableStepResult(step, stepIndex),
    })),
    quickUseDefinition: quickUseDefinition
      ? toQuickUsePresentationDefinition(quickUseDefinition, quickUseCandidates)
      : null,
    quickUseExampleUrls,
    quickUseStepReuseEnabled: quickUseDefinition
      ? quickUseDefinition.stepReuse?.enabled !== false
      : false,
  };
}
