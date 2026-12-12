const REPO_PATH = 'tharanicsekaran-hash/InibyMaya/main/';
const RAW_BASE = `https://raw.githubusercontent.com/${REPO_PATH}`;

// Turns any saved form of a media address into a working raw GitHub link.
export const formatGithubUrl = (url) => {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();

  if (trimmed.includes('raw.githubusercontent.com')) return trimmed;

  // GitHub web page link (github.com/user/repo/blob/main/...)
  if (trimmed.includes('github.com') && trimmed.includes('/blob/')) {
    return trimmed.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
  }

  // Raw link pasted without its https://raw.githubusercontent.com/ prefix
  if (trimmed.startsWith(REPO_PATH)) return `https://raw.githubusercontent.com/${trimmed}`;

  if (trimmed.startsWith('public/media/')) return `${RAW_BASE}${trimmed}`;
  if (trimmed.startsWith('media/')) return `${RAW_BASE}public/${trimmed}`;

  return trimmed;
};

// Small WebP copy made at build time by scripts/optimize-media.mjs.
// Returns null when the image isn't one of our uploads.
export const optimizedMediaUrl = (url) => {
  const full = formatGithubUrl(url);
  if (typeof full !== 'string' || !full.startsWith(`${RAW_BASE}public/media/`)) return null;
  const path = full.slice(`${RAW_BASE}public/media/`.length);
  if (!/\.(png|jpe?g|jfif|webp)$/i.test(path)) return null;
  return `/media-opt/${path}.webp`;
};
