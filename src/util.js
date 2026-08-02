const crypto = require('crypto');
const db = require('./db');

function token(len = 16) {
  return crypto.randomBytes(len).toString('hex');
}

function normalizePhone(p) {
  return String(p || '').replace(/[^0-9]/g, '');
}

function baseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

// ── 모의 OTP (실서비스에서는 NICE/PASS 등 본인인증 또는 SMS 발송으로 대체) ──
const OTP_TTL = 1000 * 60 * 5;

function issueOtp(phone) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.prepare('INSERT INTO otps (phone, code, expires_at) VALUES (?, ?, ?) ' +
             'ON CONFLICT(phone) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at')
    .run(phone, code, Date.now() + OTP_TTL);
  return code;
}

function verifyOtp(phone, code) {
  const row = db.prepare('SELECT * FROM otps WHERE phone = ?').get(phone);
  if (!row || row.expires_at < Date.now() || row.code !== String(code)) return false;
  db.prepare('DELETE FROM otps WHERE phone = ?').run(phone);
  return true;
}

// ── 모의 SMS 발송 (실서비스에서는 알리고/솔라피 등 SMS API로 대체) ──
function sendSms(phone, message, link = '', kind = 'etc') {
  db.prepare('INSERT INTO sms_log (phone, message, link, kind) VALUES (?, ?, ?, ?)')
    .run(phone, message, link, kind);
  console.log(`[SMS→${phone}] ${message} ${link}`);
}

module.exports = { token, normalizePhone, baseUrl, issueOtp, verifyOtp, sendSms };
