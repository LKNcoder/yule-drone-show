import * as THREE from "three";

export const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const ASSET_BASE_URL = "https://lkncoder.github.io/yule-drone-show/";

// 25 Formations in a 5-Act Yule Narrative Sequence (24 Refined Tiles + Rustic Celtic "MERRY YULE")
export const TILE_ORDER = [
  // Act I: The Sacred Tree & Winter Cosmos
  1, 2, 6, 7,
  // Act II: Mythic Creatures & Guardians of Winter
  12, 17, 22, 4, 15, 21,
  // Act III: Modraniht & The Warm Hearth
  27, 30, 9, 34, 13, 24,
  // Act IV: Evergreen Traditions & Festive Joys
  28, 26, 5, 23,
  // Act V: Sacred Wheels, Returning Sun & Yule Blessing
  3, 11, 25, 8, 35
];

// Tiles whose large islands benefit from internal color-contour sampling
const INTERNAL_CONTOUR_TILES = new Set([12, 22, 23, 24, 27, 30, 34]);

function rgbToHsv(r, g, b) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max > 1e-5 ? d / max : 0;
  return { h, s, v: max };
}

function samplePeakForegroundRGB(imgData, px, py) {
  const cx = Math.max(2, Math.min(509, Math.round(px)));
  const cy = Math.max(2, Math.min(509, Math.round(py)));
  let bestR = 255, bestG = 255, bestB = 255;
  let bestScore = -1;

  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const idx = ((cy + dy) * 512 + (cx + dx)) * 4;
      const r = imgData[idx], g = imgData[idx + 1], b = imgData[idx + 2], a = imgData[idx + 3];
      if (a < 40) continue;
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum < 35 && r + g + b < 70) continue;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const distPenalty = (dx * dx + dy * dy) * 3.0;
      const score = lum + chroma * 0.85 - distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestR = r; bestG = g; bestB = b;
      }
    }
  }
  return [bestR, bestG, bestB];
}

function traceAllBoundaryLoops(edgePixels) {
  if (edgePixels.length === 0) return [];
  const edgeSet = new Set(edgePixels.map(p => (p.y << 10) | p.x));
  const visited = new Set();
  const allLoops = [];

  const dirs = [
    { dx: 1, dy: 0 }, { dx: 1, dy: 1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 1 },
    { dx: -1, dy: 0 }, { dx: -1, dy: -1 }, { dx: 0, dy: -1 }, { dx: 1, dy: -1 }
  ];

  for (const startPt of edgePixels) {
    const startKey = (startPt.y << 10) | startPt.x;
    if (visited.has(startKey)) continue;

    const currentLoop = [];
    let curr = startPt;
    let lastDir = 0;
    visited.add(startKey);
    currentLoop.push(curr);

    const maxSteps = Math.max(300, edgePixels.length);
    for (let step = 0; step < maxSteps; step++) {
      let found = false;
      for (let i = 0; i < 8; i++) {
        const dIdx = (lastDir + i) % 8;
        const nx = curr.x + dirs[dIdx].dx;
        const ny = curr.y + dirs[dIdx].dy;
        const nKey = (ny << 10) | nx;

        if (edgeSet.has(nKey) && !visited.has(nKey)) {
          visited.add(nKey);
          curr = { x: nx, y: ny };
          currentLoop.push(curr);
          lastDir = (dIdx + 5) % 8;
          found = true;
          break;
        }
      }

      if (!found) {
        let nearest = null;
        let minD = Infinity;
        for (const p of edgePixels) {
          const pk = (p.y << 10) | p.x;
          if (!visited.has(pk)) {
            const d = (p.x - curr.x) ** 2 + (p.y - curr.y) ** 2;
            if (d < minD) { minD = d; nearest = p; }
          }
        }
        if (nearest && minD <= 25) {
          curr = nearest;
          visited.add((curr.y << 10) | curr.x);
          currentLoop.push(curr);
          lastDir = 0;
        } else {
          break;
        }
      }
    }

    if (currentLoop.length >= 3) allLoops.push(currentLoop);
  }

  return allLoops;
}

function resampleEquidistant(orderedPts, targetCount) {
  if (orderedPts.length === 0 || targetCount <= 0) return [];
  if (targetCount === 1) return [orderedPts[0]];

  const dists = [0];
  for (let i = 1; i < orderedPts.length; i++) {
    const dx = orderedPts[i].x - orderedPts[i - 1].x;
    const dy = orderedPts[i].y - orderedPts[i - 1].y;
    dists.push(dists[i - 1] + Math.sqrt(dx * dx + dy * dy));
  }

  const totalLen = dists[dists.length - 1];
  if (totalLen <= 0.001) return Array(targetCount).fill(orderedPts[0]);

  const stepDist = totalLen / targetCount;
  const resampled = [];

  let segIdx = 0;
  for (let i = 0; i < targetCount; i++) {
    const targetD = i * stepDist;
    while (segIdx < dists.length - 2 && dists[segIdx + 1] < targetD) segIdx++;
    const segLen = dists[segIdx + 1] - dists[segIdx];
    const t = segLen > 0.0001 ? (targetD - dists[segIdx]) / segLen : 0;
    const p0 = orderedPts[segIdx];
    const p1 = orderedPts[segIdx + 1];

    resampled.push({
      x: p0.x + (p1.x - p0.x) * t,
      y: p0.y + (p1.y - p0.y) * t
    });
  }

  return resampled;
}

// Helper: extract islands from a 512x512 binary mask and place `budget` drones into `out` / `swatchOut`
function sampleBinaryMaskLayer(binary, imgData, budget, out, swatchOut, ptrStart, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, opts = {}) {
  const minIslandPx = opts.minIslandPx || 16;
  const edgeRatio = opts.edgeRatio ?? 0.78;
  const fixedSwatch = opts.fixedSwatch;
  const visited = new Uint8Array(512 * 512);
  const islands = [];

  for (let y = 16; y < 496; y++) {
    for (let x = 16; x < 496; x++) {
      const idx = y * 512 + x;
      if (binary[idx] === 1 && !visited[idx]) {
        const islandPixels = [];
        const queue = [{ x, y }];
        visited[idx] = 1;
        let ix0 = x, ix1 = x, iy0 = y, iy1 = y;

        while (queue.length > 0) {
          const pt = queue.pop();
          islandPixels.push(pt);
          if (pt.x < ix0) ix0 = pt.x; if (pt.x > ix1) ix1 = pt.x;
          if (pt.y < iy0) iy0 = pt.y; if (pt.y > iy1) iy1 = pt.y;

          const n0 = pt.x + 1, n1 = pt.x - 1, n2 = pt.y + 1, n3 = pt.y - 1;
          if (n0 < 496) { const ni = pt.y * 512 + n0; if (binary[ni] && !visited[ni]) { visited[ni] = 1; queue.push({ x: n0, y: pt.y }); } }
          if (n1 >= 16) { const ni = pt.y * 512 + n1; if (binary[ni] && !visited[ni]) { visited[ni] = 1; queue.push({ x: n1, y: pt.y }); } }
          if (n2 < 496) { const ni = n2 * 512 + pt.x; if (binary[ni] && !visited[ni]) { visited[ni] = 1; queue.push({ x: pt.x, y: n2 }); } }
          if (n3 >= 16) { const ni = n3 * 512 + pt.x; if (binary[ni] && !visited[ni]) { visited[ni] = 1; queue.push({ x: pt.x, y: n3 }); } }
        }

        if (islandPixels.length >= minIslandPx) {
          const edge = [];
          for (const p of islandPixels) {
            if (!binary[(p.y - 1) * 512 + p.x] || !binary[(p.y + 1) * 512 + p.x] ||
                !binary[p.y * 512 + (p.x - 1)] || !binary[p.y * 512 + (p.x + 1)]) {
              edge.push(p);
            }
          }
          const loops = traceAllBoundaryLoops(edge);
          let totalLoopLen = 0;
          for (const lp of loops) totalLoopLen += lp.length;
          const weight = totalLoopLen * 2.2 + Math.sqrt(islandPixels.length) * 4.0;
          islands.push({
            pixels: islandPixels, loops, totalLoopLen, weight,
            pixelCount: islandPixels.length, x0: ix0, x1: ix1, y0: iy0, y1: iy1
          });
        }
      }
    }
  }

  if (islands.length === 0 || budget <= 0) return ptrStart;

  const totalWeight = islands.reduce((acc, isl) => acc + isl.weight, 0);
  const quotas = [];
  let allocated = 0;
  const minPer = islands.length * 3 <= budget ? 3 : (islands.length * 2 <= budget ? 2 : 1);

  for (let i = 0; i < islands.length; i++) {
    const rawQ = (islands[i].weight / totalWeight) * budget;
    const baseQ = Math.max(minPer, Math.floor(rawQ));
    quotas.push({ base: baseQ, remainder: rawQ - baseQ, index: i });
    allocated += baseQ;
  }

  if (allocated <= budget) {
    quotas.sort((a, b) => b.remainder - a.remainder);
    let rem = budget - allocated;
    for (let i = 0; i < quotas.length && rem > 0; i++, rem--) quotas[i].base++;
  } else {
    quotas.sort((a, b) => b.base - a.base);
    let excess = allocated - budget;
    let guard = 0;
    for (let i = 0; excess > 0 && guard < budget * 8; i = (i + 1) % quotas.length, guard++) {
      if (quotas[i].base > minPer) { quotas[i].base--; excess--; }
    }
  }
  quotas.sort((a, b) => a.index - b.index);

  let ptr = ptrStart;
  const maxPtr = ptrStart + budget;

  for (let k = 0; k < islands.length && ptr < maxPtr; k++) {
    const isl = islands[k];
    const islDrones = Math.min(quotas[k].base, maxPtr - ptr);
    const edgeCount = Math.min(Math.round(isl.totalLoopLen * 1.5), Math.round(islDrones * edgeRatio));
    let islPlaced = 0;

    if (isl.loops.length > 0 && edgeCount > 0 && isl.totalLoopLen > 0) {
      for (let lIdx = 0; lIdx < isl.loops.length; lIdx++) {
        const remEdge = edgeCount - islPlaced;
        if (remEdge <= 0) break;
        const loop = isl.loops[lIdx];
        const loopDrones = (lIdx === isl.loops.length - 1)
          ? remEdge
          : Math.min(remEdge, Math.max(2, Math.round((loop.length / isl.totalLoopLen) * edgeCount)));
        const resampled = resampleEquidistant(loop, loopDrones);
        for (let i = 0; i < resampled.length && islPlaced < islDrones && ptr < maxPtr; i++) {
          const p = resampled[i];
          out[ptr * 3]     = (p.x - cx) * autoScale;
          out[ptr * 3 + 1] = altitude - (p.y - cy) * autoScale;
          out[ptr * 3 + 2] = 0.0;
          if (swatchOut) {
            swatchOut[ptr] = (fixedSwatch !== undefined)
              ? fixedSwatch
              : getSemanticSwatch(p.x, p.y, tileNum, minY, maxY, minX, maxX, isl, lIdx, samplePeakForegroundRGB(imgData, p.x, p.y));
          }
          ptr++;
          islPlaced++;
        }
      }
    }

    const fillCount = Math.max(0, islDrones - islPlaced);
    if (isl.pixels.length > 0 && fillCount > 0) {
      const len = isl.pixels.length;
      const stepF = len / fillCount;
      for (let i = 0; i < fillCount && ptr < maxPtr; i++) {
        const jitter = ((i * 0.61803398875) % 1.0);
        const p = isl.pixels[Math.floor((i + jitter) * stepF) % len];
        out[ptr * 3]     = (p.x - cx) * autoScale;
        out[ptr * 3 + 1] = altitude - (p.y - cy) * autoScale;
        out[ptr * 3 + 2] = 0.0;
        if (swatchOut) {
          swatchOut[ptr] = (fixedSwatch !== undefined)
            ? fixedSwatch
            : getSemanticSwatch(p.x, p.y, tileNum, minY, maxY, minX, maxX, isl, 0, samplePeakForegroundRGB(imgData, p.x, p.y));
        }
        ptr++;
      }
    }
  }

  return ptr;
}

// Hand-crafted Rustic Celtic / Insular Uncial vector glyphs for "MERRY YULE"
// Drawn purely with Canvas 2D bezier calligraphy so it looks authentic on every device & VR browser.
function drawCelticWedge(ctx, x, y, dx, dy, size) {
  ctx.beginPath();
  ctx.moveTo(x - dy * size * 0.5, y + dx * size * 0.5);
  ctx.lineTo(x + dx * size * 1.15, y + dy * size * 1.15);
  ctx.lineTo(x + dy * size * 0.5, y - dx * size * 0.5);
  ctx.closePath();
  ctx.fill();
}

function drawCelticGlyph(ctx, ch, x, y, w, h, strokeW, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const x0 = x, x1 = x + w, xm = x + w * 0.5;
  const y0 = y, y1 = y + h, ym = y + h * 0.5;

  if (ch === "M") {
    // Classic rounded Insular Uncial M with curved arches, descending central point, and flared wedges
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.06, y1 - h * 0.06);
    ctx.quadraticCurveTo(x0 - w * 0.04, y0 + h * 0.25, x0 + w * 0.24, y0 + h * 0.08);
    ctx.quadraticCurveTo(xm - w * 0.03, y0 + h * 0.04, xm, y0 + h * 0.58);
    ctx.moveTo(xm, y0 + h * 0.34);
    ctx.quadraticCurveTo(xm + w * 0.04, y0 + h * 0.04, x1 - w * 0.24, y0 + h * 0.08);
    ctx.quadraticCurveTo(x1 + w * 0.04, y0 + h * 0.25, x1 - w * 0.08, y1 - h * 0.06);
    ctx.stroke();
    // Rustic inward curls & top-left Celtic spur
    drawCelticWedge(ctx, x0 + w * 0.08, y0 + h * 0.14, -0.9, -0.4, strokeW * 0.9);
    drawCelticWedge(ctx, x0 + w * 0.06, y1 - h * 0.06, -0.8, 0.4, strokeW * 0.75);
    drawCelticWedge(ctx, x1 - w * 0.08, y1 - h * 0.06, 0.85, 0.35, strokeW * 0.8);
    // Center cusp tip
    drawCelticWedge(ctx, xm, y0 + h * 0.62, 0, 1, strokeW * 0.75);
  } else if (ch === "E") {
    // Rounded Insular Uncial E (crescent spine + extended rustic middle tongue)
    ctx.beginPath();
    ctx.moveTo(x1 - w * 0.10, y0 + h * 0.16);
    ctx.bezierCurveTo(x0 + w * 0.22, y0 - h * 0.06, x0 - w * 0.02, y0 + h * 0.32, x0 + w * 0.04, ym);
    ctx.bezierCurveTo(x0 + w * 0.02, y1 - h * 0.12, x0 + w * 0.30, y1 + h * 0.06, x1 - w * 0.06, y1 - h * 0.14);
    ctx.stroke();
    // Rustic central bar extending slightly past the crescent
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.06, ym - h * 0.02);
    ctx.quadraticCurveTo(xm + w * 0.08, ym - h * 0.06, x1 - w * 0.12, ym - h * 0.02);
    ctx.stroke();
    drawCelticWedge(ctx, x1 - w * 0.10, y0 + h * 0.16, 0.7, -0.6, strokeW * 0.8);
    drawCelticWedge(ctx, x1 - w * 0.10, ym - h * 0.02, 1.0, 0.0, strokeW * 0.75);
    drawCelticWedge(ctx, x1 - w * 0.06, y1 - h * 0.14, 0.8, 0.4, strokeW * 0.8);
  } else if (ch === "R") {
    // Rustic Celtic R with curved upright, rounded bowl, and sweeping calligraphic leg
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.14, y0 + h * 0.08);
    ctx.quadraticCurveTo(x0 + w * 0.08, ym, x0 + w * 0.14, y1 - h * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.14, y0 + h * 0.10);
    ctx.bezierCurveTo(x1 + w * 0.04, y0 + h * 0.02, x1 + w * 0.02, ym + h * 0.06, x0 + w * 0.18, ym + h * 0.04);
    ctx.stroke();
    // Sweeping Celtic tail leg
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.42, ym + h * 0.04);
    ctx.quadraticCurveTo(x0 + w * 0.68, y1 - h * 0.24, x1 - w * 0.04, y1 - h * 0.06);
    ctx.stroke();
    drawCelticWedge(ctx, x0 + w * 0.12, y0 + h * 0.09, -0.95, -0.25, strokeW * 0.9);
    drawCelticWedge(ctx, x0 + w * 0.14, y1 - h * 0.06, -0.75, 0.45, strokeW * 0.75);
    drawCelticWedge(ctx, x1 - w * 0.02, y1 - h * 0.06, 0.9, -0.25, strokeW * 0.8);
  } else if (ch === "Y") {
    // Rustic carved Celtic Y with flaring curved upper arms and tapered curving stem
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.08, y0 + h * 0.10);
    ctx.quadraticCurveTo(x0 + w * 0.22, y0 + h * 0.42, xm, ym + h * 0.04);
    ctx.quadraticCurveTo(x1 - w * 0.22, y0 + h * 0.42, x1 - w * 0.08, y0 + h * 0.10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(xm, ym + h * 0.02);
    ctx.quadraticCurveTo(xm + w * 0.04, y1 - h * 0.22, xm - w * 0.08, y1 - h * 0.05);
    ctx.stroke();
    drawCelticWedge(ctx, x0 + w * 0.08, y0 + h * 0.10, -0.85, -0.45, strokeW * 0.85);
    drawCelticWedge(ctx, x1 - w * 0.08, y0 + h * 0.10, 0.85, -0.45, strokeW * 0.85);
    drawCelticWedge(ctx, xm - w * 0.08, y1 - h * 0.05, -0.75, 0.55, strokeW * 0.8);
  } else if (ch === "U") {
    // Rounded Uncial U with curved belly and flared Celtic terminals
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.12, y0 + h * 0.10);
    ctx.quadraticCurveTo(x0 + w * 0.02, y1 - h * 0.14, xm, y1 - h * 0.06);
    ctx.quadraticCurveTo(x1 - w * 0.02, y1 - h * 0.14, x1 - w * 0.12, y0 + h * 0.10);
    ctx.stroke();
    // Classic Uncial right downward tail spur
    ctx.beginPath();
    ctx.moveTo(x1 - w * 0.14, y1 - h * 0.30);
    ctx.quadraticCurveTo(x1 - w * 0.12, y1 - h * 0.10, x1 - w * 0.04, y1 - h * 0.05);
    ctx.stroke();
    drawCelticWedge(ctx, x0 + w * 0.12, y0 + h * 0.10, -0.9, -0.35, strokeW * 0.85);
    drawCelticWedge(ctx, x1 - w * 0.12, y0 + h * 0.10, 0.9, -0.35, strokeW * 0.85);
  } else if (ch === "L") {
    // Rustic Celtic L with curved vertical stem, wedged crest, and upturned rustic foot
    ctx.beginPath();
    ctx.moveTo(x0 + w * 0.20, y0 + h * 0.08);
    ctx.quadraticCurveTo(x0 + w * 0.12, ym, x0 + w * 0.18, y1 - h * 0.08);
    ctx.quadraticCurveTo(xm + w * 0.12, y1 - h * 0.02, x1 - w * 0.06, y1 - h * 0.14);
    ctx.stroke();
    drawCelticWedge(ctx, x0 + w * 0.20, y0 + h * 0.08, -0.9, -0.35, strokeW * 0.9);
    drawCelticWedge(ctx, x1 - w * 0.06, y1 - h * 0.14, 0.75, -0.55, strokeW * 0.85);
  }
  ctx.restore();
}

export function createMerryYuleCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 512, 512);

  // Crisp 4-point solstice sparkles
  function drawSolsticeStar(cx, cy, rOuter, rInner, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const r = (i % 2 === 0) ? rOuter : rInner;
      const sx = cx + Math.cos(ang) * r;
      const sy = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Top Line: Rustic Celtic Uncial "MERRY"
  const merryLetters = [
    { ch: "M", w: 86 },
    { ch: "E", w: 64 },
    { ch: "R", w: 68 },
    { ch: "R", w: 68 },
    { ch: "Y", w: 72 }
  ];
  const merryGap = 15;
  const merryTotalW = merryLetters.reduce((s, l) => s + l.w, 0) + merryGap * (merryLetters.length - 1);
  let curX = (512 - merryTotalW) * 0.5;
  for (const item of merryLetters) {
    drawCelticGlyph(ctx, item.ch, curX, 118, item.w, 108, 13.5, "#ffffff");
    curX += item.w + merryGap;
  }

  // Decorative Celtic scrolled vine/diamond bar & central sparkle between words
  drawSolsticeStar(256, 256, 20, 6, "#00e5ff");
  ctx.strokeStyle = "#00e676";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(106, 256);
  ctx.quadraticCurveTo(164, 245, 222, 256);
  ctx.moveTo(290, 256);
  ctx.quadraticCurveTo(348, 245, 406, 256);
  ctx.stroke();

  // Bottom Line: Commanding Rustic Celtic Uncial "YULE"
  const yuleLetters = [
    { ch: "Y", w: 76 },
    { ch: "U", w: 76 },
    { ch: "L", w: 66 },
    { ch: "E", w: 72 }
  ];
  const yuleGap = 20;
  const yuleTotalW = yuleLetters.reduce((s, l) => s + l.w, 0) + yuleGap * (yuleLetters.length - 1);
  curX = (512 - yuleTotalW) * 0.5;
  for (const item of yuleLetters) {
    drawCelticGlyph(ctx, item.ch, curX, 286, item.w, 122, 15.0, "#ffd600");
    curX += item.w + yuleGap;
  }

  // Keep the festive twinkling solstice sparkles!
  drawSolsticeStar(256, 70, 22, 7, "#ffd600");
  drawSolsticeStar(48, 344, 24, 7.5, "#00e5ff");
  drawSolsticeStar(464, 344, 24, 7.5, "#00e5ff");
  drawSolsticeStar(68, 102, 15, 5, "#00e5ff");
  drawSolsticeStar(444, 102, 15, 5, "#00e5ff");

  return canvas;
}

// Emergency fallback only if all network/local image loads fail
export function generateProceduralShape(tileNum, out, count, swatchOut, altitude) {
  for (let i = 0; i < count; i++) {
    const theta = i * GOLDEN;
    const r = Math.sqrt((i + 0.5) / count) * 8.5;
    out[i * 3]     = Math.cos(theta) * r;
    out[i * 3 + 1] = altitude + Math.sin(theta) * r;
    out[i * 3 + 2] = 0;
    if (swatchOut) swatchOut[i] = i % 2;
  }
}

// Dedicated multi-layer sampler for complex multi-color tiles:
// Tile 1 (World Tree), Tile 9 (Yule Log), Tile 21 (Flaming Sword),
// Tile 22 (Freyja's Falcon), Tile 26 (Evergreen Wreath), and Tile 34 (Yule Horn).
function sampleLayeredTileToDrones(imgData, binary, out, count, swatchOut, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX) {
  let ptr = 0;

  if (tileNum === 1) {
    // New World Tree: 4 dedicated layers so Trunk/Branches/Celtic Roots, Crown Star, Triquetra, and Leaf Canopy all read crisply!
    const mStar   = new Uint8Array(512 * 512);
    const mTriq   = new Uint8Array(512 * 512);
    const mBark   = new Uint8Array(512 * 512);
    const mLeaves = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;

        if (y < 148 && x >= 194 && x <= 318 && !(hsv.s > 0.22 && hd >= 75 && hd < 168)) {
          mStar[idx] = 1;
        } else if (x >= 216 && x <= 296 && y >= 268 && y <= 342 && hsv.s > 0.35 && hd >= 32 && hd < 70 && hsv.v > 0.62) {
          mTriq[idx] = 1;
        } else if (hsv.s > 0.22 && hd >= 75 && hd < 168) {
          mLeaves[idx] = 1;
        } else {
          mBark[idx] = 1;
        }
      }
    }

    const qStar   = Math.round(count * 0.12);
    const qTriq   = Math.round(count * 0.11);
    const qBark   = Math.round(count * 0.48);
    const qLeaves = count - qStar - qTriq - qBark;

    ptr = sampleBinaryMaskLayer(mStar,   imgData, qStar,   out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 2, edgeRatio: 0.88, minIslandPx: 20 });
    ptr = sampleBinaryMaskLayer(mTriq,   imgData, qTriq,   out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 3, edgeRatio: 0.94, minIslandPx: 14 });
    ptr = sampleBinaryMaskLayer(mBark,   imgData, qBark,   out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 0, edgeRatio: 0.85, minIslandPx: 24 });
    // Keep canopy airy and uncluttered by filtering tiny leaf fragments and using balanced fill
    ptr = sampleBinaryMaskLayer(mLeaves, imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 1, edgeRatio: 0.55, minIslandPx: 65 });
    return ptr;
  }

  if (tileNum === 9) {
    // Yule Log: 5 dedicated color layers so berries, golden bow, holly, flame, and log all pop crisply
    const mFlame = new Uint8Array(512 * 512);
    const mBerry = new Uint8Array(512 * 512);
    const mHolly = new Uint8Array(512 * 512);
    const mBow   = new Uint8Array(512 * 512);
    const mLog   = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;
        if (y < 236 && x > 345) {
          mFlame[idx] = 1;
        } else if (hsv.s > 0.22 && hd >= 75 && hd < 168) {
          mHolly[idx] = 1;
        } else if (hsv.s > 0.24 && (hd < 19 || hd >= 338) && x >= 175 && x <= 300 && y >= 195 && y <= 285) {
          mBerry[idx] = 1;
        } else if (hsv.s > 0.36 && hd >= 32 && hd < 70 && hsv.v > 0.52 && x >= 152 && x <= 360 && y >= 205 && y <= 395) {
          mBow[idx] = 1;
        } else {
          mLog[idx] = 1;
        }
      }
    }

    const qFlame = Math.round(count * 0.09);
    const qBerry = Math.round(count * 0.13);
    const qHolly = Math.round(count * 0.15);
    const qBow   = Math.round(count * 0.25);
    const qLog   = count - qFlame - qBerry - qHolly - qBow;

    ptr = sampleBinaryMaskLayer(mFlame, imgData, qFlame, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 3, edgeRatio: 0.78, minIslandPx: 12 });
    ptr = sampleBinaryMaskLayer(mBerry, imgData, qBerry, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 2, edgeRatio: 0.65, minIslandPx: 12 });
    ptr = sampleBinaryMaskLayer(mHolly, imgData, qHolly, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 1, edgeRatio: 0.80, minIslandPx: 16 });
    ptr = sampleBinaryMaskLayer(mBow,   imgData, qBow,   out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 4, edgeRatio: 0.84, minIslandPx: 14 });
    ptr = sampleBinaryMaskLayer(mLog,   imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 0, edgeRatio: 0.72, minIslandPx: 20 });
    return ptr;
  }

  if (tileNum === 21) {
    // Flaming Sword: Explicitly separate Blade, Crossguard/Hilt/Pommel, and surrounding Flames!
    const mBlade = new Uint8Array(512 * 512);
    const mHilt  = new Uint8Array(512 * 512);
    const mFlame = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;
        const dx = Math.abs(x - 256);

        let isBlade = false;
        let isHilt = false;
        if (lum > 58) {
          if (y >= 88 && y <= 145) {
            const halfW = 4 + (y - 88) * (26.0 / 57.0);
            if (dx <= halfW) isBlade = true;
          } else if (y > 145 && y <= 345 && dx <= 28) {
            isBlade = true;
          } else if (y >= 340 && y <= 382 && dx <= 68) {
            if (!(dx > 32 && (hd < 18 || hd > 340))) isHilt = true;
          } else if (y > 376 && y <= 428 && dx <= 18) {
            isHilt = true;
          } else if (y > 426 && y <= 476 && dx <= 24) {
            isHilt = true;
          }
        }

        if (isBlade) mBlade[idx] = 1;
        else if (isHilt) mHilt[idx] = 1;
        else mFlame[idx] = 1;
      }
    }

    const qBlade = Math.round(count * 0.27);
    const qHilt  = Math.round(count * 0.19);
    const qSpine = Math.round(count * 0.04);

    ptr = sampleBinaryMaskLayer(mBlade, imgData, qBlade, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 0, edgeRatio: 0.88, minIslandPx: 14 });
    for (let s = 0; s < qSpine && ptr < count; s++) {
      const sy = 104 + (s / Math.max(1, qSpine - 1)) * 238;
      out[ptr * 3]     = (256 - cx) * autoScale;
      out[ptr * 3 + 1] = altitude - (sy - cy) * autoScale;
      out[ptr * 3 + 2] = 0.0;
      if (swatchOut) swatchOut[ptr] = 0;
      ptr++;
    }
    ptr = sampleBinaryMaskLayer(mHilt,  imgData, qHilt,  out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 4, edgeRatio: 0.86, minIslandPx: 12 });
    ptr = sampleBinaryMaskLayer(mFlame, imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { edgeRatio: 0.74, minIslandPx: 20 });
    return ptr;
  }

  if (tileNum === 22) {
    // Freyja's Falcon: Dedicated 4-layer extraction so the Head/Beak/Throat, Chest Medallion, Crimson Feathers, and Sweeping Wings are super crisp!
    const mHead      = new Uint8Array(512 * 512);
    const mMedallion = new Uint8Array(512 * 512);
    const mRed       = new Uint8Array(512 * 512);
    const mWings     = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;

        if (x >= 210 && x <= 302 && y >= 140 && y <= 228) {
          mHead[idx] = 1;
        } else if (x >= 216 && x <= 296 && y > 228 && y <= 300 && !(hsv.s > 0.25 && (hd < 18 || hd >= 338))) {
          mMedallion[idx] = 1;
        } else if (hsv.s > 0.25 && (hd < 18 || hd >= 338)) {
          mRed[idx] = 1;
        } else {
          mWings[idx] = 1;
        }
      }
    }

    const qHead = Math.round(count * 0.19);
    const qMed  = Math.round(count * 0.14);
    const qRed  = Math.round(count * 0.18);

    ptr = sampleBinaryMaskLayer(mHead,      imgData, qHead, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { edgeRatio: 0.88, minIslandPx: 10 });
    ptr = sampleBinaryMaskLayer(mMedallion, imgData, qMed,  out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { edgeRatio: 0.86, minIslandPx: 14 });
    ptr = sampleBinaryMaskLayer(mRed,       imgData, qRed,  out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 2, edgeRatio: 0.82, minIslandPx: 20 });
    ptr = sampleBinaryMaskLayer(mWings,     imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { edgeRatio: 0.82, minIslandPx: 45 });
    return ptr;
  }

  if (tileNum === 26) {
    // Evergreen Wreath: Cleanly layer Crimson Bow, 4 Radiant Stars, and Unmuddled Pine Ring
    const mBow   = new Uint8Array(512 * 512);
    const mStars = new Uint8Array(512 * 512);
    const mPine  = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;
        if (hsv.s > 0.25 && (hd < 18 || hd >= 338)) {
          mBow[idx] = 1;
        } else if (hsv.s > 0.22 && hd >= 75 && hd < 168) {
          mPine[idx] = 1;
        } else {
          mStars[idx] = 1;
        }
      }
    }

    const qBow   = Math.round(count * 0.25);
    const qStars = Math.round(count * 0.25);

    ptr = sampleBinaryMaskLayer(mBow,   imgData, qBow,   out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 1, edgeRatio: 0.84, minIslandPx: 20 });
    ptr = sampleBinaryMaskLayer(mStars, imgData, qStars, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 2, edgeRatio: 0.86, minIslandPx: 18 });
    ptr = sampleBinaryMaskLayer(mPine,  imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 0, edgeRatio: 0.82, minIslandPx: 55 });
    return ptr;
  }

  if (tileNum === 34) {
    // Yule Hunting Horn: Dedicated 3-layer extraction (Bold Golden Horn, Crisp Crimson Bow, Clean Uncluttered Pine Sprigs)
    const mHorn = new Uint8Array(512 * 512);
    const mBow  = new Uint8Array(512 * 512);
    const mPine = new Uint8Array(512 * 512);

    for (let y = 16; y < 496; y++) {
      for (let x = 16; x < 496; x++) {
        const idx = y * 512 + x;
        if (!binary[idx]) continue;
        const p4 = idx * 4;
        const r = imgData[p4], g = imgData[p4 + 1], b = imgData[p4 + 2];
        const hsv = rgbToHsv(r, g, b);
        const hd = hsv.h;
        if (hsv.s > 0.25 && (hd < 18 || hd >= 338)) {
          mBow[idx] = 1;
        } else if (hsv.s > 0.22 && hd >= 75 && hd < 168) {
          mPine[idx] = 1;
        } else {
          mHorn[idx] = 1;
        }
      }
    }

    const qHorn = Math.round(count * 0.48);
    const qBow  = Math.round(count * 0.30);

    ptr = sampleBinaryMaskLayer(mHorn, imgData, qHorn, out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 0, edgeRatio: 0.86, minIslandPx: 20 });
    ptr = sampleBinaryMaskLayer(mBow,  imgData, qBow,  out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 1, edgeRatio: 0.85, minIslandPx: 18 });
    // Filter tiny needle specks & draw clean fronds along the two pine sprigs
    ptr = sampleBinaryMaskLayer(mPine, imgData, Math.max(10, count - ptr), out, swatchOut, ptr, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX, { fixedSwatch: 2, edgeRatio: 0.62, minIslandPx: 45 });
    return ptr;
  }

  return ptr;
}

export function sampleImageToDrones(imgElement, out, count, swatchOut, scale = 0.048, altitude = 16, tileNum = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  ctx.clearRect(0, 0, 512, 512);
  ctx.drawImage(imgElement, 0, 0, 512, 512);

  const imgData = ctx.getImageData(0, 0, 512, 512).data;
  const binary = new Uint8Array(512 * 512);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const cornerAlpha = (
    imgData[16 * 512 * 4 + 16 * 4 + 3] +
    imgData[16 * 512 * 4 + 495 * 4 + 3] +
    imgData[495 * 512 * 4 + 16 * 4 + 3]
  ) / 3;
  const isTransparentBg = cornerAlpha < 50;

  for (let y = 16; y < 496; y++) {
    for (let x = 16; x < 496; x++) {
      const idx = (y * 512 + x) * 4;
      const r = imgData[idx], g = imgData[idx + 1], b = imgData[idx + 2], a = imgData[idx + 3];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      const isForeground = isTransparentBg ? (a > 40) : (lum > 45 || (r + g + b > 80));

      if (isForeground) {
        binary[y * 512 + x] = 1;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const maxSpan = Math.max(spanX, spanY);

  if (maxSpan < 40 || !isFinite(minX)) {
    generateProceduralShape(tileNum, out, count, swatchOut, altitude);
    return;
  }

  const targetWorldSpan = (tileNum === 35) ? 21.8 : 18.2;
  const autoScale = targetWorldSpan / maxSpan;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Use dedicated color-layer extractor for World Tree (1), Yule Log (9), Flaming Sword (21), Falcon (22), Wreath (26), and Yule Horn (34)
  if (tileNum === 1 || tileNum === 9 || tileNum === 21 || tileNum === 22 || tileNum === 26 || tileNum === 34) {
    let ptr = sampleLayeredTileToDrones(imgData, binary, out, count, swatchOut, cx, cy, autoScale, altitude, tileNum, minY, maxY, minX, maxX);
    while (ptr < count) {
      const srcIdx = Math.floor(ptr * 0.61803398875 * 997) % Math.max(1, ptr);
      out[ptr * 3]     = out[srcIdx * 3] + (Math.sin(ptr * 12.9898) * 0.05);
      out[ptr * 3 + 1] = out[srcIdx * 3 + 1] + (Math.cos(ptr * 78.233) * 0.05);
      out[ptr * 3 + 2] = 0.0;
      if (swatchOut) swatchOut[ptr] = swatchOut[srcIdx];
      ptr++;
    }
    return;
  }

  const visited = new Uint8Array(512 * 512);
  const rawIslands = [];
  const useInternalContours = INTERNAL_CONTOUR_TILES.has(tileNum);

  for (let y = 16; y < 496; y++) {
    for (let x = 16; x < 496; x++) {
      const idx = y * 512 + x;
      if (binary[idx] === 1 && !visited[idx]) {
        const islandPixels = [];
        const queue = [{ x, y }];
        visited[idx] = 1;
        let ix0 = x, ix1 = x, iy0 = y, iy1 = y;

        while (queue.length > 0) {
          const pt = queue.pop();
          islandPixels.push(pt);
          if (pt.x < ix0) ix0 = pt.x; if (pt.x > ix1) ix1 = pt.x;
          if (pt.y < iy0) iy0 = pt.y; if (pt.y > iy1) iy1 = pt.y;

          const neighbors = [
            { x: pt.x + 1, y: pt.y }, { x: pt.x - 1, y: pt.y },
            { x: pt.x, y: pt.y + 1 }, { x: pt.x, y: pt.y - 1 }
          ];

          for (const n of neighbors) {
            if (n.x >= 16 && n.x < 496 && n.y >= 16 && n.y < 496) {
              const nIdx = n.y * 512 + n.x;
              if (binary[nIdx] === 1 && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue.push(n);
              }
            }
          }
        }

        if (islandPixels.length >= 16) {
          rawIslands.push({ pixels: islandPixels, x0: ix0, x1: ix1, y0: iy0, y1: iy1 });
        }
      }
    }
  }

  const islands = [];
  for (const raw of rawIslands) {
    const islandPixels = raw.pixels;
    const edge = [];
    const internalEdges = [];

    for (const p of islandPixels) {
      const top   = binary[(p.y - 1) * 512 + p.x];
      const bot   = binary[(p.y + 1) * 512 + p.x];
      const left  = binary[p.y * 512 + (p.x - 1)];
      const right = binary[p.y * 512 + (p.x + 1)];
      if (!top || !bot || !left || !right) {
        edge.push(p);
      } else if (useInternalContours && (p.x & 1) === 0 && (p.y & 1) === 0 && p.x < 493 && p.y < 493) {
        const idx0 = (p.y * 512 + p.x) * 4;
        const idxX = (p.y * 512 + (p.x + 2)) * 4;
        const idxY = ((p.y + 2) * 512 + p.x) * 4;
        const dX = Math.abs(imgData[idx0] - imgData[idxX]) + Math.abs(imgData[idx0 + 1] - imgData[idxX + 1]) + Math.abs(imgData[idx0 + 2] - imgData[idxX + 2]);
        const dY = Math.abs(imgData[idx0] - imgData[idxY]) + Math.abs(imgData[idx0 + 1] - imgData[idxY + 1]) + Math.abs(imgData[idx0 + 2] - imgData[idxY + 2]);
        if (dX > 95 || dY > 95) internalEdges.push(p);
      }
    }

    const allLoops = traceAllBoundaryLoops(edge);
    let totalLoopLen = 0;
    for (const loop of allLoops) totalLoopLen += loop.length;

    let weight = totalLoopLen * 2.2 + Math.sqrt(islandPixels.length) * 4.0;

    // Fine-tuned per-tile island weights
    if (tileNum === 1) {
      // New World Tree: boost golden crown star & center triquetra so they shine brightly
      if (raw.y1 < 150 && raw.x0 > 185 && raw.x1 < 330) weight *= 1.85;
      else if (raw.x0 > 210 && raw.x1 < 300 && raw.y0 > 265 && raw.y1 < 345) weight *= 2.35;
    } else if (tileNum === 8 && islandPixels.length < 1800) {
      weight *= 1.55; // Solar spiral outer rays
    } else if (tileNum === 11 && islandPixels.length < 1000 && raw.x0 > 130 && raw.x1 < 380) {
      weight *= 1.35; // Sun rays & crescent moons inside Ouroboros
    } else if (tileNum === 12 && raw.x0 > 315 && raw.y1 < 215) {
      weight *= 2.50; // North Star above howling winter wolf
    } else if (tileNum === 28 && raw.y1 < 170) {
      weight *= 1.90; // Yule Tree crown star
    } else if (tileNum === 35 && islandPixels.length < 2200) {
      weight *= 1.30; // Solstice sparkles around Celtic MERRY YULE
    }

    islands.push({
      pixels: islandPixels,
      loops: allLoops,
      internalEdges,
      totalLoopLen,
      weight,
      pixelCount: islandPixels.length,
      x0: raw.x0,
      x1: raw.x1,
      y0: raw.y0,
      y1: raw.y1
    });
  }

  if (islands.length === 0) {
    generateProceduralShape(tileNum, out, count, swatchOut, altitude);
    return;
  }

  const totalWeight = islands.reduce((acc, isl) => acc + isl.weight, 0);
  const quotas = [];
  let allocatedSum = 0;
  const minIslandDrones = islands.length > 90 ? 2 : 3;

  for (let i = 0; i < islands.length; i++) {
    const rawQuota = (islands[i].weight / totalWeight) * count;
    const baseQuota = Math.max(minIslandDrones, Math.floor(rawQuota));
    quotas.push({ base: baseQuota, remainder: rawQuota - baseQuota, index: i });
    allocatedSum += baseQuota;
  }

  if (allocatedSum <= count) {
    quotas.sort((a, b) => b.remainder - a.remainder);
    let remDrones = count - allocatedSum;
    for (let i = 0; i < quotas.length && remDrones > 0; i++, remDrones--) {
      quotas[i].base++;
    }
  } else {
    quotas.sort((a, b) => b.base - a.base);
    let excess = allocatedSum - count;
    let guard = 0;
    for (let i = 0; excess > 0 && guard < count * 8; i = (i + 1) % quotas.length, guard++) {
      if (quotas[i].base > minIslandDrones) {
        quotas[i].base--;
        excess--;
      }
    }
  }
  quotas.sort((a, b) => a.index - b.index);

  let ptr = 0;
  for (let k = 0; k < islands.length; k++) {
    const isl = islands[k];
    const islDroneCount = quotas[k].base;
    const hasInternal = useInternalContours && isl.internalEdges.length > 40 && isl.pixelCount > 6000;

    let edgeRatio = 0.75;
    if (tileNum === 35) edgeRatio = 0.85;
    else if (hasInternal) edgeRatio = 0.58;

    const edgeCount = Math.min(Math.round(isl.totalLoopLen * 1.5), Math.round(islDroneCount * edgeRatio));
    let islPlaced = 0;

    if (isl.loops.length > 0 && edgeCount > 0 && isl.totalLoopLen > 0) {
      for (let lIdx = 0; lIdx < isl.loops.length; lIdx++) {
        const remEdge = edgeCount - islPlaced;
        if (remEdge <= 0) break;
        const loop = isl.loops[lIdx];
        const loopDrones = (lIdx === isl.loops.length - 1)
          ? remEdge
          : Math.min(remEdge, Math.max(2, Math.round((loop.length / isl.totalLoopLen) * edgeCount)));
        const resampled = resampleEquidistant(loop, loopDrones);

        for (let i = 0; i < resampled.length && islPlaced < islDroneCount && ptr < count; i++) {
          const p = resampled[i];
          out[ptr * 3]     = (p.x - cx) * autoScale;
          out[ptr * 3 + 1] = altitude - (p.y - cy) * autoScale;
          out[ptr * 3 + 2] = 0.0;
          if (swatchOut) {
            const rgb = samplePeakForegroundRGB(imgData, p.x, p.y);
            swatchOut[ptr] = getSemanticSwatch(p.x, p.y, tileNum, minY, maxY, minX, maxX, isl, lIdx, rgb);
          }
          ptr++;
          islPlaced++;
        }
      }
    }

    if (hasInternal && islPlaced < islDroneCount && ptr < count) {
      const remAfterEdge = islDroneCount - islPlaced;
      const internalCount = Math.min(remAfterEdge, Math.round(islDroneCount * 0.22));
      if (internalCount > 0) {
        const stepI = isl.internalEdges.length / internalCount;
        for (let i = 0; i < internalCount && islPlaced < islDroneCount && ptr < count; i++) {
          const p = isl.internalEdges[Math.floor((i + 0.5) * stepI) % isl.internalEdges.length];
          out[ptr * 3]     = (p.x - cx) * autoScale;
          out[ptr * 3 + 1] = altitude - (p.y - cy) * autoScale;
          out[ptr * 3 + 2] = 0.0;
          if (swatchOut) {
            const rgb = samplePeakForegroundRGB(imgData, p.x, p.y);
            swatchOut[ptr] = getSemanticSwatch(p.x, p.y, tileNum, minY, maxY, minX, maxX, isl, 0, rgb);
          }
          ptr++;
          islPlaced++;
        }
      }
    }

    const fillCount = Math.max(0, islDroneCount - islPlaced);
    if (isl.pixels.length > 0 && fillCount > 0) {
      const len = isl.pixels.length;
      const stepF = len / fillCount;
      for (let i = 0; i < fillCount && ptr < count; i++) {
        const jitter = ((i * 0.61803398875) % 1.0);
        const p = isl.pixels[Math.floor((i + jitter) * stepF) % len];
        out[ptr * 3]     = (p.x - cx) * autoScale;
        out[ptr * 3 + 1] = altitude - (p.y - cy) * autoScale;
        out[ptr * 3 + 2] = 0.0;
        if (swatchOut) {
          const rgb = samplePeakForegroundRGB(imgData, p.x, p.y);
          swatchOut[ptr] = getSemanticSwatch(p.x, p.y, tileNum, minY, maxY, minX, maxX, isl, 0, rgb);
        }
        ptr++;
      }
    }
  }

  while (ptr < count) {
    const srcIdx = Math.floor(ptr * 0.61803398875 * 997) % Math.max(1, ptr);
    out[ptr * 3]     = out[srcIdx * 3] + (Math.sin(ptr * 12.9898) * 0.06);
    out[ptr * 3 + 1] = out[srcIdx * 3 + 1] + (Math.cos(ptr * 78.233) * 0.06);
    out[ptr * 3 + 2] = 0.0;
    if (swatchOut) swatchOut[ptr] = swatchOut[srcIdx];
    ptr++;
  }
}

// Island-aware, HSV-enhanced semantic color swatch assignment for all 25 Yule formations
export function getSemanticSwatch(px, py, tileNum, minY = 0, maxY = 512, minX = 0, maxX = 512, isl = null, loopIdx = 0, rgb = null) {
  const normY = (py - minY) / Math.max(1, maxY - minY);
  const pCount = isl ? isl.pixelCount : 5000;
  const ix0 = isl ? isl.x0 : minX;
  const ix1 = isl ? isl.x1 : maxX;
  const iy0 = isl ? isl.y0 : minY;
  const iy1 = isl ? isl.y1 : maxY;
  const rDist = Math.hypot(px - 256, py - 256);

  const hsv = rgb ? rgbToHsv(rgb[0], rgb[1], rgb[2]) : { h: 35, s: 0.5, v: 0.7 };
  const hd = hsv.h;
  const isRed = hsv.s > 0.25 && (hd < 18 || hd >= 338);
  const isGreen = hsv.s > 0.22 && hd >= 75 && hd < 168;
  const isCyan = hsv.s > 0.18 && hd >= 168 && hd < 212;
  const isBlue = hsv.s > 0.18 && hd >= 212 && hd < 265;
  const isYellow = hsv.s > 0.25 && hd >= 38 && hd < 75;
  const isWhiteGray = hsv.s <= 0.22;

  switch (tileNum) {
    case 1: { // NEW World Tree: 0=Warm Oak Trunk & Roots, 1=Evergreen Leaves, 2=Radiant Golden Crown Star, 3=Golden Celtic Triquetra
      if (iy1 < 150 && ix0 > 185 && ix1 < 330) return 2;
      if (px > 215 && px < 298 && py > 268 && py < 342 && (isYellow || hsv.v > 0.72)) return 3;
      if (isGreen) return 1;
      return 0;
    }
    case 2: { // Elder Runes: 0=Solstice Gold Upper Row, 1=Ice Cyan Lower Row, 2=White Starlight Accents
      if (py < 248) return (Math.abs(px - 256) < 42) ? 2 : 0;
      return 1;
    }
    case 3: { // Brisingamen Jeweled Wreath: 0=Gold Knotwork, 1=Ruby, 2=Sapphire, 3=Emerald, 4=Amber Topaz
      if (isRed) return 1;
      if (isBlue || isCyan) return 2;
      if (isGreen) return 3;
      if ((isYellow || (hd >= 34 && hsv.v > 0.72)) && px > 335 && py > 185 && py < 330) return 4;
      return 0;
    }
    case 4: { // Sleipnir (2-color): 0=Pure Frost-White Horse & Legs, 1=Vibrant Arctic Blue Mane & Tail
      // Exact tail island (x=[48..148], y=[204..299]) and exact mane island (x=[280..390], y=[102..191])
      if (ix1 <= 155 && iy0 >= 195 && iy1 <= 315) return 1;
      if (ix0 >= 272 && ix1 <= 398 && iy0 >= 95 && iy1 <= 200 && pCount < 4500) return 1;
      return 0;
    }
    case 5: { // NEW Hanging Yule Star Ornament: 0=Outer Gold Star Facets, 1=Bright Pale-Gold Inner Pentagon, 2=Crimson Ribbon Bow, 3=Evergreen Pine Sprigs
      if (isGreen) return 3;
      if (isRed) return 2;
      if (Math.hypot(px - 256, py - 332) < 76 || hsv.v > 0.90) return 1;
      return 0;
    }
    case 6: { // Vegvisir Compass: 0=Solstice Gold Core & Staves, 1=Arctic Cyan Outer Tips
      return (rDist > 142) ? 1 : 0;
    }
    case 7: { // Seidr Moon Staff: 0=Silver-White Crescent Moon, 1=Oak Staff, 2=Cobalt-Cyan Ribbon
      if (isBlue || isCyan || (py > 295 && py < 430 && px > 256)) return 2;
      if (py < 155) return 0;
      return 1;
    }
    case 8: { // Solstice Solar Spiral: 0=White-Hot Solar Core, 1=Radiant Gold Spiral, 2=Fiery Amber Outer Rays
      if (rDist < 72) return 0;
      if (rDist > 168 || pCount < 2000) return 2;
      return 1;
    }
    case 9: { // Yule Log: 0=Warm Oak Log, 1=Evergreen Holly, 2=Crimson Berries, 3=Flickering Flame, 4=Golden Ribbon Bow
      if (iy1 < 238 || (py < 236 && px > 345)) return 3;
      if (isGreen) return 1;
      if (isRed) return 2;
      if (hsv.s > 0.36 && hd >= 32 && hd < 70 && hsv.v > 0.52 && px >= 152 && px <= 360 && py >= 205 && py <= 395) return 4;
      return 0;
    }
    case 11: { // NEW Sun & Moon Ouroboros Dragons: 0=Solar Gold, 1=Blazing Crimson, 2=Celestial Night Blue, 3=White Fangs
      if (isWhiteGray && hsv.v > 0.65) return 3;
      if (isBlue || isCyan) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 12: { // Winter Wolf & North Star: 0=Arctic Wolf Blue-Gray, 1=White Fur, 2=North Star Gold-White, 3=Snowdrift
      if (ix0 > 315 && iy1 < 215) return 2;
      if (py > 395) return 3;
      if (isWhiteGray && hsv.v > 0.72) return 1;
      return 0;
    }
    case 13: { // Yule Goat: 0=Golden Straw Head, 1=Frost-White Horns, 2=Warm Amber Ears & Beard
      if (py < 175) return 1;
      if (py > 375 || px < 165 || px > 347) return 2;
      return 0;
    }
    case 15: { // Gjallarhorn: 0=Burnished Gold Horn, 1=Glowing Cyan Knotwork Band, 2=Silver-White Eagle Finial
      if (px > 335 && py < 260) return 2;
      if (px >= 195 && px <= 355 && py >= 220 && py <= 370 && pCount < 6000) return 1;
      return 0;
    }
    case 17: { // Huginn & Muninn: 0=Royal Blue Bodies, 1=Cyan Wing Feathers, 2=Golden Beaks, 3=Warm Brown Tree Branch (ENTIRE branch!)
      // Middle branch island (x=[199..326], y=[320..421]) + lower branch segments under talons
      if ((ix0 >= 188 && ix1 <= 338 && iy0 >= 305) || (py > 318 && px > 142 && px < 368)) return 3;
      if (py < 165 && px > 208 && px < 304) return 2;
      if (py > 185 && py < 355 && (px < 165 || px > 347)) return 1;
      return 0;
    }
    case 21: { // Flaming Sword: 0=Silver-White Blade, 1=Crimson Outer Fire, 2=Blazing Orange Fire, 3=Bright Inner Fire, 4=Radiant Gold Hilt
      if (isRed) return 1;
      if (isYellow || hsv.v > 0.86) return 3;
      return 2;
    }
    case 22: { // Freyja's Falcon: 0=Vibrant Blue Feathers, 1=Cyan Wing Trim, 2=Crimson Feathers, 3=Radiant Gold, 4=Crisp White Throat
      if (isRed) return 2;
      if ((isWhiteGray && hsv.v > 0.65) || (hsv.s < 0.38 && hsv.v > 0.76 && py > 188 && py < 232 && px > 224 && px < 288)) return 4;
      if (isCyan) return 1;
      if (isBlue) return 0;
      return 3;
    }
    case 23: { // Yule Bell: 0=Gleaming Golden Bell, 1=Crimson Ribbon Bow, 2=Evergreen Pine Sprig
      if (isGreen) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 24: { // Yule Stocking: 0=Festive Crimson, 1=Frost-White Cuff, 2=Golden Heel/Toe/Trim, 3=Evergreen Pine Sprig
      if (isGreen) return 3;
      if (isWhiteGray && hsv.v > 0.65) return 1;
      if (isRed) return 0;
      return 2;
    }
    case 25: { // Yule Sun Wheel: 0=Blazing Solstice Gold, 1=Crimson Solar Cross
      if (isRed) return 1;
      return 0;
    }
    case 26: { // Evergreen Wreath: 0=Lush Pine Boughs, 1=Crimson Ribbon Bow, 2=Twinkling Gold Stars
      if (isRed) return 1;
      if (isGreen) return 0;
      return 2;
    }
    case 27: { // Solstice Lantern: 0=Warm Gold Frame, 1=Red-Orange Outer Flame, 2=Bright Yellow Flame Core
      if (isRed) return 1;
      if (px > 205 && px < 307 && py > 235 && py < 365 && (isYellow || hsv.v > 0.80)) return 2;
      return 0;
    }
    case 28: { // Yule Tree: 0=Lush Evergreen Pine, 1=Radiant Gold Crown Star
      if (iy1 < 170 || !isGreen) return 1;
      return 0;
    }
    case 30: { // NEW Mother's Night (Modraniht): 0=Warm Crimson Cloak, 1=Golden Skin (Mother & Baby), 2=Pure Cream-White Swaddling Cloth
      if (isRed) return 0;
      if (hsv.s < 0.32 && hsv.v > 0.72) return 2;
      return 1;
    }
    case 34: { // Yule Hunting Horn: 0=Gleaming Gold Horn, 1=Crimson Bow Ribbon, 2=Evergreen Pine Bough
      if (isGreen) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 35: { // Finale (Rustic Celtic "MERRY YULE"): 0=Frost White, 1=Solstice Gold, 2=Festive Crimson, 3=Aurora Cyan Sparkles, 4=Evergreen Celtic Vine
      if (isCyan) return 3;
      if (isGreen) return 4;
      if (py < 100) return 1;
      if (py < 240) return (normY < 0.34) ? 0 : 1;
      return (py < 355) ? 1 : 2;
    }
    default:
      return 0;
  }
}

export function loadTileImage(filename) {
  return new Promise((resolve) => {
    const numMatch = String(filename).match(/\d+/);
    const tileNum = numMatch ? parseInt(numMatch[0], 10) : 0;

    if (tileNum === 35 || String(filename).toLowerCase().includes("merry")) {
      resolve(createMerryYuleCanvas());
      return;
    }

    const candidates = [
      `./yule-tile${tileNum}.png`,
      `${ASSET_BASE_URL}yule-tile${tileNum}.png`,
      `./tile${tileNum}.png`,
      `${ASSET_BASE_URL}tile${tileNum}.png`
    ];

    let idx = 0;
    function tryNext() {
      if (idx >= candidates.length) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => { idx++; tryNext(); };
      img.src = candidates[idx];
    }
    tryNext();
  });
}

export const SHAPE_PAGES = [
  TILE_ORDER.map((tileNum) => {
    const filename = tileNum === 35 ? "merry-yule" : `yule-tile${tileNum}.png`;
    return {
      id: tileNum === 35 ? "yuleMerryYule" : `yuleTile${tileNum}`,
      tileNum,
      filename,
      gen: async (out, n, swatchOut) => {
        const img = await loadTileImage(filename);
        if (img) {
          sampleImageToDrones(img, out, n, swatchOut, 0.048, 16, tileNum);
        } else {
          generateProceduralShape(tileNum, out, n, swatchOut, 16);
        }
      }
    };
  })
];

export function findShapeById(id) {
  for (const page of SHAPE_PAGES) {
    for (const shape of page) {
      if (shape.id === id) return shape;
    }
  }
  return SHAPE_PAGES[0][0];
}
