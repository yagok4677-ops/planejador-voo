// Gera os ícones do PWA (PNG cru via zlib, sem dependências). Uso: node scripts/gen-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const BG = [0x11, 0x11, 0x11];
const FG = [0xf5, 0xa6, 0x23];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** Quadricóptero estilizado: 4 rotores nos cantos, braços em X e corpo central.
 *  `scale` = fração do lado ocupada pelo desenho (maskable usa menos: zona segura). */
function render(size, scale) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const c = size / 2;
  const half = (size * scale) / 2;
  const arm = half * 0.62; // distância do centro ao centro de cada rotor
  const rotorR = half * 0.3;
  const hubR = half * 0.2;
  const thick = Math.max(2, size * 0.035 * (scale / 0.7));
  const rotors = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => [c + x * arm, c + y * arm]);
  const inShape = (px, py) => {
    if (Math.hypot(px - c, py - c) <= hubR) return true;
    for (const [rx, ry] of rotors) {
      const d = Math.hypot(px - rx, py - ry);
      if (d <= rotorR && d >= rotorR * 0.72) return true; // aro do rotor
      if (d <= rotorR * 0.22) return true; // eixo
      // braço: distância do ponto ao segmento centro→rotor
      const vx = rx - c, vy = ry - c;
      const t = Math.max(0, Math.min(1, ((px - c) * vx + (py - c) * vy) / (vx * vx + vy * vy)));
      if (Math.hypot(px - (c + t * vx), py - (c + t * vy)) <= thick / 2) return true;
    }
    return false;
  };
  const SS = 3; // supersampling p/ bordas suaves
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) if (inShape(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)) hit++;
      const a = hit / (SS * SS);
      for (let i = 0; i < 3; i++) raw[o++] = Math.round(BG[i] + (FG[i] - BG[i]) * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
const files = {
  'icon-192.png': render(192, 0.8),
  'icon-512.png': render(512, 0.8),
  'icon-maskable-512.png': render(512, 0.58), // dentro dos 80% centrais (zona segura)
  'apple-touch-icon.png': render(180, 0.8),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(new URL(name, out), buf);
  console.log(name, buf.length, 'bytes');
}
