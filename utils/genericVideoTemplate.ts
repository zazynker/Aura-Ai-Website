export const GENERIC_VIDEO_TEMPLATE_ID = '3af71db4-5e28-4ec3-91bc-8e6072cf7654';
export const GENERIC_VIDEO_TEMPLATE_SLUG = 'edit-your-video';
export const GENERIC_VIDEO_STEP_ID = 'edit-video';
export const GENERIC_VIDEO_SOURCE_CANDIDATE = `quick-use:input:${GENERIC_VIDEO_STEP_ID}:source_video`;
export const GENERIC_VIDEO_DURATION_CANDIDATE = `quick-use:setting:${GENERIC_VIDEO_STEP_ID}:duration`;
export const GENERIC_VIDEO_PROMPT_CANDIDATE = `quick-use:prompt:${GENERIC_VIDEO_STEP_ID}:prompt:instructions`;
export const GENERIC_VIDEO_IMAGE_CANDIDATES = [
  `quick-use:input:${GENERIC_VIDEO_STEP_ID}:reference_image`,
  `quick-use:input:${GENERIC_VIDEO_STEP_ID}:reference_image_2`,
  `quick-use:input:${GENERIC_VIDEO_STEP_ID}:reference_image_3`,
] as const;

export const genericVideoCashPriceCents = (seconds: number): number =>
  199 + Math.max(0, Math.ceil(seconds) - 5) * 20;
