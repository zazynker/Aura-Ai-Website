import { readMp4DurationSeconds } from '../supabase/functions/_shared/mp4Duration';

/** Use the same MP4/MOV header as the server so displayed and charged prices match. */
export async function readVideoDuration(file: File): Promise<number> {
  return readMp4DurationSeconds(new Uint8Array(await file.arrayBuffer()));
}
