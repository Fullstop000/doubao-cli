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

  // The first black run of a QR image is the seven-module top-left finder.
  // Sample the full grid at its module centers to allow fractional PNG scaling.
  let finderEnd = left;
  while (finderEnd < width && isDark(finderEnd, top)) finderEnd++;
  const inkWidth = right - left + 1;
  const inkHeight = bottom - top + 1;
  const estimatedSize = inkWidth * 7 / (finderEnd - left);
  const size = 21 + 4 * Math.round((estimatedSize - 21) / 4);
  if (!Number.isFinite(size) || size < 21 || size > 177) {
    throw new Error('Doubao returned an invalid QR image');
  }
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => isDark(
    left + Math.floor((x + 0.5) * inkWidth / size),
    top + Math.floor((y + 0.5) * inkHeight / size),
  )));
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
