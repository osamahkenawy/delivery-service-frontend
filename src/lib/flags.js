/**
 * Country flags as emoji, from the two letter ISO code (AE → 🇦🇪), and whether this device draws them.
 * Windows has no flag emoji and shows the two letters instead, so pages can show a code badge there.
 */
export const flagEmoji = (iso) => {
  const code = String(iso || '').toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65)) : '';
};

let drawsFlags;
/** True when the browser draws flag emoji in colour (a flag drawn in black text that comes out coloured) */
export function canDrawFlags() {
  if (drawsFlags !== undefined) return drawsFlags;
  drawsFlags = true; // when it can't be measured, trust the device
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return drawsFlags;
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'top';
    ctx.font = '24px sans-serif';
    ctx.fillText(flagEmoji('FR'), 0, 0);
    const px = ctx.getImageData(0, 0, 32, 32).data;
    drawsFlags = false;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 0 && (Math.abs(px[i] - px[i + 1]) > 24 || Math.abs(px[i + 1] - px[i + 2]) > 24)) { drawsFlags = true; break; }
    }
  } catch { /* canvas blocked: keep the emoji */ }
  return drawsFlags;
}
