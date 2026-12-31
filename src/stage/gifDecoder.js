// Minimal GIF87a/GIF89a decoder for animated background layer pictures:
// turns the bytes of a GIF into composited frame canvases with their delays,
// so the stage editor and the brawl can play the animation back. No external
// libraries: LZW decoding, interlacing and frame disposal are handled here.

function u16(data, i) {
  return data[i] | (data[i + 1] << 8);
}

/// The raw bytes behind an image data URL (base64 payload).
export function dataUrlToBytes(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return new Uint8Array(0);
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/// Decode one image block's LZW-compressed palette indices.
function lzwDecode(minCodeSize, data, pixelCount) {
  const out = new Uint8Array(pixelCount);
  if (minCodeSize < 2 || minCodeSize > 11) return out;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;
  let nextCode = eoiCode + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);
  for (let i = 0; i < clearCode; i++) {
    prefix[i] = -1;
    suffix[i] = i;
  }
  const firstChar = (code) => {
    let c = code;
    let guard = 0;
    while (prefix[c] >= 0 && guard++ < 4096) c = prefix[c];
    return suffix[c];
  };
  let outPos = 0;
  let datum = 0;
  let bits = 0;
  let pos = 0;
  let prev = -1;
  while (outPos < pixelCount) {
    while (bits < codeSize) {
      if (pos >= data.length) return out;
      datum |= data[pos++] << bits;
      bits += 8;
    }
    const code = datum & codeMask;
    datum >>>= codeSize;
    bits -= codeSize;
    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      nextCode = eoiCode + 1;
      prev = -1;
      continue;
    }
    if (code === eoiCode) break;
    let inCode = code;
    let sp = 0;
    if (code >= nextCode) {
      if (prev < 0) break;
      stack[sp++] = firstChar(prev);
      inCode = prev;
    }
    let guard = 0;
    while (inCode >= clearCode && sp < stack.length && guard++ < 4096) {
      stack[sp++] = suffix[inCode];
      inCode = prefix[inCode];
      if (inCode < 0) break;
    }
    if (inCode < 0 || inCode >= clearCode) break;
    const first = suffix[inCode];
    stack[sp++] = first;
    if (prev >= 0 && nextCode < 4096) {
      prefix[nextCode] = prev;
      suffix[nextCode] = first;
      nextCode += 1;
      if (nextCode === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
        codeMask = (1 << codeSize) - 1;
      }
    }
    while (sp > 0 && outPos < pixelCount) out[outPos++] = stack[--sp];
    prev = code;
  }
  return out;
}

function rowOrder(height, interlaced) {
  const order = [];
  if (!interlaced) {
    for (let y = 0; y < height; y++) order.push(y);
    return order;
  }
  const passes = [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2]
  ];
  for (const [start, step] of passes) {
    for (let y = start; y < height; y += step) order.push(y);
  }
  return order;
}

/// Decode a whole GIF (bytes as a Uint8Array) into composited canvas frames.
/// Returns { width, height, frames, delays } or null when it cannot be read.
export function decodeGif(bytes) {
  if (!bytes || bytes.length < 14) return null;
  const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null;
  const width = u16(bytes, 6);
  const height = u16(bytes, 8);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) return null;
  const packed = bytes[10];
  let pos = 13;
  let globalTable = null;
  if (packed & 0x80) {
    const count = 2 << (packed & 7);
    globalTable = bytes.subarray(pos, pos + count * 3);
    pos += count * 3;
  }

  const work = document.createElement('canvas');
  work.width = width;
  work.height = height;
  const wctx = work.getContext('2d');
  if (!wctx) return null;

  const frames = [];
  const delays = [];
  let gce = null;
  let prevDisposal = 0;
  let prevRect = null;
  let saved = null;

  while (pos < bytes.length) {
    const block = bytes[pos++];
    if (block === 0x3b) break;
    if (block === 0x21) {
      const label = bytes[pos++];
      if (label === 0xf9 && bytes[pos] === 4) {
        pos += 1;
        const gpacked = bytes[pos];
        const delay = u16(bytes, pos + 1) * 10;
        const tIndex = bytes[pos + 3];
        gce = {
          disposal: (gpacked >> 2) & 7,
          transparent: gpacked & 1 ? tIndex : -1,
          delay
        };
        pos += 4;
        if (bytes[pos] === 0) pos += 1;
      } else {
        while (pos < bytes.length && bytes[pos] !== 0) pos += bytes[pos] + 1;
        pos += 1;
      }
      continue;
    }
    if (block !== 0x2c) break;
    if (pos + 9 > bytes.length) break;
    const left = u16(bytes, pos);
    const top = u16(bytes, pos + 2);
    const fw = u16(bytes, pos + 4);
    const fh = u16(bytes, pos + 6);
    const ipacked = bytes[pos + 8];
    pos += 9;
    let table = globalTable;
    if (ipacked & 0x80) {
      const count = 2 << (ipacked & 7);
      table = bytes.subarray(pos, pos + count * 3);
      pos += count * 3;
    }
    const interlaced = Boolean(ipacked & 0x40);
    if (!table || fw < 1 || fh < 1 || fw > 4096 || fh > 4096) break;
    const minCode = bytes[pos++];
    const chunks = [];
    let total = 0;
    let len = bytes[pos++];
    while (len) {
      if (pos + len > bytes.length) break;
      chunks.push(bytes.subarray(pos, pos + len));
      total += len;
      pos += len;
      len = bytes[pos++];
    }
    const lzw = new Uint8Array(total);
    let off = 0;
    for (const chunk of chunks) {
      lzw.set(chunk, off);
      off += chunk.length;
    }
    const indices = lzwDecode(minCode, lzw, fw * fh);
    const disp = gce ? gce.disposal : 0;
    if (prevDisposal === 2 && prevRect) {
      wctx.clearRect(prevRect.x, prevRect.y, prevRect.w, prevRect.h);
    } else if (prevDisposal === 3 && saved) {
      wctx.putImageData(saved, 0, 0);
      saved = null;
    }
    if (disp === 3) saved = wctx.getImageData(0, 0, width, height);

    const img = wctx.createImageData(fw, fh);
    const px = img.data;
    const transparent = gce ? gce.transparent : -1;
    const order = rowOrder(fh, interlaced);
    const tableLen = Math.floor(table.length / 3);
    for (let y = 0; y < fh; y++) {
      const dy = order[y];
      for (let x = 0; x < fw; x++) {
        const idx = indices[y * fw + x];
        if (idx === transparent || idx >= tableLen) continue;
        const o = (dy * fw + x) * 4;
        px[o] = table[idx * 3];
        px[o + 1] = table[idx * 3 + 1];
        px[o + 2] = table[idx * 3 + 2];
        px[o + 3] = 255;
      }
    }
    const piece = document.createElement('canvas');
    piece.width = fw;
    piece.height = fh;
    piece.getContext('2d').putImageData(img, 0, 0);
    wctx.drawImage(piece, left, top);

    const shot = document.createElement('canvas');
    shot.width = width;
    shot.height = height;
    shot.getContext('2d').drawImage(work, 0, 0);
    frames.push(shot);
    delays.push(Math.max(20, gce && gce.delay ? Math.min(1000, gce.delay) : 100));

    prevDisposal = disp;
    prevRect = { x: left, y: top, w: fw, h: fh };
    gce = null;
  }
  if (frames.length === 0) return null;
  return { width, height, frames, delays };
}
