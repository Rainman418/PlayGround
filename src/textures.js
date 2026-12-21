// Procedural PBR texture library — every surface in Aethermoor is authored at
// runtime as a paired albedo / height-derived normal (plus roughness) set.
import * as THREE from 'three';
import { HOUSE_DEFS } from './data.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Seamlessly tiling multi-octave value noise, sampled over the unit square. */
function makeNoise(seed) {
  const grids = new Map();
  const rand = mulberry32(seed);
  for (const n of [4, 8, 16, 32, 64, 128]) {
    const g = new Float32Array(n * n);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    grids.set(n, g);
  }
  function sample(g, n, x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % n) + n) % n, x1 = (x0 + 1) % n;
    const y0 = ((yi % n) + n) % n, y1 = (y0 + 1) % n;
    const a = g[y0 * n + x0], b = g[y0 * n + x1], c = g[y1 * n + x0], d = g[y1 * n + x1];
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  }
  return function noise(u, v, octaves = [4, 8, 16, 32]) {
    let amp = 1, sum = 0, tot = 0;
    for (const n of octaves) {
      sum += sample(grids.get(n), n, u * n, v * n) * amp;
      tot += amp; amp *= 0.5;
    }
    return sum / tot;
  };
}

/** Build a tangent-space normal map from a grayscale height canvas. */
function normalFromHeight(heightCanvas, strength = 2.4) {
  const size = heightCanvas.width;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const img = octx.createImageData(size, size);
  const H = (x, y) => {
    x = (x + size) % size; y = (y + size) % size;
    return src[(y * size + x) * 4] / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel filter for a clean, stable tangent-space normal.
      const tl = H(x - 1, y - 1), t = H(x, y - 1), tr = H(x + 1, y - 1);
      const l = H(x - 1, y), r = H(x + 1, y);
      const bl = H(x - 1, y + 1), b = H(x, y + 1), br = H(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength, ny = dy * strength, nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function heightFromColorCanvas(colorCanvas) {
  const size = colorCanvas.width;
  const src = colorCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const img = octx.createImageData(size, size);
  for (let i = 0; i < src.length; i += 4) {
    const l = (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = l;
    img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function toTexture(canvas, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function tiled(tex, rx, ry) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

/* ------------------------------------------------------------------ */
/*  Individual PBR sets                                                */
/* ------------------------------------------------------------------ */

function grassTextures() {
  const size = 512;
  const c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  const cimg = cctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  const n1 = makeNoise(11), n2 = makeNoise(29), n3 = makeNoise(47);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const a = n1(u, v, [4, 8, 16]);
    const b = n2(u, v, [8, 16, 32, 64]);
    const f = n3(u, v, [32, 64, 128]);
    const t = smooth(0.3, 0.72, a), m = smooth(0.58, 0.82, b);
    let r = lerp(38, 84, t) + (f - 0.5) * 26;
    let g = lerp(74, 119, t) + (f - 0.5) * 34;
    let bl = lerp(58, 68, t) + (f - 0.5) * 20;
    // cool moss / teal patches
    r -= m * 16; g += m * 6; bl += m * 20;
    // tiny bright specks (clover / dew)
    const speck = f > 0.805 ? (f - 0.805) * 260 : 0;
    r += speck * 0.55; g += speck * 0.8; bl += speck * 0.45;
    const i = (y * size + x) * 4;
    cimg.data[i] = clamp(r, 0, 255); cimg.data[i + 1] = clamp(g, 0, 255); cimg.data[i + 2] = clamp(bl, 0, 255); cimg.data[i + 3] = 255;
    const hv = clamp((t * 0.55 + f * 0.45) * 255, 0, 255);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  cctx.putImageData(cimg, 0, 0); hctx.putImageData(himg, 0, 0);
  // fine blade strokes for close-up richness
  const rand = mulberry32(5);
  cctx.globalAlpha = 0.22;
  for (let k = 0; k < 1500; k++) {
    const x = rand() * size, y = rand() * size, len = 3 + rand() * 9;
    cctx.strokeStyle = rand() > 0.5 ? '#a7c987' : '#1b3a35';
    cctx.lineWidth = 0.8 + rand();
    cctx.beginPath(); cctx.moveTo(x, y); cctx.lineTo(x + (rand() - 0.5) * 5, y - len); cctx.stroke();
  }
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 2.0), { srgb: false }),
    roughnessMap: toTexture(h, { srgb: false }),
  };
}

function brickTextures(opts) {
  const { seed = 3, rows = 7, baseHue = 262, baseSat = 9, baseLight = 47, gap = 6, brickMin = 62, brickMax = 116, palette = null, moss = 0.35 } = opts;
  const size = 512, rand = mulberry32(seed);
  const c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  cctx.fillStyle = '#1f1b29'; cctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#242424'; hctx.fillRect(0, 0, size, size);
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    let x = r % 2 ? -brickMax / 2 : 0;
    while (x < size) {
      const w = brickMin + rand() * (brickMax - brickMin);
      const col = palette ? palette[Math.floor(rand() * palette.length)] : null;
      const l = baseLight + (rand() - 0.5) * 16;
      const hh = baseHue + (rand() - 0.5) * 22;
      const fill = col || `hsl(${hh} ${baseSat + rand() * 6}% ${l}%)`;
      for (const ox of [0, x + w > size ? -size : 0]) {
        if (x + w > size && ox === 0 && x >= size) continue;
        const bx = x + ox + gap / 2, by = y + gap / 2, bw = w - gap, bh = rh - gap;
        if (bx + bw + ox < 0) continue;
        roundRect(cctx, bx, by, bw, bh, 7);
        cctx.fillStyle = fill; cctx.fill();
        // upper light lip
        cctx.strokeStyle = 'rgba(255,255,255,0.10)'; cctx.lineWidth = 1.5; cctx.stroke();
        // pitted speck texture
        for (let k = 0; k < 7; k++) {
          cctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.08)';
          cctx.beginPath(); cctx.arc(bx + rand() * bw, by + rand() * bh, 1 + rand() * 3, 0, 7); cctx.fill();
        }
        roundRect(hctx, bx, by, bw, bh, 7);
        const hl = 175 + rand() * 55;
        hctx.fillStyle = `rgb(${hl},${hl},${hl})`; hctx.fill();
        hctx.strokeStyle = 'rgba(0,0,0,0.35)'; hctx.lineWidth = 3; hctx.stroke();
      }
      x += w;
    }
  }
  // moss / lichen creeping from mortar
  for (let k = 0; k < 26 * moss; k++) {
    const x = rand() * size, y = rand() * size, rr = 12 + rand() * 34;
    const g = cctx.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, 'rgba(74,112,72,0.42)'); g.addColorStop(0.6, 'rgba(54,92,80,0.18)'); g.addColorStop(1, 'rgba(40,70,60,0)');
    cctx.fillStyle = g; cctx.beginPath(); cctx.arc(x, y, rr, 0, 7); cctx.fill();
  }
  // grain wash
  const img = cctx.getImageData(0, 0, size, size), n = makeNoise(seed + 100);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, d = (n(x / size, y / size, [16, 32, 64, 128]) - 0.5) * 26;
    img.data[i] = clamp(img.data[i] + d, 0, 255); img.data[i + 1] = clamp(img.data[i + 1] + d, 0, 255); img.data[i + 2] = clamp(img.data[i + 2] + d, 0, 255);
  }
  cctx.putImageData(img, 0, 0);
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 3.0), { srgb: false }),
    roughnessMap: toTexture(h, { srgb: false }),
  };
}

function plazaTextures() {
  const size = 1024, cx = size / 2, cy = size / 2, R = size / 2;
  const c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  const rand = mulberry32(77);
  const bands = [0.0, 0.085, 0.20, 0.335, 0.485, 0.635, 0.775, 0.90, 0.985];
  cctx.fillStyle = '#171420'; cctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#202020'; hctx.fillRect(0, 0, size, size);

  // central boss
  cctx.beginPath(); cctx.arc(cx, cy, 0.085 * R, 0, 7);
  cctx.fillStyle = '#5b4a63'; cctx.fill();
  hctx.beginPath(); hctx.arc(cx, cy, 0.085 * R, 0, 7); hctx.fillStyle = '#c8c8c8'; hctx.fill();

  for (let b = 1; b < bands.length; b++) {
    const r0 = bands[b - 1] * R + 3, r1 = bands[b] * R - 3;
    const rMid = (r0 + r1) / 2, lw = r1 - r0;
    const count = Math.max(6, Math.round((2 * Math.PI * rMid) / (46 + b * 4)));
    for (let k = 0; k < count; k++) {
      const a0 = (k / count) * Math.PI * 2, a1 = ((k + 1) / count) * Math.PI * 2;
      const gapA = 2.6 / rMid;
      const warm = rand() < 0.22;
      const hue = warm ? 28 + rand() * 14 : 255 + rand() * 25;
      const sat = warm ? 15 + rand() * 8 : 9 + rand() * 9;
      const light = 38 + rand() * 16 + (b % 2 ? 2 : 0);
      cctx.beginPath(); cctx.arc(cx, cy, rMid, a0 + gapA, a1 - gapA);
      cctx.lineWidth = lw; cctx.strokeStyle = `hsl(${hue} ${sat}% ${light}%)`; cctx.lineCap = 'butt'; cctx.stroke();
      // highlight edge
      cctx.beginPath(); cctx.arc(cx, cy, r0 + lw * 0.22, a0 + gapA, a1 - gapA);
      cctx.lineWidth = 1.6; cctx.strokeStyle = 'rgba(255,255,255,0.10)'; cctx.stroke();
      hctx.beginPath(); hctx.arc(cx, cy, rMid, a0 + gapA, a1 - gapA);
      hctx.lineWidth = lw; hctx.strokeStyle = `rgb(${170 + rand() * 60},${170 + rand() * 60},${170 + rand() * 60})`; hctx.lineCap = 'butt'; hctx.stroke();
    }
  }
  // decorative metal inlay rings
  for (const [rr, lw, col] of [[0.207, 5, 'rgba(210,173,108,0.75)'], [0.342, 3, 'rgba(120,225,215,0.5)'], [0.49, 5, 'rgba(210,173,108,0.55)'], [0.905, 4, 'rgba(210,173,108,0.55)'], [0.955, 2, 'rgba(120,225,215,0.4)']]) {
    cctx.beginPath(); cctx.arc(cx, cy, rr * R, 0, 7); cctx.strokeStyle = col; cctx.lineWidth = lw; cctx.stroke();
  }
  // eight-point compass star around the boss
  cctx.save(); cctx.translate(cx, cy);
  cctx.strokeStyle = 'rgba(208,178,120,0.6)'; cctx.lineWidth = 3;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    cctx.beginPath(); cctx.moveTo(Math.cos(a) * 0.10 * R, Math.sin(a) * 0.10 * R);
    cctx.lineTo(Math.cos(a + 0.22) * 0.20 * R, Math.sin(a + 0.22) * 0.20 * R);
    cctx.lineTo(Math.cos(a) * 0.26 * R, Math.sin(a) * 0.26 * R); cctx.stroke();
  }
  cctx.restore();
  // weather the whole surface with noise
  const img = cctx.getImageData(0, 0, size, size), n = makeNoise(303);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const d = (n(x / size, y / size, [8, 16, 32, 64]) - 0.5) * 24;
    const edge = Math.hypot(x - cx, y - cy) / R;
    const fade = edge > 0.93 ? 1 - (edge - 0.93) * 4 : 1;
    img.data[i] = clamp((img.data[i] + d) * fade, 0, 255);
    img.data[i + 1] = clamp((img.data[i + 1] + d) * fade, 0, 255);
    img.data[i + 2] = clamp((img.data[i + 2] + d) * fade, 0, 255);
  }
  cctx.putImageData(img, 0, 0);
  return {
    map: toTexture(c, { repeat: false }),
    normalMap: toTexture(normalFromHeight(h, 2.2), { srgb: false, repeat: false }),
    roughnessMap: toTexture(h, { srgb: false, repeat: false }),
  };
}

function plasterTextures() {
  const size = 512, c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  const cimg = cctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  const n1 = makeNoise(9), n2 = makeNoise(21);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const a = n1(u, v, [4, 8, 16, 32]), b = n2(u, v, [16, 32, 64, 128]);
    const stain = smooth(0.6, 0.85, a);
    const r = 206 + (a - 0.5) * 38 + (b - 0.5) * 20 - stain * 30;
    const g = 190 + (a - 0.5) * 36 + (b - 0.5) * 20 - stain * 35;
    const bl = 165 + (a - 0.5) * 32 + (b - 0.5) * 18 - stain * 38;
    const i = (y * size + x) * 4;
    cimg.data[i] = clamp(r, 0, 255); cimg.data[i + 1] = clamp(g, 0, 255); cimg.data[i + 2] = clamp(bl, 0, 255); cimg.data[i + 3] = 255;
    const hv = clamp((b * 0.6 + 0.2) * 255, 0, 255);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  cctx.putImageData(cimg, 0, 0); hctx.putImageData(himg, 0, 0);
  // hairline cracks and patches of exposed stone
  const rand = mulberry32(41);
  cctx.strokeStyle = 'rgba(70,55,60,0.35)'; cctx.lineWidth = 1.2;
  for (let k = 0; k < 9; k++) {
    let x = rand() * size, y = rand() * size;
    cctx.beginPath(); cctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += (rand() - 0.5) * 34; y += 10 + rand() * 22; cctx.lineTo(x, y); }
    cctx.stroke();
  }
  for (let k = 0; k < 10; k++) {
    const x = rand() * size, y = rand() * size, rr = 14 + rand() * 34;
    const gr = cctx.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, 'rgba(120,100,92,0.28)'); gr.addColorStop(1, 'rgba(120,100,92,0)');
    cctx.fillStyle = gr; cctx.beginPath(); cctx.arc(x, y, rr, 0, 7); cctx.fill();
  }
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 1.8), { srgb: false }),
  };
}

function shingleTextures(name, seed) {
  const size = 512, rand = mulberry32(seed);
  const c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  cctx.fillStyle = name === 'slate' ? '#171426' : '#301a1a'; cctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#181818'; hctx.fillRect(0, 0, size, size);
  const rowH = 46, tileW = 58;
  for (let r = -1; r < size / rowH + 1; r++) {
    const y = r * rowH + 8;
    const off = r % 2 ? tileW / 2 : 0;
    for (let x = -tileW; x < size + tileW; x += tileW) {
      const tx = x + off + rand() * 3;
      let fill;
      if (name === 'slate') fill = `hsl(${226 + rand() * 34} ${16 + rand() * 16}% ${26 + rand() * 17}%)`;
      else fill = `hsl(${10 + rand() * 18} ${42 + rand() * 18}% ${34 + rand() * 14}%)`;
      for (const ox of [0, tx < 0 ? size : 0]) {
        const X = tx + ox;
        if (X > size + 2) continue;
        roundRect(cctx, X + 2, y, tileW - 4, rowH - 2, 7);
        cctx.fillStyle = fill; cctx.fill();
        const hl = cctx.createLinearGradient(0, y, 0, y + rowH);
        hl.addColorStop(0, 'rgba(255,255,255,0.16)'); hl.addColorStop(0.35, 'rgba(255,255,255,0)'); hl.addColorStop(1, 'rgba(0,0,0,0.28)');
        cctx.fillStyle = hl; cctx.fill();
        roundRect(hctx, X + 2, y, tileW - 4, rowH - 2, 7);
        const v = 150 + rand() * 80 - (rowH - 12) * 1.2;
        hctx.fillStyle = `rgb(${clamp(v, 30, 240)},${clamp(v, 30, 240)},${clamp(v, 30, 240)})`; hctx.fill();
      }
    }
  }
  const img = cctx.getImageData(0, 0, size, size), n = makeNoise(seed + 300);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, d = (n(x / size, y / size, [16, 32, 64, 128]) - 0.5) * 22;
    img.data[i] = clamp(img.data[i] + d, 0, 255); img.data[i + 1] = clamp(img.data[i + 1] + d, 0, 255); img.data[i + 2] = clamp(img.data[i + 2] + d, 0, 255);
  }
  cctx.putImageData(img, 0, 0);
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 3.4), { srgb: false }),
    roughnessMap: toTexture(h, { srgb: false }),
  };
}

function woodTextures() {
  const size = 512, c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  const cimg = cctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  const n1 = makeNoise(61), n2 = makeNoise(73);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const warp = n1(u * 0.5, v, [4, 8, 16]);
    // plank grooves every 1/6 of the tile
    const px = (u * 6) % 1;
    const groove = smooth(0.0, 0.07, px) * smooth(1.0, 0.93, px);
    const grain = 0.5 + 0.5 * Math.sin((u * 36 + warp * 9 + n2(u, v * 0.2, [8, 16]) * 4) * Math.PI);
    const fine = n2(u, v * 0.3, [32, 64, 128]);
    const t = grain * 0.55 + fine * 0.45;
    let r = lerp(48, 112, t), g = lerp(34, 78, t), b = lerp(32, 62, t);
    r *= 0.55 + groove * 0.45; g *= 0.55 + groove * 0.45; b *= 0.55 + groove * 0.45;
    const i = (y * size + x) * 4;
    cimg.data[i] = clamp(r, 0, 255); cimg.data[i + 1] = clamp(g, 0, 255); cimg.data[i + 2] = clamp(b, 0, 255); cimg.data[i + 3] = 255;
    const hv = clamp((t * 0.5 + groove * 0.5) * 255, 0, 255);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  cctx.putImageData(cimg, 0, 0); hctx.putImageData(himg, 0, 0);
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 2.2), { srgb: false }),
  };
}

function barkTextures() {
  const size = 512, c = makeCanvas(size), h = makeCanvas(size);
  const cctx = c.getContext('2d'), hctx = h.getContext('2d');
  const cimg = cctx.createImageData(size, size), himg = hctx.createImageData(size, size);
  const n1 = makeNoise(101), n2 = makeNoise(113);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const twist = n1(u, v, [4, 8, 16]) * 2.8;
    const ridge = Math.abs(Math.sin((u * 8 + twist) * Math.PI));
    const t = Math.pow(1 - ridge, 1.8);
    const fine = n2(u, v, [16, 32, 64, 128]);
    const lichen = smooth(0.68, 0.86, n1(u * 0.5 + 0.3, v * 0.5, [8, 16, 32]));
    let r = lerp(34, 108, t) + (fine - 0.5) * 22;
    let g = lerp(28, 82, t) + (fine - 0.5) * 18;
    let bl = lerp(50, 112, t) + (fine - 0.5) * 20;
    r = lerp(r, 36, lichen * 0.55); g = lerp(g, 132, lichen * 0.55); bl = lerp(bl, 124, lichen * 0.55);
    const i = (y * size + x) * 4;
    cimg.data[i] = clamp(r, 0, 255); cimg.data[i + 1] = clamp(g, 0, 255); cimg.data[i + 2] = clamp(bl, 0, 255); cimg.data[i + 3] = 255;
    const hv = clamp((t * 0.75 + fine * 0.25) * 255, 0, 255);
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
  }
  cctx.putImageData(cimg, 0, 0); hctx.putImageData(himg, 0, 0);
  return {
    map: toTexture(c),
    normalMap: toTexture(normalFromHeight(h, 4.2), { srgb: false }),
  };
}

/* ------------------------------------------------------------------ */
/*  Decals, sprites and illustrated textures                           */
/* ------------------------------------------------------------------ */

function glowTexture() {
  const c = makeCanvas(128), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return toTexture(c, { repeat: false });
}

function mistTexture() {
  const c = makeCanvas(256), ctx = c.getContext('2d');
  const rand = mulberry32(909);
  ctx.clearRect(0, 0, 256, 256);
  for (let k = 0; k < 16; k++) {
    const x = 50 + rand() * 156, y = 90 + rand() * 80, rr = 28 + rand() * 58;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.55, 'rgba(255,255,255,0.07)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.fill();
  }
  return toTexture(c, { repeat: false });
}

function runeRingTexture() {
  const size = 1024, c = makeCanvas(size), ctx = c.getContext('2d');
  const cx = size / 2, cy = size / 2, R = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const gold = '#ffd68a', teal = '#7cf5e8', violet = '#d5a8ff';
  const rand = mulberry32(666);
  const ring = (r, lw, col, alpha = 1) => { ctx.globalAlpha = alpha; ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy, r * R, 0, 7); ctx.stroke(); };
  ctx.shadowBlur = 18;
  ring(0.965, 2.5, gold, 0.7); ctx.shadowColor = gold;
  ring(0.935, 5, gold, 0.85);
  ring(0.905, 1.5, teal, 0.7); ctx.shadowColor = teal;
  ring(0.70, 2, gold, 0.6); ctx.shadowColor = gold;
  ring(0.675, 1.2, teal, 0.6); ctx.shadowColor = teal;
  ring(0.36, 2, gold, 0.5); ctx.shadowColor = gold;
  ring(0.34, 1.2, violet, 0.55);
  // rune band
  const glyphs = 26;
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * R * 0.82, cy + Math.sin(a) * R * 0.82);
    ctx.rotate(a + Math.PI / 2);
    const col = i % 4 === 0 ? teal : i % 4 === 2 ? violet : gold;
    ctx.strokeStyle = col; ctx.shadowColor = col; ctx.lineWidth = 3.2; ctx.globalAlpha = 0.9;
    ctx.beginPath();
    const g = Math.floor(rand() * 5);
    if (g === 0) { ctx.moveTo(-11, -16); ctx.lineTo(0, -20); ctx.lineTo(11, -16); ctx.moveTo(0, -20); ctx.lineTo(0, 20); ctx.moveTo(-9, 4); ctx.lineTo(9, 4); ctx.moveTo(-7, 18); ctx.lineTo(7, 18); }
    else if (g === 1) { ctx.moveTo(0, -20); ctx.lineTo(12, 0); ctx.lineTo(0, 20); ctx.lineTo(-12, 0); ctx.closePath(); ctx.moveTo(0, -8); ctx.lineTo(0, 8); }
    else if (g === 2) { ctx.moveTo(-10, -18); ctx.lineTo(-10, 18); ctx.lineTo(10, 8); ctx.moveTo(-10, -2); ctx.lineTo(10, -18); ctx.moveTo(2, -6); ctx.lineTo(2, 18); }
    else if (g === 3) { ctx.arc(0, 0, 12, 0.4, 5.2); ctx.moveTo(0, -20); ctx.lineTo(0, 20); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); }
    else { ctx.moveTo(-12, -18); ctx.lineTo(12, -18); ctx.lineTo(-12, 18); ctx.lineTo(12, 18); ctx.moveTo(0, -18); ctx.lineTo(0, 18); }
    ctx.stroke(); ctx.restore();
  }
  // radial separators
  ctx.shadowBlur = 10; ctx.globalAlpha = 0.55; ctx.strokeStyle = gold; ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const a = ((i + 0.5) / 26) * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.91, cy + Math.sin(a) * R * 0.91); ctx.lineTo(cx + Math.cos(a) * R * 0.94, cy + Math.sin(a) * R * 0.94); ctx.stroke();
  }
  // interlocking heptagram
  const pts = [];
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 - Math.PI / 2; pts.push([cx + Math.cos(a) * R * 0.64, cy + Math.sin(a) * R * 0.64]); }
  ctx.strokeStyle = teal; ctx.shadowColor = teal; ctx.lineWidth = 2.4; ctx.globalAlpha = 0.65;
  for (let i = 0; i < 7; i++) {
    const a = pts[i], b = pts[(i + 3) % 7];
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  ctx.shadowColor = gold; ctx.strokeStyle = gold; ctx.globalAlpha = 0.8; ctx.lineWidth = 3;
  for (const p of pts) { ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, 7); ctx.stroke(); }
  // arcane inner tick marks
  ctx.shadowColor = violet; ctx.strokeStyle = violet; ctx.globalAlpha = 0.65; ctx.lineWidth = 2;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r1 = R * (i % 4 === 0 ? 0.325 : 0.338), r2 = R * 0.355;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  const t = toTexture(c, { repeat: false });
  return t;
}

function bannerTexture() {
  const w = 256, h = 512, c = makeCanvas(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#163b4f'); g.addColorStop(0.55, '#122d47'); g.addColorStop(1, '#231b4b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // weave
  const rand = mulberry32(888);
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 400; i++) { ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000'; ctx.fillRect(rand() * w, rand() * h, 20 + rand() * 40, 1); }
  ctx.globalAlpha = 1;
  // gold border
  ctx.strokeStyle = '#d6b36a'; ctx.lineWidth = 7; ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(214,179,106,0.45)'; ctx.lineWidth = 2; ctx.strokeRect(26, 26, w - 52, h - 52);
  // sigil: crescent cradling a world-tree flame
  ctx.save(); ctx.translate(w / 2, 190);
  ctx.shadowColor = '#ffd98a'; ctx.shadowBlur = 14;
  ctx.strokeStyle = '#f0cf8b'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 72, 0.5, Math.PI * 2 - 0.5); ctx.stroke();
  ctx.fillStyle = 'rgba(240,207,139,0.12)'; ctx.beginPath(); ctx.arc(0, 0, 72, 0.5, Math.PI * 2 - 0.5); ctx.closePath(); ctx.fill();
  // trunk + branches
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(0, 62); ctx.lineTo(0, -8); ctx.stroke();
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(0, 16); ctx.quadraticCurveTo(s * 26, 2, s * 38, -28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * 18, -4); ctx.quadraticCurveTo(s * 36, -6, s * 48, -8); ctx.stroke();
  }
  // leaves
  ctx.fillStyle = '#8ef2d9'; ctx.shadowColor = '#7cf5e8';
  for (const [x, y, r] of [[0, -34, 9], [-24, -40, 8], [24, -42, 8], [-40, -18, 7], [42, -20, 7], [-46, -4, 6], [46, -6, 6], [0, -52, 8]]) {
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, 0.6, 0, 7); ctx.fill();
  }
  ctx.restore();
  // chevrons at tail
  ctx.fillStyle = 'rgba(240,207,139,0.85)';
  for (let i = 0; i < 3; i++) {
    const y = 330 + i * 44;
    ctx.beginPath(); ctx.moveTo(w / 2, y); ctx.lineTo(w / 2 + 34, y + 24); ctx.lineTo(w / 2, y + 48); ctx.lineTo(w / 2 - 34, y + 24); ctx.closePath();
    ctx.globalAlpha = 0.9 - i * 0.25; ctx.fill();
  }
  ctx.globalAlpha = 1;
  return toTexture(c, { repeat: false });
}

function stripeTexture(c1, c2, seed) {
  const size = 256, c = makeCanvas(size), ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? c1 : c2; ctx.fillRect(i * 32, 0, 32, size); }
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 500; i++) { ctx.fillStyle = rand() > 0.5 ? '#000' : '#fff'; ctx.fillRect(rand() * size, rand() * size, 2, 10 + rand() * 14); }
  ctx.globalAlpha = 0.26; ctx.fillStyle = '#000'; ctx.fillRect(0, size - 34, size, 34);
  ctx.globalAlpha = 1;
  return toTexture(c, { repeat: false });
}

function mapTexture() {
  // Top-down illustrated world map, rendered once and rotated in real time by the HUD.
  const size = 900, c = makeCanvas(size), ctx = c.getContext('2d');
  const EXT = 105, S = size / (EXT * 2);
  const X = x => (x + EXT) * S, Z = z => (z + EXT) * S;
  ctx.fillStyle = '#1a2d36'; ctx.fillRect(0, 0, size, size);
  const rand = mulberry32(4242);
  // broad terrain mottling
  for (let i = 0; i < 120; i++) {
    const x = rand() * size, y = rand() * size, r = 30 + rand() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = rand() > 0.5 ? '90,130,120' : '50,60,110';
    g.addColorStop(0, `rgba(${col},0.10)`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // contour rings
  ctx.strokeStyle = 'rgba(190,220,205,0.07)'; ctx.lineWidth = 1.5;
  for (let k = 0; k < 26; k++) {
    ctx.beginPath();
    const cx = rand() * size, cy = rand() * size, rr = 30 + rand() * 100;
    ctx.ellipse(cx, cy, rr * (0.7 + rand() * 0.6), rr * (0.5 + rand() * 0.4), rand() * 3, 0, 7); ctx.stroke();
  }
  // forest biome
  let g = ctx.createRadialGradient(X(44), Z(-38), 10, X(44), Z(-38), 38 * S);
  g.addColorStop(0, 'rgba(34,155,146,0.88)'); g.addColorStop(0.45, 'rgba(26,104,108,0.72)'); g.addColorStop(1, 'rgba(20,72,84,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X(44), Z(-38), 38 * S, 0, 7); ctx.fill();
  // ruins biome
  g = ctx.createRadialGradient(X(-44), Z(-34), 8, X(-44), Z(-34), 32 * S);
  g.addColorStop(0, 'rgba(170,150,128,0.82)'); g.addColorStop(0.5, 'rgba(116,102,118,0.7)'); g.addColorStop(1, 'rgba(80,74,106,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X(-44), Z(-34), 32 * S, 0, 7); ctx.fill();
  // sanctuary clearing
  g = ctx.createRadialGradient(X(0), Z(-2), 12, X(0), Z(-2), 34 * S);
  g.addColorStop(0, 'rgba(124,136,126,0.82)'); g.addColorStop(0.62, 'rgba(92,112,106,0.62)'); g.addColorStop(1, 'rgba(60,92,92,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X(0), Z(-2), 34 * S, 0, 7); ctx.fill();

  // roads
  function road(points, width) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(28,26,40,0.6)'; ctx.lineWidth = width + 6;
    ctx.beginPath(); ctx.moveTo(X(points[0][0]), Z(points[0][1]));
    for (let i = 1; i < points.length - 1; i++) ctx.quadraticCurveTo(X(points[i][0]), Z(points[i][1]), X((points[i][0] + points[i + 1][0]) / 2), Z((points[i][1] + points[i + 1][1]) / 2));
    ctx.lineTo(X(points[points.length - 1][0]), Z(points[points.length - 1][1])); ctx.stroke();
    ctx.strokeStyle = '#b8a58c'; ctx.lineWidth = width;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,214,0.28)'; ctx.lineWidth = 1.5; ctx.setLineDash([8, 8]); ctx.stroke(); ctx.setLineDash([]);
  }
  const ROADS = [
    [[0, 30], [0, 16], [0, 2]],
    [[14, -12], [24, -20], [34, -27], [44, -34]],
    [[-14, -12], [-24, -20], [-34, -26], [-44, -31]],
    [[0, 26], [16, 27], [26, 20]],
  ];
  ROADS.forEach(r => road(r, 10));

  // plaza disc
  ctx.beginPath(); ctx.arc(X(0), Z(-2), 17.5 * S, 0, 7); ctx.fillStyle = '#98909c'; ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = '#2a2434'; ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Z(-2), 17.5 * S - 4, 0, 7); ctx.strokeStyle = 'rgba(214,179,106,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(X(0), Z(-6), 5.6 * S, 0, 7); ctx.fillStyle = '#4c5168'; ctx.fill(); ctx.strokeStyle = '#d6b36a'; ctx.lineWidth = 2; ctx.stroke();
  // world-tree glyph
  ctx.beginPath(); ctx.arc(X(0), Z(-6), 2.6 * S, 0, 7); ctx.fillStyle = '#64e6cf'; ctx.fill();
  ctx.beginPath(); ctx.arc(X(0), Z(-6), 4.5 * S, 0, 7); ctx.strokeStyle = 'rgba(124,245,232,0.5)'; ctx.lineWidth = 2; ctx.stroke();

  // pond
  ctx.beginPath(); ctx.ellipse(X(46.5), Z(-40), 5.6 * S, 4.6 * S, -0.3, 0, 7); ctx.fillStyle = '#226b8e'; ctx.fill();
  ctx.strokeStyle = 'rgba(130,240,235,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(X(45), Z(-41), 2.4 * S, 1.3 * S, -0.3, 0, 7); ctx.fillStyle = 'rgba(120,235,230,0.35)'; ctx.fill();

  // houses (merged from layout passed by world via global hook)
  ctx.fillStyle = '#e0cdb4'; ctx.strokeStyle = '#3a3040'; ctx.lineWidth = 1.5;
  HOUSE_DEFS.forEach(h => {
    ctx.save(); ctx.translate(X(h.x), Z(h.z)); ctx.rotate(-h.yaw + Math.PI);
    ctx.fillStyle = h.roofColor || '#b7847a'; ctx.fillRect(-3.4 * S, -2.8 * S, 6.8 * S, 5.6 * S);
    ctx.strokeRect(-3.4 * S, -2.8 * S, 6.8 * S, 5.6 * S);
    ctx.restore();
  });

  // forest canopy glyphs
  for (let i = 0; i < 75; i++) {
    const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 29;
    const x = 44 + Math.cos(a) * rr, z = -38 + Math.sin(a) * rr;
    if (Math.hypot(x - 46.5, z + 40) < 5.8) continue;
    ctx.beginPath(); ctx.arc(X(x), Z(z), 4 + rand() * 5, 0, 7);
    ctx.fillStyle = rand() > 0.35 ? 'rgba(62,214,188,0.5)' : 'rgba(154,111,240,0.48)'; ctx.fill();
    ctx.beginPath(); ctx.arc(X(x) - 1.5, Z(z) - 1.5, 1.6, 0, 7); ctx.fillStyle = 'rgba(230,255,250,0.5)'; ctx.fill();
  }
  // ruins glyphs: column dots + broken squares
  ctx.strokeStyle = 'rgba(238,216,180,0.8)'; ctx.lineWidth = 3;
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2, rr = 5 + rand() * 21;
    const x = -44 + Math.cos(a) * rr, z = -34 + Math.sin(a) * rr;
    ctx.strokeRect(X(x) - 4, Z(z) - 4, 8 + rand() * 6, 8 + rand() * 4);
  }
  ctx.beginPath(); ctx.arc(X(-44), Z(-39), 4.2 * S, 0, 7); ctx.strokeStyle = 'rgba(255,208,120,0.9)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = 'rgba(255,208,120,0.35)'; ctx.fill();

  // town labels for orientation
  ctx.font = '600 16px Cinzel, serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(245,230,205,0.72)';
  ctx.fillText('SANCTUARY', X(0), Z(21));
  ctx.fillStyle = 'rgba(180,245,235,0.72)'; ctx.fillText('GLOAMCAP GROVE', X(44), Z(-6));
  ctx.fillStyle = 'rgba(245,225,195,0.72)'; ctx.fillText('SUNKEN RUINS', X(-44), Z(-5));

  // subtle rim darkening
  const vg = ctx.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size * 0.52);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5,6,18,0.55)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, size, size);
  return { canvas: c, extent: EXT, size };
}

function sigilTexture() {
  const s = 128, c = makeCanvas(s), ctx = c.getContext('2d');
  ctx.translate(64, 64);
  ctx.strokeStyle = '#ffe2a2'; ctx.fillStyle = '#ffe2a2'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.shadowColor = '#ffc86b'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(0, -30, 14, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.quadraticCurveTo(-28, 2, -30, 34); ctx.moveTo(0, -10); ctx.quadraticCurveTo(28, 2, 30, 34); ctx.moveTo(0, -10); ctx.lineTo(0, 36);
  ctx.moveTo(-12, 22); ctx.lineTo(12, 22); ctx.stroke();
  return toTexture(c, { repeat: false });
}

export function generateTextures() {
  const T = {
    grass: grassTextures(),
    stone: brickTextures({ seed: 3, rows: 7, baseHue: 258, baseSat: 10, baseLight: 46, brickMin: 66, brickMax: 122, moss: 0.75 }),
    stoneLight: brickTextures({ seed: 17, rows: 7, baseHue: 32, baseSat: 12, baseLight: 55, brickMin: 70, brickMax: 136, moss: 0.35 }),
    cobble: brickTextures({ seed: 31, rows: 7, baseHue: 260, baseSat: 9, baseLight: 44, gap: 8, brickMin: 46, brickMax: 92, moss: 0.5 }),
    forestFloor: brickTextures({ seed: 53, rows: 8, baseHue: 170, baseSat: 16, baseLight: 29, gap: 9, brickMin: 50, brickMax: 100, moss: 0.9 }),
    plaza: plazaTextures(),
    plaster: plasterTextures(),
    roofSlate: shingleTextures('slate', 401),
    roofClay: shingleTextures('clay', 409),
    wood: woodTextures(),
    bark: barkTextures(),
    glow: glowTexture(),
    mist: mistTexture(),
    runeRing: runeRingTexture(),
    banner: bannerTexture(),
    stripesAmber: stripeTexture('#e7b065', '#f3e4c8', 51),
    stripesTeal: stripeTexture('#2aa7a0', '#f0e4cc', 52),
    sigil: sigilTexture(),
  };
  T.map = mapTexture();
  return T;
}
