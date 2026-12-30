'use strict';
/**
 * Tài khoản nhận tiền của M&T, đọc từ biến môi trường (không để trong mã hay trang admin: ai chiếm được tài khoản admin cũng không đổi được số nhận tiền).
 *   MTGECO_BANK=VCB  MTGECO_BANK_ACCOUNT=0123456789  MTGECO_BANK_HOLDER="CONG TY ..."
 */
const qr = require('./qr');

// Mã ngân hàng → [mã BIN NAPAS, tên hiển thị], theo https://api.vietqr.io/v2/banks (12/2026)
const BANKS = {
  ICB: ['970415', 'VietinBank'], VCB: ['970436', 'Vietcombank'], BIDV: ['970418', 'BIDV'], VBA: ['970405', 'Agribank'],
  OCB: ['970448', 'OCB'], MB: ['970422', 'MB Bank'], TCB: ['970407', 'Techcombank'], ACB: ['970416', 'ACB'],
  VPB: ['970432', 'VPBank'], TPB: ['970423', 'TPBank'], STB: ['970403', 'Sacombank'], HDB: ['970437', 'HDBank'],
  VIB: ['970441', 'VIB'], SHB: ['970443', 'SHB'], EIB: ['970431', 'Eximbank'], MSB: ['970426', 'MSB'],
  SEAB: ['970440', 'SeABank'], LPB: ['970449', 'LPBank'], NAB: ['970428', 'Nam A Bank'], ABB: ['970425', 'ABBANK'],
  BAB: ['970409', 'Bac A Bank'], PVCB: ['970412', 'PVcomBank'], KLB: ['970452', 'KienlongBank'], SHBVN: ['970424', 'Shinhan Bank'],
};

/** Trả về { bin, bank, account, holder }, hoặc null nếu thiếu / sai — khi đó trang thanh toán không hiện số nào cả */
function info(env = process.env) {
  const found = BANKS[String(env.MTGECO_BANK || '').trim().toUpperCase()];
  const account = String(env.MTGECO_BANK_ACCOUNT || '').replace(/[\s.-]/g, '');
  const holder = String(env.MTGECO_BANK_HOLDER || '').trim();
  if (!found || !/^[0-9A-Za-z]{4,19}$/.test(account) || !holder) return null;
  return { bin: found[0], bank: found[1], account, holder };
}

const tlv = (id, value) => id + String(value.length).padStart(2, '0') + value;

function crc16(s) {
  let c = 0xffff;
  for (const b of Buffer.from(s)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

/** Chuỗi VietQR (chuẩn EMVCo / NAPAS 247) có sẵn số tiền và nội dung chuyển khoản */
function payload({ bin, account }, amount, content) {
  const s = tlv('00', '01') + tlv('01', '12')
    + tlv('38', tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', account)) + tlv('02', 'QRIBFTTA'))
    + tlv('53', '704') + tlv('54', String(amount)) + tlv('58', 'VN') + tlv('62', tlv('08', content)) + '6304';
  return s + crc16(s);
}

const qrSvg = (b, amount, content) => qr.svg(payload(b, amount, content), `Mã QR chuyển khoản tới ${b.bank} ${b.account}, nội dung ${content}`);

module.exports = { info, payload, qrSvg, BANKS };
