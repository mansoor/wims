// Draws the test pictures. They are drawings, so no real photo is ever in the repository.
import sharp from 'sharp';
const box = (x, y, w, h, c, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" ${extra}/>`;
const save = (name, w, h, body) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${box(0, 0, w, h, '#d3ddd8')}${body}</svg>`))
    .jpeg({ quality: 82 })
    .toFile(new URL(`./${name}.jpg`, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const colors = ['#c0392b', '#2d6a9f', '#e0a526', '#4f8a5b', '#8e5ea2', '#d2691e', '#5a6b75', '#d8c7a0'];
await save(
  'garage',
  1400,
  960,
  box(0, 820, 1400, 140, '#b3c0ba') +
    [0, 1, 2, 3, 4].map((n) => box(130, 180 + n * 160, 420, 14, '#46524d')).join('') +
    colors
      .slice(0, 6)
      .map((c, n) => box(150 + (n % 3) * 130, 230 + Math.floor(n / 3) * 160, 110, 104, c))
      .join('') +
    box(640, 260, 150, 520, '#f4f6f5') +
    box(860, 330, 240, 460, '#ffffff', 'stroke="#333" stroke-width="4"'),
);
await save('drill', 1000, 1000, box(260, 300, 420, 170, '#e0a526') + box(420, 460, 130, 260, '#333') + box(680, 350, 170, 40, '#777'));
await save(
  'cabinet',
  1600,
  1200,
  [0, 1, 2].map((n) => box(60, 360 + n * 380, 1480, 20, '#6b5b4a')).join('') +
    colors.map((c, n) => box(100 + (n % 4) * 370, 120 + Math.floor(n / 4) * 380, 250, 240, c)).join(''),
);
