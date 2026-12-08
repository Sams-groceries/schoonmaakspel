import sharp from 'sharp';
const icon = (scale = 1) => {
  const s = 1024, c = s / 2;
  const g = (v) => c + (v - c) * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <rect width="${s}" height="${s}" fill="#F4EFE7"/>
  <path d="M${g(250)} ${g(470)} L${g(430)} ${g(650)} L${g(780)} ${g(300)}" fill="none" stroke="#1F1C19" stroke-width="${110 * scale}" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="${g(250)}" y="${g(770)}" width="${262 * scale}" height="${56 * scale}" rx="${28 * scale}" fill="#2F5DA8"/>
  <rect x="${g(526)}" y="${g(770)}" width="${254 * scale}" height="${56 * scale}" rx="${28 * scale}" fill="#B4501C"/>
</svg>`;
};
const badge = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><path d="M22 50 L40 68 L76 30" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
await sharp(Buffer.from(icon())).resize(512).png().toFile('public/icons/icon-512.png');
await sharp(Buffer.from(icon())).resize(192).png().toFile('public/icons/icon-192.png');
await sharp(Buffer.from(icon())).resize(180).png().toFile('public/icons/apple-touch-icon.png');
await sharp(Buffer.from(icon(0.78))).resize(512).png().toFile('public/icons/icon-maskable-512.png');
await sharp(Buffer.from(badge)).png().toFile('public/icons/badge-96.png');
console.log('icons ok');
