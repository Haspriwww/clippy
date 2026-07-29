const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const crc32Table = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++)
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  crc32Table[i] = c;
}

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++)
    crc = crc32Table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(body));
  return Buffer.concat([len, t, data, c]);
}

function setPixel(pixels, x, y, stride) {
  const idx = y * stride + 1 + x * 4;
  pixels[idx] = 255;
  pixels[idx + 1] = 255;
  pixels[idx + 2] = 255;
  pixels[idx + 3] = 255;
}

function fillRect(pixels, x, y, w, h, r, size, stride) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      let inside = true;
      if (r > 0) {
        if (px < x + r && py < y + r)
          inside = (px - x - r + 0.5) ** 2 + (py - y - r + 0.5) ** 2 <= r * r;
        else if (px >= x + w - r && py < y + r)
          inside = (px - (x + w - 1 - r) - 0.5) ** 2 + (py - y - r + 0.5) ** 2 <= r * r;
        else if (px < x + r && py >= y + h - r)
          inside = (px - x - r + 0.5) ** 2 + (py - (y + h - 1 - r) - 0.5) ** 2 <= r * r;
        else if (px >= x + w - r && py >= y + h - r)
          inside = (px - (x + w - 1 - r) - 0.5) ** 2 + (py - (y + h - 1 - r) - 0.5) ** 2 <= r * r;
      }
      if (inside && px >= 0 && px < size && py >= 0 && py < size)
        setPixel(pixels, px, py, stride);
    }
  }
}

function drawLine(pixels, x1, y1, x2, y2, size, stride) {
  const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
  let err = dx - dy, x = x1, y = y1;
  while (true) {
    if (x >= 0 && x < size && y >= 0 && y < size) setPixel(pixels, x, y, stride);
    if (x === x2 && y === y2) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

function makePNG(size) {
  const stride = size * 4 + 1;
  const pixels = Buffer.alloc(stride * size);
  const cx = size / 2, cy = size / 2;
  const bodyW = Math.round(size * 0.55);
  const bodyH = Math.round(size * 0.58);
  const bodyX = Math.round((size - bodyW) / 2);
  const bodyY = Math.round(size * 0.3);
  const r = Math.round(size * 0.02);

  const clipW = Math.round(bodyW * 0.35);
  const clipH = Math.round(size * 0.13);
  const clipX = Math.round((size - clipW) / 2);
  const clipY = Math.round(bodyY - clipH * 0.35);

  fillRect(pixels, bodyX, bodyY, bodyW, bodyH, r, size, stride);
  fillRect(pixels, Math.round(bodyX + bodyW * 0.22), Math.round(bodyY + bodyH * 0.25),
    Math.round(bodyW * 0.56), Math.round(bodyH * 0.1), 0, size, stride);
  drawLine(pixels, Math.round(bodyX + bodyW * 0.22), Math.round(bodyY + bodyH * 0.52),
    Math.round(bodyX + bodyW * 0.65), Math.round(bodyY + bodyH * 0.52), size, stride);
  drawLine(pixels, Math.round(bodyX + bodyW * 0.22), Math.round(bodyY + bodyH * 0.67),
    Math.round(bodyX + bodyW * 0.78), Math.round(bodyY + bodyH * 0.67), size, stride);
  fillRect(pixels, clipX, clipY, clipW, clipH, Math.round(size * 0.01), size, stride);

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = path.join(__dirname, '..', 'build', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const png = makePNG(512);
fs.writeFileSync(path.join(outDir, 'icon.png'), png);
console.log('Created build/icons/icon.png (512x512)');
