/** Read the movie header from an MP4/MOV file without trusting browser metadata. */
export function readMp4DurationSeconds(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const box = (offset: number): { size: number; type: string; header: number } | null => {
    if (offset + 8 > bytes.length) return null;
    let size = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    let header = 8;
    if (size === 1) {
      if (offset + 16 > bytes.length) return null;
      const large = view.getBigUint64(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      size = Number(large);
      header = 16;
    } else if (size === 0) size = bytes.length - offset;
    return size >= header && offset + size <= bytes.length ? { size, type, header } : null;
  };
  let offset = 0;
  while (offset < bytes.length) {
    const top = box(offset);
    if (!top) break;
    if (top.type === 'moov') {
      let childOffset = offset + top.header;
      while (childOffset < offset + top.size) {
        const child = box(childOffset);
        if (!child || childOffset + child.size > offset + top.size) break;
        if (child.type === 'mvhd') {
          const start = childOffset + child.header;
          const version = view.getUint8(start);
          const timeOffset = start + (version === 1 ? 20 : 12);
          if (timeOffset + (version === 1 ? 12 : 8) > childOffset + child.size) break;
          const timescale = view.getUint32(timeOffset);
          const duration = version === 1 ? Number(view.getBigUint64(timeOffset + 4)) : view.getUint32(timeOffset + 4);
          const seconds = duration / timescale;
          if (Number.isFinite(seconds) && seconds > 0) return seconds;
          break;
        }
        childOffset += child.size;
      }
    }
    offset += top.size;
  }
  throw new Error('Could not read MP4/MOV duration.');
}
