import * as THREE from "three";

export const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const ASSET_BASE_URL = "https://lkncoder.github.io/yule-drone-show/";

// 35 Formations in a 6-Act Yule Narrative Sequence (All 34 Tiles + "MERRY YULE" Finale Text)
export const TILE_ORDER = [
  // Act I: The Deep Winter & Norse Cosmos
  1, 5, 16, 2, 6, 7,
  // Act II: Beasts of the Longest Night
  12, 18, 11, 17, 22, 20,
  // Act III: The Wild Hunt & Yule Warriors
  4, 31, 34, 15, 21, 19,
  // Act IV: Modraniht & The Warm Hearth
  27, 30, 9, 10, 33, 13, 29,
  // Act V: Evergreen Traditions & Festive Joys
  28, 26, 23, 24, 32, 3,
  // Act VI: Return of the Sun & Yule Blessing
  14, 25, 8, 35
];

// Tiles whose large single/few islands contain rich internal multi-color artwork
const INTERNAL_CONTOUR_TILES = new Set([9, 10, 12, 20, 21, 22, 23, 24, 27, 29, 30, 31, 33, 34]);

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

// Sample the brightest / highest-chroma foreground pixel in a small 5x5 patch so edge anti-aliasing
// against the black tile background does not muddy or shift semantic hues.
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

// Render bold, crisp "MERRY YULE" finale typography with flanking 4-point solstice stars onto a 512x512 canvas
export function createMerryYuleCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 512, 512);

  // Helper for crisp 4-point solstice stars flanking the text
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

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Top line: MERRY
  ctx.font = "900 112px 'Arial Black', 'Impact', 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("MERRY", 256, 178, 456);

  // Subtle decorative solstice bar / diamond divider
  drawSolsticeStar(256, 254, 20, 6, "#00e5ff");
  ctx.fillStyle = "#00e676";
  ctx.fillRect(108, 250, 112, 8);
  ctx.fillRect(292, 250, 112, 8);

  // Bottom line: YULE (extra bold & commanding)
  ctx.font = "900 132px 'Arial Black', 'Impact', 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = "#ffd600";
  ctx.fillText("YULE", 256, 344, 380);

  // Flanking solstice stars
  drawSolsticeStar(54, 336, 26, 8, "#00e5ff");
  drawSolsticeStar(458, 336, 26, 8, "#00e5ff");
  drawSolsticeStar(256, 76, 22, 7, "#ffd600");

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

  // Slightly wider scale for "MERRY YULE" banner so the text commands the sky
  const targetWorldSpan = (tileNum === 35) ? 21.5 : 18.2;
  const autoScale = targetWorldSpan / maxSpan;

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
        // Detect sharp internal ink/color boundaries inside large multi-color illustrations
        const idx0 = (p.y * 512 + p.x) * 4;
        const idxX = (p.y * 512 + (p.x + 2)) * 4;
        const idxY = ((p.y + 2) * 512 + p.x) * 4;
        const dX = Math.abs(imgData[idx0] - imgData[idxX]) + Math.abs(imgData[idx0 + 1] - imgData[idxX + 1]) + Math.abs(imgData[idx0 + 2] - imgData[idxX + 2]);
        const dY = Math.abs(imgData[idx0] - imgData[idxY]) + Math.abs(imgData[idx0 + 1] - imgData[idxY + 1]) + Math.abs(imgData[idx0 + 2] - imgData[idxY + 2]);
        if (dX > 95 || dY > 95) {
          internalEdges.push(p);
        }
      }
    }

    const allLoops = traceAllBoundaryLoops(edge);
    let totalLoopLen = 0;
    for (const loop of allLoops) totalLoopLen += loop.length;

    let weight = totalLoopLen * 2.2 + Math.sqrt(islandPixels.length) * 4.0;

    // Fine-tuned per-tile island boosts for small iconic features
    if (tileNum === 8 && islandPixels.length < 1800) {
      weight *= 1.55; // Solar spiral outer rays
    } else if (tileNum === 9 && raw.y1 < 245) {
      weight *= 2.35; // Yule log candle flame
    } else if (tileNum === 12 && raw.x0 > 315 && raw.y1 < 215) {
      weight *= 2.50; // North Star above howling winter wolf
    } else if (tileNum === 16 && raw.y1 < 185 && islandPixels.length < 3000) {
      weight *= 1.55; // Runes carved on Mimir's Well rim
    } else if (tileNum === 28 && raw.y1 < 170) {
      weight *= 1.90; // Yule Tree radiant crown star
    } else if (tileNum === 31 && islandPixels.length < 2200) {
      weight *= 1.75; // Twinkling stars around the Wild Hunt
    } else if (tileNum === 35 && islandPixels.length < 2500) {
      weight *= 1.35; // Solstice stars flanking "MERRY YULE"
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

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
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

    let edgeRatio = 0.74;
    if (tileNum === 35) edgeRatio = 0.84;
    else if (hasInternal) edgeRatio = 0.56;

    const edgeCount = Math.min(Math.round(isl.totalLoopLen * 1.5), Math.round(islDroneCount * edgeRatio));
    let islPlaced = 0;

    // 1. Equidistant silhouette boundary loops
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

    // 2. Internal color-contour edges (preserves sword inside flames, holly/bow on Yule log, apples in bowl, etc.)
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

    // 3. Stratified interior fill (golden-ratio low-discrepancy stride prevents scanline banding)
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

// Island-aware, HSV-enhanced semantic color swatch assignment for all 35 Yule formations
export function getSemanticSwatch(px, py, tileNum, minY = 0, maxY = 512, minX = 0, maxX = 512, isl = null, loopIdx = 0, rgb = null) {
  const normY = (py - minY) / Math.max(1, maxY - minY);
  const normX = (px - minX) / Math.max(1, maxX - minX);
  const pCount = isl ? isl.pixelCount : 5000;
  const ix0 = isl ? isl.x0 : minX;
  const ix1 = isl ? isl.x1 : maxX;
  const iy0 = isl ? isl.y0 : minY;
  const iy1 = isl ? isl.y1 : maxY;
  const rDist = Math.hypot(px - 256, py - 256);

  const hsv = rgb ? rgbToHsv(rgb[0], rgb[1], rgb[2]) : { h: 35, s: 0.5, v: 0.7 };
  const hd = hsv.h;
  const isRed = hsv.s > 0.25 && (hd < 17 || hd >= 338);
  const isGreen = hsv.s > 0.22 && hd >= 75 && hd < 168;
  const isCyan = hsv.s > 0.18 && hd >= 168 && hd < 212;
  const isBlue = hsv.s > 0.18 && hd >= 212 && hd < 265;
  const isYellow = hsv.s > 0.25 && hd >= 40 && hd < 75;
  const isWhiteGray = hsv.s <= 0.22;

  switch (tileNum) {
    case 1: { // World Tree Mandala: 0=Gold Outer Ring, 1=Aurora Teal Sky, 2=Warm Amber Tree, 3=Emerald Canopy
      if (isCyan || isBlue) return 1;
      if (rDist > 142) return 0;
      if (py < 235) return 3;
      return 2;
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
    case 4: { // Sleipnir over Knotwork: 0=Frost-White Steed, 1=Ice-Blue Mane/Legs, 2=Radiant Gold Knotwork
      if (py > 278 && px > 125 && px < 395) return 2;
      if (iy0 > 260 && pCount < 10000) return 2;
      if (py < 185 && px > 250) return 1;
      return 0;
    }
    case 5: { // Yggdrasil with Eagle & Roots: 0=Golden Eagle, 1=Evergreen Leaves, 2=Oak Trunk, 3=Frost-Cyan Roots & Serpent
      if (py < 232 && px > 170 && px < 342) return 0;
      if (py > 342) return 3;
      if (py < 295 && (px < 210 || px > 302)) return 1;
      return 2;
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
    case 9: { // Yule Log: 0=Warm Oak Log, 1=Evergreen Holly, 2=Crimson Berries, 3=Flickering Flame, 4=Golden Ribbon
      if (iy1 < 245 || (py < 238 && px > 330)) return 3;
      if (isGreen) return 1;
      if (isRed) return 2;
      if (isYellow || (hd >= 32 && hsv.v > 0.62 && py > 205 && px > 155 && px < 360)) return 4;
      return 0;
    }
    case 10: { // Wassail Bowl: 0=Burnished Bronze Bowl, 1=Glowing Cider Gold, 2=Crimson Apples, 3=Gleaming Ladle
      if (isRed) return 2;
      if (px > 300 && py < 245) return 3;
      if (py < 252 && px > 115 && px < 395) return 1;
      return 0;
    }
    case 11: { // Jormungandr Serpent: 0=Aurora Emerald Scales, 1=Arctic Cyan Inner Rim, 2=Golden Head & Fangs
      if (py < 168 && px > 165 && px < 345) return 2;
      if (rDist < 126) return 1;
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
    case 14: { // Endless Solstice Knot: 0=Aurora Cyan Strands, 1=Solstice Gold Strands
      const diag = Math.abs((px - 256) - (py - 256));
      const anti = Math.abs((px - 256) + (py - 256));
      return (diag < 68 || anti < 68) ? 1 : 0;
    }
    case 15: { // Gjallarhorn: 0=Burnished Gold Horn, 1=Glowing Cyan Knotwork Band, 2=Silver-White Eagle Finial
      if (px > 335 && py < 260) return 2;
      if (px >= 195 && px <= 355 && py >= 220 && py <= 370 && pCount < 6000) return 1;
      return 0;
    }
    case 16: { // Mimir's Well: 0=Aqua Water, 1=Luminous Pale Gold Mimir, 2=Stone & Roots, 3=Glowing Rim Runes
      if (isCyan || isBlue) return 0;
      if (px > 210 && px < 305 && py > 152 && py < 245) return 1;
      if (py < 145) return 3;
      return 2;
    }
    case 17: { // Huginn & Muninn: 0=Royal Blue Bodies, 1=Cyan Wing Feathers, 2=Golden Beaks, 3=Oak Branch
      if (py > 350 && px > 135 && px < 375) return 3;
      if (py < 165 && px > 212 && px < 300) return 2;
      if (py > 185 && py < 355 && (px < 165 || px > 347)) return 1;
      return 0;
    }
    case 18: { // Fenrir Unbound: 0=Frost-Silver Fur, 1=Midnight Blue Mane, 2=Glowing Ice Fangs & Eye, 3=Fiery Chains
      if (py > 345 && px < 300) return 3;
      if (isCyan || isWhiteGray || (px < 205 && py > 185 && py < 295 && hsv.v > 0.55)) return 2;
      if (px > 280) return 1;
      return 0;
    }
    case 19: { // Gullinbursti Golden Boar: 0=Radiant Golden Bristles, 1=Warm Amber Face, 2=Ivory Tusks, 3=Cyan Eyes & Hooves
      if (isCyan || isBlue || py > 405) return 3;
      if (py > 270 && py < 355 && ((px > 160 && px < 228) || (px > 284 && px < 352)) && pCount < 6000) return 2;
      if (rDist > 128 || py < 155) return 0;
      return 1;
    }
    case 20: { // Valkyrie Winged Helm: 0=Norse Gold, 1=Cobalt Steel, 2=Luminous White Wing Tips, 3=Cyan Wing Feathers, 4=Ruby Jewel
      if (isRed) return 4;
      if (isWhiteGray && hsv.v > 0.65) return 2;
      if (isCyan) return 3;
      if (isBlue) return 1;
      return 0;
    }
    case 21: { // Flaming Sword: 0=Gleaming Gold Blade, 1=Crimson Outer Fire, 2=Blazing Orange Fire, 3=White-Hot Flame, 4=Burnished Hilt
      if (py >= 362 && Math.abs(px - 256) < 75) return 4;
      if (Math.abs(px - 256) < 34 && py > 105 && py < 368 && (isYellow || hsv.v > 0.78)) return 0;
      if (isRed) return 1;
      if (isYellow || hsv.v > 0.86) return 3;
      return 2;
    }
    case 22: { // Freyja's Falcon: 0=Royal Blue Feathers, 1=Cyan Wing Trim, 2=Crimson Feathers, 3=Radiant Gold, 4=White Face
      if (isRed) return 2;
      if (isWhiteGray && hsv.v > 0.65) return 4;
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
    case 29: { // Yule Mask: 0=Solstice Gold, 1=Crimson Mask & Ribbons, 2=Evergreen Pine Sprigs
      if (isGreen) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 30: { // Mother's Night (Modraniht): 0=Crimson Cloak, 1=Golden Skin/Child, 2=Candle & Halo, 3=Twinkling Stars
      if (py < 195 && (px < 135 || px > 305) && !isRed) return 3;
      if (px > 268 && py > 180 && py < 335 && !isRed) return 2;
      if (isRed) return 0;
      return 1;
    }
    case 31: { // The Wild Hunt: 0=Gold Rider & Steed, 1=Crimson Saddle, 2=Motionless Crescent Moon & Stars
      if (isRed) return 1;
      if (isYellow || (px < 245 && py < 290 && hsv.v > 0.78) || (pCount < 2200 && py < 280)) return 2;
      return 0;
    }
    case 32: { // Yule Straw Star: 0=Radiant Golden Straw, 1=Crimson Thread Bindings, 2=Evergreen Pine Twigs
      if (isGreen) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 33: { // Yule Cornucopia: 0=Woven Golden Horn, 1=Crimson Ribbon & Apples, 2=Evergreen Pine, 3=Harvest Wheat & Citrus
      if (isGreen) return 2;
      if (isRed) return 1;
      if (px > 265 && py < 340 && hsv.v > 0.72) return 3;
      return 0;
    }
    case 34: { // Yule Hunting Horn: 0=Gleaming Gold Horn, 1=Crimson Bow Ribbon, 2=Evergreen Pine Bough
      if (isGreen) return 2;
      if (isRed) return 1;
      return 0;
    }
    case 35: { // Finale ("MERRY YULE"): 0=Frost White, 1=Solstice Gold, 2=Festive Crimson, 3=Aurora Cyan Stars, 4=Evergreen Bar
      if (isCyan) return 3;
      if (isGreen) return 4;
      if (py < 110) return 1;
      if (py < 240) return (normY < 0.30) ? 0 : 1;
      return (py < 345) ? 1 : 2;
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
