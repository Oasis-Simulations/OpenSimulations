/**
 * Where the texture files are served from. A page that embeds the viewer from another path or a
 * CDN calls `setAssetBase` once before the first render.
 */
let base = '/';
export function setAssetBase(url: string): void {
  base = url.endsWith('/') ? url : `${url}/`;
}
export function assetUrl(path: string): string {
  return base + path.replace(/^\//, '');
}
