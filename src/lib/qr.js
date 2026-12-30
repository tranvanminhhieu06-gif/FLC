'use strict';
// Mã QR dạng SVG cho nội dung ngắn (byte mode, mức sửa lỗi M), không cần thư viện ngoài hay gửi dữ liệu ra dịch vụ khác.
// shortcut: cố định phiên bản 8 (49×49 ô, tối đa 152 byte) và mặt nạ 0; đủ cho VietQR (dài nhất khoảng 140 byte), cần dài hơn thì dùng thư viện.
const N = 49, MAX = 152, ALIGN = [6, 24, 42], EC = 22, BLOCKS = [38, 38, 39, 39];
const FORMAT = 0b101010000010010; // mức M, mặt nạ 0
const VERSION = 0b001000010110111100; // phiên bản 8

const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** Đa thức sinh Reed–Solomon (bỏ hệ số bậc cao nhất) */
let GEN = [1];
for (let i = 0; i < EC; i++) {
  const next = [...GEN, 0];
  GEN.forEach((c, j) => { next[j + 1] ^= mul(c, EXP[i]); });
  GEN = next;
}
function ecc(data) {
  const r = Array(EC).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < EC; i++) r[i] ^= mul(GEN[i + 1], f);
  }
  return r;
}

function codewords(text) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > MAX) throw new Error(`Nội dung QR quá dài (${bytes.length} byte)`);
  let bits = '0100' + [bytes.length, ...bytes].map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let pad = 0xec; data.length < MAX + 2; pad ^= 0xec ^ 0x11) data.push(pad);
  let at = 0;
  const blocks = BLOCKS.map((n) => data.slice(at, at += n));
  const weave = (rows) => Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => rows.map((r) => r[i])).flat().filter((b) => b !== undefined);
  return [...weave(blocks), ...weave(blocks.map(ecc))];
}

/** Ma trận [hàng][cột], true = ô đen */
function matrix(text) {
  const m = Array.from({ length: N }, () => Array(N).fill(null));
  const square = (r, c, size, dark) => {
    for (let y = -size; y <= size; y++) for (let x = -size; x <= size; x++) {
      if (m[r + y]?.[c + x] !== undefined) m[r + y][c + x] = dark(Math.max(Math.abs(x), Math.abs(y)));
    }
  };
  for (const [r, c] of [[3, 3], [3, N - 4], [N - 4, 3]]) square(r, c, 4, (d) => d !== 2 && d !== 4);
  for (const r of ALIGN) for (const c of ALIGN) if (m[r][c] === null) square(r, c, 2, (d) => d !== 1);
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  for (let i = 0; i < 15; i++) {
    const on = ((FORMAT >> i) & 1) === 1;
    if (i < 6) m[i][8] = on; else if (i < 8) m[i + 1][8] = on; else m[N - 15 + i][8] = on;
    if (i < 8) m[8][N - 1 - i] = on; else if (i === 8) m[8][7] = on; else m[8][14 - i] = on;
  }
  m[N - 8][8] = true;
  for (let i = 0; i < 18; i++) m[Math.floor(i / 3)][N - 11 + (i % 3)] = m[N - 11 + (i % 3)][Math.floor(i / 3)] = ((VERSION >> i) & 1) === 1;

  const bits = codewords(text).map((b) => b.toString(2).padStart(8, '0')).join('');
  let k = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2, up = !up) {
    if (c === 6) c--; // cột định thời
    for (let i = 0; i < N; i++) {
      const r = up ? N - 1 - i : i;
      for (const x of [c, c - 1]) if (m[r][x] === null) m[r][x] = (bits[k++] === '1') !== ((r + x) % 2 === 0);
    }
  }
  return m;
}

/** SVG nền trắng, có lề 4 ô; màu cố định để quét được cả ở giao diện tối */
function svg(text, label) {
  const path = matrix(text).map((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : '')).join('')).join('');
  const esc = String(label).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return `<svg class="qr" viewBox="0 0 ${N + 8} ${N + 8}" role="img" aria-label="${esc}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${N + 8}v${N + 8}H0z"/><path fill="#000" d="${path}"/></svg>`;
}

module.exports = { matrix, svg };
