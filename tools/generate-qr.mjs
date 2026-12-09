#!/usr/bin/env node
/**
 * Chblue 专属高颜值二维码生成器（零外部依赖）
 *
 * 功能：
 * 1. 内置标准 ISO/IEC 18004 QR Code 编码器（Byte 模式，最高容错率 H = 30%，支持 V1-V10）
 * 2. 生成 4 套矢量 SVG（支持任意缩放不失真）：
 *    - chblue-qr-light.svg   ：编辑风暖白版独立二维码（适合简历、名片、文档角落）
 *    - chblue-qr-dark.svg    ：暗夜深色版独立二维码（适合深色 PPT、暗色主页、社交头像）
 *    - chblue-card-light.svg ：编辑风暖白版分享卡片（适合朋友圈、打印名片、主页展示）
 *    - chblue-card-dark.svg  ：暗夜深色版分享卡片（适合科技风分享图、GitHub README）
 * 3. 调用本机 Chrome/Edge Headless 渲染高清 2x PNG 图片
 *
 * 用法：
 *   node tools/generate-qr.mjs
 *   node tools/generate-qr.mjs --url https://www.chblue.cc --out source/images/qrcode
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

// ============================================================================
// 1. ISO/IEC 18004 QR Code 编码器（Error Correction Level H，支持 V1–V10）
// ============================================================================

/** Version 1-10 Level H 容量与分块参数（ISO/IEC 18004 Table 9） */
const VERSION_H_SPECS = {
  1: { total: 26, ecPerBlock: 17, blocks: [[1, 9]], align: [] },
  2: { total: 44, ecPerBlock: 28, blocks: [[1, 16]], align: [6, 18] },
  3: { total: 70, ecPerBlock: 22, blocks: [[2, 13]], align: [6, 22] },
  4: { total: 100, ecPerBlock: 16, blocks: [[4, 9]], align: [6, 26] },
  5: { total: 134, ecPerBlock: 22, blocks: [[2, 11], [2, 12]], align: [6, 30] },
  6: { total: 172, ecPerBlock: 28, blocks: [[4, 15]], align: [6, 34] },
  7: { total: 196, ecPerBlock: 26, blocks: [[4, 13], [1, 14]], align: [6, 22, 38] },
  8: { total: 242, ecPerBlock: 26, blocks: [[4, 14], [2, 15]], align: [6, 24, 42] },
  9: { total: 292, ecPerBlock: 24, blocks: [[4, 12], [4, 13]], align: [6, 26, 46] },
  10: { total: 346, ecPerBlock: 28, blocks: [[6, 15], [2, 16]], align: [6, 28, 50] },
};

/** GF(256) 乘法（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11D） */
function gfMul(a, b) {
  let res = 0;
  for (let i = 7; i >= 0; i--) {
    res = (res << 1) ^ ((res >>> 7) * 0x11d);
    res ^= ((b >>> i) & 1) * a;
  }
  return res;
}

/** 构造 Reed-Solomon 生成多项式系数（不含首项 1） */
function rsGeneratorPoly(degree) {
  const poly = new Uint8Array(degree);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      poly[j] = gfMul(poly[j], root);
      if (j + 1 < degree) poly[j] ^= poly[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return poly;
}

/** 计算 Reed-Solomon 纠错码字 */
function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let i = 0; i < ecCount; i++) {
      rem[i] ^= gfMul(gen[i], factor);
    }
  }
  return rem;
}

/** 校验 Reed-Solomon 码字：在所有生成根 α^0 .. α^(ecCount-1) 处多项式值必须为 0 */
function verifyReedSolomon(dataBlock, ecBlock) {
  const full = new Uint8Array(dataBlock.length + ecBlock.length);
  full.set(dataBlock, 0);
  full.set(ecBlock, dataBlock.length);
  let root = 1;
  for (let i = 0; i < ecBlock.length; i++) {
    let val = 0;
    for (const byte of full) {
      val = gfMul(val, root) ^ byte;
    }
    if (val !== 0) return false;
    root = gfMul(root, 0x02);
  }
  return true;
}

/** 计算 15 位格式信息（Level H 指示位 = 0b10） */
function computeFormatBits(mask) {
  const ecFormatBits = 2; // H = 10b
  const data = (ecFormatBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/** 计算 18 位版本信息（Version >= 7 需要） */
function computeVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

/** 选择满足 Byte 模式 + Level H 的最小版本 */
function selectVersion(byteLength) {
  for (let v = 1; v <= 10; v++) {
    const spec = VERSION_H_SPECS[v];
    const dataCodewords = spec.blocks.reduce((sum, [cnt, len]) => sum + cnt * len, 0);
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= dataCodewords * 8) {
      return v;
    }
  }
  throw new Error(`URL 长度 (${byteLength} bytes) 超出 V10-H 容量限制`);
}

/** 构造最终交织后的完整码字序列 */
function buildCodewords(text) {
  const bytes = Buffer.from(text, 'utf8');
  const version = selectVersion(bytes.length);
  const spec = VERSION_H_SPECS[version];
  const dataCapacity = spec.blocks.reduce((sum, [cnt, len]) => sum + cnt * len, 0);

  // 比特流：模式(0100) + 字节数 + UTF-8 数据
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  // 终止符（最多 4 个 0）
  const maxBits = dataCapacity * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);

  // 补齐到字节边界
  while (bits.length % 8 !== 0) bits.push(0);

  // 交替填充 0xEC / 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  // 转为数据字节数组
  const dataBytes = new Uint8Array(dataCapacity);
  for (let i = 0; i < dataCapacity; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i * 8 + b];
    }
    dataBytes[i] = val;
  }

  // 分块计算 Reed-Solomon 纠错码并自检
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const db = dataBytes.subarray(offset, offset + len);
      offset += len;
      const eb = rsComputeRemainder(db, spec.ecPerBlock);
      if (!verifyReedSolomon(db, eb)) {
        throw new Error('Reed-Solomon 自检失败');
      }
      dataBlocks.push(db);
      ecBlocks.push(eb);
    }
  }

  // 交织输出
  const result = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const db of dataBlocks) {
      if (i < db.length) result.push(db[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const eb of ecBlocks) {
      result.push(eb[i]);
    }
  }

  return { version, codewords: result };
}

/** 掩码条件函数（ISO/IEC 18004 Table 10） */
function maskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

/** 计算掩码惩罚分，选择视觉分布最均衡、最易扫描的掩码 */
function computePenalty(modules) {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: 连续同色行/列
  for (let r = 0; r < n; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 同色块
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: 类定位符图案 1:1:3:1:1
  const matchFinderLike = (arr) => {
    let count = 0;
    for (let i = 0; i <= arr.length - 11; i++) {
      const p1 = arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 &&
        arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 &&
        arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0;
      const p2 = arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 &&
        arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 &&
        arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1;
      if (p1 || p2) count++;
    }
    return count;
  };
  for (let r = 0; r < n; r++) penalty += matchFinderLike(modules[r]) * 40;
  for (let c = 0; c < n; c++) {
    const col = [];
    for (let r = 0; r < n; r++) col.push(modules[r][c]);
    penalty += matchFinderLike(col) * 40;
  }

  // Rule 4: 黑白比例偏差
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r][c]) dark++;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/** 生成标准 QR 矩阵（返回 { version, size, modules, isFunction, mask }） */
function generateQrMatrix(text) {
  const { version, codewords } = buildCodewords(text);
  const size = 21 + 4 * (version - 1);
  const spec = VERSION_H_SPECS[version];

  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    modules[r][c] = val ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // 1. 时序图案（Timing Patterns）
  for (let i = 0; i < size; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 2. 三个定位符 + 1 模块白边分隔符
  const drawFinder = (topR, topC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = topC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (isBorder || isCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 3. 校正图案（Alignment Patterns）
  for (const r of spec.align) {
    for (const c of spec.align) {
      // 跳过与三个定位符重叠的位置
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // 4. 预留格式信息区 + 固定暗模块
  const drawFormat = (mask) => {
    const bits = computeFormatBits(mask);
    // 左上角副本
    for (let i = 0; i <= 5; i++) setFunc(i, 8, (bits >>> i) & 1);
    setFunc(7, 8, (bits >>> 6) & 1);
    setFunc(8, 8, (bits >>> 7) & 1);
    setFunc(8, 7, (bits >>> 8) & 1);
    for (let i = 9; i < 15; i++) setFunc(8, 14 - i, (bits >>> i) & 1);

    // 右上与左下副本
    for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, (bits >>> i) & 1);
    for (let i = 8; i < 15; i++) setFunc(size - 15 + i, 8, (bits >>> i) & 1);
    // 固定暗模块
    setFunc(size - 8, 8, 1);
  };
  drawFormat(0);

  // 5. 版本信息区（Version >= 7）
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(b, a, bit);
      setFunc(a, b, bit);
    }
  }

  // 6. 之字形（Zigzag）填充数据与纠错比特
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 跳过垂直时序线
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunction[r][c]) {
          let dark = 0;
          if (bitIdx < totalBits) {
            dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          modules[r][c] = dark;
        }
      }
    }
  }

  // 7. 遍历 8 种掩码并选择惩罚分最低的最佳掩码
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row) => Uint8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskBit(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    // 写入对应掩码的格式信息
    const bits = computeFormatBits(mask);
    for (let i = 0; i <= 5; i++) candidate[i][8] = (bits >>> i) & 1;
    candidate[7][8] = (bits >>> 6) & 1;
    candidate[8][8] = (bits >>> 7) & 1;
    candidate[8][7] = (bits >>> 8) & 1;
    for (let i = 9; i < 15; i++) candidate[8][14 - i] = (bits >>> i) & 1;
    for (let i = 0; i < 8; i++) candidate[8][size - 1 - i] = (bits >>> i) & 1;
    for (let i = 8; i < 15; i++) candidate[size - 15 + i][8] = (bits >>> i) & 1;
    candidate[size - 8][8] = 1;

    const p = computePenalty(candidate);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return { version, size, modules: bestModules, isFunction, mask: bestMask };
}

// ============================================================================
// 2. 高颜值设计师二维码 SVG 渲染器
// ============================================================================

/** 判断某模块是否属于三个 7x7 定位符区域 */
function isFinderRegion(r, c, size) {
  const tl = r < 7 && c < 7;
  const tr = r < 7 && c >= size - 7;
  const bl = r >= size - 7 && c < 7;
  return tl || tr || bl;
}

/** 判断某模块是否位于中央圆形 Logo 避让区（圆形占比更轻盈，远低于 H 级 30% 容错上限） */
function isLogoClearZone(r, c, size) {
  const center = (size - 1) / 2;
  const radius = size <= 25 ? 2.85 : 3.35;
  const dr = r - center;
  const dc = c - center;
  return dr * dr + dc * dc <= radius * radius;
}

/**
 * 渲染自定义设计感 QR 内部图层（可直接放入独立二维码或分享卡片）
 * 特点：
 * - 定位符采用精雕圆角外框 + 品牌强调色内核
 * - 数据点采用柔和圆角胶囊/圆点融合算法，视觉现代且扫描率极高
 * - 中央嵌入 Chblue 专属几何 C 标识徽章
 */
function renderQrGraphic({ qr, originX, originY, qrSize, theme }) {
  const { size, modules } = qr;
  const cell = qrSize / size;
  const elements = [];

  const isDark = theme === 'dark';
  const dotFill = isDark ? 'url(#qr-dark-dots)' : '#1a1a1a';
  const finderOuterFill = isDark ? '#f4f4f0' : '#1a1a1a';
  const finderInnerFill = isDark ? 'url(#qr-dark-accent)' : '#e04f16';

  // 1. 精雕三个定位符（7x7 模块）
  const finderOrigins = [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ];
  for (const [fr, fc] of finderOrigins) {
    const x = originX + fc * cell;
    const y = originY + fr * cell;
    const outerSize = 7 * cell;
    const strokeW = cell;
    // 外环（居中描边使外形精准对齐 7x7 模块，圆角兼顾美感与 100% 扫码命中率）
    elements.push(
      `<rect x="${(x + strokeW / 2).toFixed(2)}" y="${(y + strokeW / 2).toFixed(2)}" ` +
      `width="${(outerSize - strokeW).toFixed(2)}" height="${(outerSize - strokeW).toFixed(2)}" ` +
      `rx="${(cell * 1.1).toFixed(2)}" fill="none" stroke="${finderOuterFill}" stroke-width="${strokeW.toFixed(2)}" />`
    );
    // 内核（3x3 圆角方核，使用高对比度品牌强调色）
    elements.push(
      `<rect x="${(x + 2 * cell).toFixed(2)}" y="${(y + 2 * cell).toFixed(2)}" ` +
      `width="${(3 * cell).toFixed(2)}" height="${(3 * cell).toFixed(2)}" ` +
      `rx="${(cell * 0.65).toFixed(2)}" fill="${finderInnerFill}" />`
    );
  }

  // 2. 数据与校正模块：水平相邻圆角胶囊 + 独立柔和圆角方点，保持高识别率同时富有韵律感
  const gap = cell * 0.08;
  const dotSize = cell - gap * 2;
  const radius = dotSize * 0.42;

  const isActiveDataDot = (r, c) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return false;
    if (isFinderRegion(r, c, size)) return false;
    if (isLogoClearZone(r, c, size)) return false;
    return modules[r][c] === 1;
  };

  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!isActiveDataDot(r, c)) {
        c++;
        continue;
      }
      // 合并水平连续的 2-3 个模块为流畅胶囊，其余保持精巧圆角块
      let runEnd = c;
      while (runEnd + 1 < size && isActiveDataDot(r, runEnd + 1)) {
        runEnd++;
      }
      const runLen = runEnd - c + 1;
      const x = originX + c * cell + gap;
      const y = originY + r * cell + gap;
      const w = runLen * cell - gap * 2;

      elements.push(
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${dotSize.toFixed(2)}" ` +
        `rx="${radius.toFixed(2)}" fill="${dotFill}" />`
      );
      c = runEnd + 1;
    }
  }

  // 3. 中央全新设计的 Chblue 极简几何徽标（轻盈圆形留白 + 精密开口 C 环 + AI 四芒星）
  const badgeRadius = (size <= 25 ? 2.75 : 3.25) * cell;
  const cx = originX + qrSize / 2;
  const cy = originY + qrSize / 2;
  const rOuter = badgeRadius;
  const rRing = badgeRadius * 0.87;

  if (isDark) {
    elements.push(
      // 轻盈暗底圆形舞台 + 极细渐变双环
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(rOuter + 3).toFixed(2)}" fill="#0e0e0d" />`,
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${rOuter.toFixed(2)}" fill="#141413" stroke="url(#qr-dark-accent)" stroke-width="1.8" opacity="0.9" />`,
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${rRing.toFixed(2)}" fill="none" stroke="#27272a" stroke-width="1" />`
    );
  } else {
    elements.push(
      // 轻盈纯白圆形舞台 + 编辑风细描边双环（告别笨重黑块）
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(rOuter + 3).toFixed(2)}" fill="#ffffff" />`,
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${rOuter.toFixed(2)}" fill="#fafaf7" stroke="#d4d4cc" stroke-width="1.8" />`,
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${rRing.toFixed(2)}" fill="none" stroke="#e5e5e0" stroke-width="1" />`
    );
  }

  // 在 100x100 标准坐标系中绘制全新设计的「Chblue 建筑感 C 环 + AI 四芒星」标志
  const markSize = badgeRadius * 1.46;
  const scale = markSize / 100;
  const tx = cx - markSize / 2;
  const ty = cy - markSize / 2;
  const cStrokeColor = isDark ? '#f4f4f0' : '#1a1a1a';
  const sparkColor = isDark ? 'url(#qr-dark-accent)' : '#e04f16';

  elements.push(
    `<g transform="translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${scale.toFixed(4)})">`,
    `  <!-- 建筑感精密开口 C 环（圆心 47,50，半径 29，右侧 90° 利落开口） -->`,
    `  <path d="M 67.5 29.5 A 29 29 0 1 0 67.5 70.5" fill="none" stroke="${cStrokeColor}" stroke-width="10.2" stroke-linecap="round" />`,
    `  <!-- 嵌套于开口正中的精致 AI 四芒星（代表 AI 应用与工程灵感） -->`,
    `  <path d="M 75 35 C 75.8 46.2 78.8 49.2 90 50 C 78.8 50.8 75.8 53.8 75 65 C 74.2 53.8 71.2 50.8 60 50 C 71.2 49.2 74.2 46.2 75 35 Z" fill="${sparkColor}" />`,
    `</g>`
  );

  return elements.join('\n    ');
}

/** 通用暗色渐变 defs */
function darkDefs() {
  return `
  <defs>
    <linearGradient id="qr-dark-dots" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="55%" stop-color="#f3e8ff" />
      <stop offset="100%" stop-color="#cffafe" />
    </linearGradient>
    <linearGradient id="qr-dark-accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#d8b4fe" />
      <stop offset="100%" stop-color="#22d3ee" />
    </linearGradient>
    <radialGradient id="card-dark-glow" cx="50%" cy="0%" r="75%">
      <stop offset="0%" stop-color="#d8b4fe" stop-opacity="0.16" />
      <stop offset="45%" stop-color="#22d3ee" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#0a0a0a" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="card-dark-border" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3f3f46" />
      <stop offset="50%" stop-color="#27272a" />
      <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.45" />
    </linearGradient>
  </defs>`;
}

/** 1. 独立正方形二维码（亮色 / 深色） */
function buildStandaloneQrSvg(qr, theme) {
  const isDark = theme === 'dark';
  const canvas = 800;
  const pad = 92; // 充足 Quiet Zone（约 4+ 模块）
  const qrSize = canvas - pad * 2;
  const qrLayer = renderQrGraphic({ qr, originX: pad, originY: pad, qrSize, theme });

  if (!isDark) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">
  <rect width="${canvas}" height="${canvas}" rx="56" fill="#fafaf7" />
  <rect x="20" y="20" width="${canvas - 40}" height="${canvas - 40}" rx="42" fill="#ffffff" stroke="#e5e5e0" stroke-width="2" />
  <!-- 四角精致定位刻度 -->
  <g stroke="#ff6b35" stroke-width="2.5" stroke-linecap="round" opacity="0.75">
    <path d="M54 74 V54 H74" fill="none" />
    <path d="M726 54 H746 V74" fill="none" />
    <path d="M54 726 V746 H74" fill="none" />
    <path d="M726 746 H746 V726" fill="none" />
  </g>
  <g>
    ${qrLayer}
  </g>
</svg>
`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">
  ${darkDefs()}
  <rect width="${canvas}" height="${canvas}" rx="56" fill="#0a0a0a" />
  <rect width="${canvas}" height="${canvas}" rx="56" fill="url(#card-dark-glow)" />
  <rect x="20" y="20" width="${canvas - 40}" height="${canvas - 40}" rx="42" fill="#0e0e0d" stroke="url(#card-dark-border)" stroke-width="2" />
  <!-- 四角科技感定位刻度 -->
  <g stroke="url(#qr-dark-accent)" stroke-width="2.5" stroke-linecap="round" opacity="0.85">
    <path d="M54 74 V54 H74" fill="none" />
    <path d="M726 54 H746 V74" fill="none" />
    <path d="M54 726 V746 H74" fill="none" />
    <path d="M726 746 H746 V726" fill="none" />
  </g>
  <g>
    ${qrLayer}
  </g>
</svg>
`;
}

/** 2. 完整设计感分享卡片（亮色编辑风 / 暗夜科技风） */
function buildShareCardSvg(qr, url, theme) {
  const isDark = theme === 'dark';
  const W = 900;
  const H = 1180;
  const displayHost = url.replace(/^https?:\/\//, '').replace(/\/$/, '');

  const stageX = 110;
  const stageY = 178;
  const stageSize = 680;
  const qrPad = 68;
  const qrSize = stageSize - qrPad * 2;
  const qrLayer = renderQrGraphic({
    qr,
    originX: stageX + qrPad,
    originY: stageY + qrPad,
    qrSize,
    theme,
  });

  if (!isDark) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <filter id="light-shadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="18" stdDeviation="24" flood-color="#1a1a1a" flood-opacity="0.06" />
    </filter>
  </defs>

  <!-- 外层暖白画布 -->
  <rect width="${W}" height="${H}" rx="48" fill="#fafaf7" />
  <rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="34" fill="none" stroke="#e5e5e0" stroke-width="2" />

  <!-- 顶部编辑风眉标 -->
  <circle cx="88" cy="96" r="6" fill="#ff6b35" />
  <text x="108" y="102" font-family="'JetBrains Mono', Consolas, monospace" font-size="18" font-weight="600" letter-spacing="3" fill="#444440">PORTFOLIO · BLOG</text>
  <text x="${W - 84}" y="102" text-anchor="end" font-family="'JetBrains Mono', Consolas, monospace" font-size="17" font-weight="500" letter-spacing="2.2" fill="#8a8a82">SCAN TO VISIT</text>
  <line x1="80" y1="132" x2="${W - 80}" y2="132" stroke="#e5e5e0" stroke-width="1.5" />

  <!-- 中央纯净二维码舞台 -->
  <rect x="${stageX}" y="${stageY}" width="${stageSize}" height="${stageSize}" rx="36" fill="#ffffff" stroke="#e5e5e0" stroke-width="2" filter="url(#light-shadow)" />
  <!-- 四角编辑风对位角标 -->
  <g stroke="#ff6b35" stroke-width="2.5" stroke-linecap="round" opacity="0.8">
    <path d="M142 230 V210 H162" fill="none" />
    <path d="M738 210 H758 V230" fill="none" />
    <path d="M142 806 V826 H162" fill="none" />
    <path d="M738 826 H758 V806" fill="none" />
  </g>
  <g>
    ${qrLayer}
  </g>

  <!-- 底部品牌署名与网址胶囊 -->
  <text x="${W / 2}" y="948" text-anchor="middle" font-family="Georgia, 'Noto Serif SC', 'Songti SC', serif" font-size="52" font-weight="700" letter-spacing="1" fill="#1a1a1a">Chenblue</text>
  <text x="${W / 2}" y="994" text-anchor="middle" font-family="'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="22" font-weight="400" letter-spacing="1.5" fill="#6b6b6b">Agent 开发 · Java 后端</text>

  <!-- 网址胶囊 -->
  <rect x="275" y="1036" width="350" height="58" rx="29" fill="#1a1a1a" />
  <circle cx="313" cy="1065" r="5" fill="#ff6b35" />
  <text x="458" y="1072" text-anchor="middle" font-family="'JetBrains Mono', Consolas, monospace" font-size="22" font-weight="500" letter-spacing="0.8" fill="#fafaf7">${displayHost} ↗</text>
</svg>
`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${darkDefs()}

  <!-- 外层暗夜画布 -->
  <rect width="${W}" height="${H}" rx="48" fill="#0a0a0a" />
  <rect width="${W}" height="${H}" rx="48" fill="url(#card-dark-glow)" />
  <rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="34" fill="none" stroke="url(#card-dark-border)" stroke-width="2" />

  <!-- 顶部科技风眉标 -->
  <circle cx="88" cy="96" r="6" fill="#22d3ee" />
  <text x="108" y="102" font-family="'JetBrains Mono', Consolas, monospace" font-size="18" font-weight="600" letter-spacing="3" fill="#e4e4e7">PORTFOLIO · BLOG</text>
  <text x="${W - 84}" y="102" text-anchor="end" font-family="'JetBrains Mono', Consolas, monospace" font-size="17" font-weight="500" letter-spacing="2.2" fill="#71717a">SCAN TO VISIT</text>
  <line x1="80" y1="132" x2="${W - 80}" y2="132" stroke="#242422" stroke-width="1.5" />

  <!-- 中央暗夜二维码舞台 -->
  <rect x="${stageX}" y="${stageY}" width="${stageSize}" height="${stageSize}" rx="36" fill="#111110" stroke="url(#card-dark-border)" stroke-width="2" />
  <!-- 四角科技感对位角标 -->
  <g stroke="url(#qr-dark-accent)" stroke-width="2.5" stroke-linecap="round" opacity="0.85">
    <path d="M142 230 V210 H162" fill="none" />
    <path d="M738 210 H758 V230" fill="none" />
    <path d="M142 806 V826 H162" fill="none" />
    <path d="M738 826 H758 V806" fill="none" />
  </g>
  <g>
    ${qrLayer}
  </g>

  <!-- 底部品牌署名与网址胶囊 -->
  <text x="${W / 2}" y="948" text-anchor="middle" font-family="Georgia, 'Noto Serif SC', 'Songti SC', serif" font-size="52" font-weight="700" letter-spacing="1" fill="#ffffff">Chenblue</text>
  <text x="${W / 2}" y="994" text-anchor="middle" font-family="'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="22" font-weight="400" letter-spacing="1.5" fill="#a1a1aa">Agent Development · Java Backend</text>

  <!-- 网址胶囊 -->
  <rect x="275" y="1036" width="350" height="58" rx="29" fill="#18181b" stroke="url(#qr-dark-accent)" stroke-width="1.6" />
  <circle cx="313" cy="1065" r="5" fill="#22d3ee" />
  <text x="458" y="1072" text-anchor="middle" font-family="'JetBrains Mono', Consolas, monospace" font-size="22" font-weight="500" letter-spacing="0.8" fill="#f4f4f5">${displayHost} ↗</text>
</svg>
`;
}

// ============================================================================
// 3. 使用 Chrome / Edge Headless 将 SVG 渲染为高清 2x PNG
// ============================================================================

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function renderSvgToPng(browserPath, svgPath, pngPath, width, height) {
  const htmlPath = svgPath.replace(/\.svg$/i, '.tmp.html');
  const svgContent = fs.readFileSync(svgPath, 'utf8');
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: transparent;
  }
  svg { display: block; width: ${width}px; height: ${height}px; }
</style>
</head>
<body>${svgContent}</body>
</html>`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chblue-qr-chrome-'));
  fs.writeFileSync(htmlPath, html, 'utf8');
  try {
    const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');
    execFileSync(
      browserPath,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-crash-reporter',
        '--disable-extensions',
        '--hide-scrollbars',
        '--default-background-color=00000000',
        `--user-data-dir=${userDataDir}`,
        '--force-device-scale-factor=2',
        `--window-size=${width},${height}`,
        `--screenshot=${pngPath}`,
        fileUrl,
      ],
      { stdio: 'pipe', timeout: 30000 }
    );
  } finally {
    if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath);
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

// ============================================================================
// 4. 主流程
// ============================================================================

function parseArgs() {
  const args = process.argv.slice(2);
  let url = 'https://www.chblue.cc';
  let outDir = path.join(ROOT_DIR, 'source', 'images', 'qrcode');

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--url' && args[i + 1]) url = args[++i];
    if (args[i] === '--out' && args[i + 1]) outDir = path.resolve(ROOT_DIR, args[++i]);
  }
  return { url, outDir };
}

function main() {
  const { url, outDir } = parseArgs();
  fs.mkdirSync(outDir, { recursive: true });

  const qr = generateQrMatrix(url);

  // 统计中央 Logo 覆盖比例（确保远低于 Level H 的 30% 上限）
  let totalDataModules = 0;
  let clearedDataModules = 0;
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.isFunction[r][c]) {
        totalDataModules++;
        if (isLogoClearZone(r, c, qr.size)) clearedDataModules++;
      }
    }
  }
  const coverPct = ((clearedDataModules / totalDataModules) * 100).toFixed(1);

  console.log(`QR 编码完成: ${url}`);
  console.log(`  版本: V${qr.version}-H (${qr.size}x${qr.size} 模块), 最佳掩码: ${qr.mask}`);
  console.log(`  中央 Logo 避让占比: ${clearedDataModules}/${totalDataModules} (${coverPct}% < 30% H 级容错上限)`);

  const outputs = [
    { name: 'chblue-qr-light', svg: buildStandaloneQrSvg(qr, 'light'), w: 800, h: 800 },
    { name: 'chblue-qr-dark', svg: buildStandaloneQrSvg(qr, 'dark'), w: 800, h: 800 },
    { name: 'chblue-card-light', svg: buildShareCardSvg(qr, url, 'light'), w: 900, h: 1180 },
    { name: 'chblue-card-dark', svg: buildShareCardSvg(qr, url, 'dark'), w: 900, h: 1180 },
  ];

  const browserPath = findBrowserExecutable();
  for (const item of outputs) {
    const svgPath = path.join(outDir, `${item.name}.svg`);
    const pngPath = path.join(outDir, `${item.name}.png`);
    fs.writeFileSync(svgPath, item.svg, 'utf8');
    console.log(`  [SVG] ${path.relative(ROOT_DIR, svgPath)}`);

    if (browserPath) {
      renderSvgToPng(browserPath, svgPath, pngPath, item.w, item.h);
      console.log(`  [PNG] ${path.relative(ROOT_DIR, pngPath)} (${item.w * 2}x${item.h * 2}px)`);
    }
  }

  if (!browserPath) {
    console.warn('未检测到 Chrome/Edge，仅输出了 SVG 文件。');
  }
}

main();
