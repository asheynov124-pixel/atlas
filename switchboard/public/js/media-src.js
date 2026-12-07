// A file this app saved and serves itself. Model output may show these.
// Anything else (another site, a data URL, a path outside /media) is dropped.
export function isWorkspaceMediaSrc(src) {
  return typeof src === 'string' && /^\/media\/[a-z0-9_]{6,40}\.(?:png|jpe?g|webp|gif|mp4|webm)$/.test(src);
}
