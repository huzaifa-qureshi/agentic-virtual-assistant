// Renders the 8x8 pixel assistant mark into PNG icons (no dependencies).
import fs from 'node:fs';
import zlib from 'node:zlib';

const FACE = ['.######.', '#......#', '#.##.##.', '#.##.##.', '#......#', '#..##..#', '#......#', '.######.'];
const BG = [0x2a, 0x2d, 0x5c];
const FG = [0xe0, 0xe0, 0xff];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, maskable) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = Math.round(size * (maskable ? 0.28 : 0.2));
  const cell = Math.floor((size - pad * 2) / 8);
  const off = Math.floor((size - cell * 8) / 2);
  const r = size * 0.22;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      // rounded square background (full bleed when maskable)
      let inside = true;
      if (!maskable) {
        const cx = Math.min(Math.max(x, r), size - r), cy = Math.min(Math.max(y, r), size - r);
        inside = (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
      }
      const gx = Math.floor((x - off) / cell), gy = Math.floor((y - off) / cell);
      const on = gx >= 0 && gy >= 0 && gx < 8 && gy < 8 && FACE[gy][gx] === '#';
      const c = on ? FG : BG;
      raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = inside ? 255 : 0;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
fs.mkdirSync('web/public/icons', { recursive: true });
fs.writeFileSync('web/public/icons/icon-192.png', png(192));
fs.writeFileSync('web/public/icons/icon-512.png', png(512));
fs.writeFileSync('web/public/icons/maskable-512.png', png(512, true));
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/icon.png', png(512));
console.log('icons written');
