/** Getting a picture or a painting file off this page. */
export const fileName = (name: string, ext: string) => `${name.trim().replace(/[^\p{L}\p{N} _-]+/gu, '').slice(0, 60) || 'Painting'}.${ext}`;
export function download(blob: Blob, name: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
export const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Blob>((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), type, q); });
export function canShare(): boolean {
  try { return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.png', { type: 'image/png' })] }); } catch { return false; }
}
/** Returns false if the person closed the share sheet. */
export async function share(blob: Blob, name: string): Promise<boolean> {
  try { await navigator.share({ files: [new File([blob], name, { type: blob.type })], title: name.replace(/\.\w+$/, '') }); return true; } catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
}
