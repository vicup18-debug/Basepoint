/**
 * Images are stored as paths ("/catalog/green-apples.png") or full URLs. Paths are
 * resolved against ASSET_BASE_URL so the same data works locally and once images
 * move to the S3-compatible bucket.
 */
export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  const base = (process.env.ASSET_BASE_URL ?? "").replace(/\/$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}
