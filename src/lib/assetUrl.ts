const UNTOUCHED_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function normalizeBase(rawBase: string | undefined): string {
  const value = (rawBase ?? '').trim();
  if (!value || value === '.' || value === './') {
    return './';
  }
  return value.endsWith('/') ? value : `${value}/`;
}

/**
 * Resolves built-in public asset URLs (e.g. `/images/...`, `/audio/...`) against
 * the active Vite base path so a single build works on both `/` and subpaths like
 * `/toeic-700-studio/`. Leaves API routes and external/data/blob URLs untouched.
 */
export function resolveAssetUrl(
  url: string | undefined,
  baseUrl?: string,
): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  if (UNTOUCHED_URL_RE.test(trimmed) || trimmed.startsWith('/api/')) {
    return trimmed;
  }

  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.BASE_URL
      : './';
  const base = normalizeBase(baseUrl ?? envBase);

  const relativePath = trimmed.startsWith('/')
    ? trimmed.slice(1)
    : trimmed.startsWith('./')
      ? trimmed.slice(2)
      : trimmed;

  return `${base}${relativePath}`;
}
