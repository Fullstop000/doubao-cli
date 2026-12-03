import { PNG } from 'pngjs';

const QUIET_ZONE = 4;
const HALF_BLOCKS = [' ', '▄', '▀', '█'];

function modulesFromPng(png) {
  const { width, height, data } = PNG.sync.read(png);
  function isDark(x, y) {
    const pixel = (y * width + x) * 4;
    return data[pixel + 3] >= 128 && data[pixel] + data[pixel + 1] + data[pixel + 2] < 384;
  }

  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isDark(x, y)) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }

  const inkWidth = right - left + 1;
  const inkHeight = bottom - top + 1;

  // A finder run rounded to whole pixels can point to the wrong QR version.
  // Match the fixed finder and timing patterns before sampling the payload.
  for (let size = 21; size <= Math.min(177, inkWidth, inkHeight); size += 4) {
    const sample = (x, y) => isDark(
      left + Math.floor((x + 0.5) * inkWidth / size),
      top + Math.floor((y + 0.5) * inkHeight / size),
    );
    if (!hasTimingPatterns(size, sample)) continue;
    if (!hasFinder(0, 0, sample) || !hasFinder(size - 7, 0, sample) || !hasFinder(0, size - 7, sample)) continue;
    return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => sample(x, y)));
  }
  throw new Error('Doubao returned an invalid QR image');
}

function hasTimingPatterns(size, sample) {
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    if (sample(i, 6) !== dark || sample(6, i) !== dark) return false;
  }
  return true;
}

function hasFinder(left, top, sample) {
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      const rings = Math.max(Math.abs(x - 3), Math.abs(y - 3));
      if (sample(left + x, top + y) !== (rings !== 2)) return false;
    }
  }
  return true;
}

export function renderNativeQr(png) {
  const modules = modulesFromPng(png);
  const size = modules.length + QUIET_ZONE * 2;
  const dark = (x, y) => !!modules[y - QUIET_ZONE]?.[x - QUIET_ZONE];
  const rows = [];
  for (let y = 0; y < size; y += 2) {
    let row = '\x1b[30;47m';
    for (let x = 0; x < size; x++) {
      row += HALF_BLOCKS[Number(dark(x, y)) * 2 + Number(dark(x, y + 1))];
    }
    rows.push(row + '\x1b[0m');
  }
  return rows.join('\n');
}
