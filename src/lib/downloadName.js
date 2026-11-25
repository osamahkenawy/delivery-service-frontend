/**
 * The name a downloaded file should be saved as, read from the server's Content-Disposition.
 *
 * The header carries two names (lib/download-name.js on the server): `filename=` in plain ASCII, which every browser
 * understands, and `filename*=UTF-8''…`, which carries the real one. An Arabic shipper's name only survives in the
 * second, so it is read first and the ASCII one is the fallback (owner, Nov 21 2026).
 */
export function nameFromDisposition(header, fallback) {
  const h = String(header || '');
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(h);
  if (star) {
    try {
      const v = decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
      if (v) return v;
    } catch { /* a broken header falls back to the ASCII name */ }
  }
  const plain = /filename\s*=\s*"([^"]+)"/.exec(h) || /filename\s*=\s*([^;]+)/.exec(h);
  const name = plain?.[1]?.trim();
  return name || fallback;
}

/** The same, straight from a fetch Response */
export const nameOf = (res, fallback) => nameFromDisposition(res?.headers?.get?.('content-disposition'), fallback);
