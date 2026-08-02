// 관리자 API: 엑셀 업로드→고지서 생성, 고지서 발송(URL/문자), 현금영수증·세금계산서
const express = require('express');
const multer = require('multer');
const db = require('../db');
const { requireAdmin } = require('../auth');
const { parseBillingExcel } = require('../excel');
const { token, normalizePhone, baseUrl, sendSms } = require('../util');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// ── 엑셀 업로드 → 자동 인식 미리보기 ──
router.post('/excel/preview', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '엑셀 파일을 첨부하세요.' });
  try {
    const parsed = parseBillingExcel(req.file.buffer);
    res.json(parsed);
  } catch (e) {
    res.status(400).json({ error: '엑셀 인식 실패: ' + e.message });
  }
});

// ── 엑셀 업로드 → 고지서 일괄 생성 ──
router.post('/excel/generate', requireAdmin, upload.single('file'), (req, res) => {
  const { building_id, period, due_date } = req.body || {};
  if (!req.file) return res.status(400).json({ error: '엑셀 파일을 첨부하세요.' });
  if (!building_id || !period) return res.status(400).json({ error: '빌라와 부과 년월을 선택하세요.' });

  let parsed;
  try {
    parsed = parseBillingExcel(req.file.buffer);
  } catch (e) {
    return res.status(400).json({ error: '엑셀 인식 실패: ' + e.message });
  }

  const findUnit = db.prepare('SELECT * FROM units WHERE building_id = ? AND dong = ? AND ho = ?');
  const findUnitNoDong = db.prepare('SELECT * FROM units WHERE building_id = ? AND ho = ?');
  const insert = db.prepare(`INSERT INTO bills (building_id, unit_id, period, dong, ho, items_json, total, due_date, token)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const results = { created: 0, matched: 0, unmatched: [] };

  const tx = db.transaction(() => {
    for (const e of parsed.entries) {
      let unit = findUnit.get(building_id, e.dong, e.ho) || findUnitNoDong.get(building_id, e.ho);
      if (unit) results.matched++;
      else results.unmatched.push(`${e.dong ? e.dong + '동 ' : ''}${e.ho}호`);
      insert.run(building_id, unit ? unit.id : null, String(period), e.dong, e.ho,
                 JSON.stringify(e.items), e.total, String(due_date || ''), token());
      results.created++;
    }
  });
  tx();
  res.json(results);
});

// ── 고지서 목록/상세/삭제 ──
router.get('/bills', requireAdmin, (req, res) => {
  const { building_id, period, status } = req.query;
  let sql = `SELECT bl.*, b.name AS building_name,
             u.owner_name, u.owner_phone, u.tenant_name, u.tenant_phone
             FROM bills bl JOIN buildings b ON b.id = bl.building_id
             LEFT JOIN units u ON u.id = bl.unit_id WHERE 1=1`;
  const params = [];
  if (building_id) { sql += ' AND bl.building_id = ?'; params.push(building_id); }
  if (period) { sql += ' AND bl.period = ?'; params.push(period); }
  if (status) { sql += ' AND bl.status = ?'; params.push(status); }
  sql += ' ORDER BY bl.period DESC, bl.dong, CAST(bl.ho AS INTEGER), bl.ho';
  res.json(db.prepare(sql).all(...params));
});

router.delete('/bills/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM bills WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.delete('/bills', requireAdmin, (req, res) => {
  const { building_id, period } = req.query;
  if (!building_id || !period) return res.status(400).json({ error: '빌라와 부과 년월을 지정하세요.' });
  const r = db.prepare('DELETE FROM bills WHERE building_id = ? AND period = ?').run(building_id, period);
  res.json({ deleted: r.changes });
});

// ── 고지서 발송: 문자(모의) 또는 URL 회수 ──
router.post('/bills/send', requireAdmin, (req, res) => {
  const { bill_ids, to } = req.body || {}; // to: 'tenant' | 'owner' | 'both'
  if (!Array.isArray(bill_ids) || !bill_ids.length) return res.status(400).json({ error: '고지서를 선택하세요.' });
  const base = baseUrl(req);
  const getBill = db.prepare(`SELECT bl.*, b.name AS building_name, u.owner_phone, u.tenant_phone
                              FROM bills bl JOIN buildings b ON b.id = bl.building_id
                              LEFT JOIN units u ON u.id = bl.unit_id WHERE bl.id = ?`);
  const results = { sent: 0, noPhone: [], links: [] };
  for (const id of bill_ids) {
    const bill = getBill.get(id);
    if (!bill) continue;
    const link = `${base}/bill.html?t=${bill.token}`;
    const label = `${bill.dong ? bill.dong + '동 ' : ''}${bill.ho}호`;
    results.links.push({ id: bill.id, label, link });
    const phones = [];
    if ((to === 'tenant' || to === 'both' || !to) && bill.tenant_phone) phones.push(bill.tenant_phone);
    if ((to === 'owner' || to === 'both') && bill.owner_phone) phones.push(bill.owner_phone);
    if (!phones.length) { results.noPhone.push(label); continue; }
    const msg = `[${bill.building_name}] ${bill.period} 관리비 고지서 (${label}) ${bill.total.toLocaleString()}원 - 아래 링크에서 확인 및 납부하실 수 있습니다.`;
    for (const p of phones) {
      sendSms(normalizePhone(p), msg, link, 'bill');
      results.sent++;
    }
  }
  res.json(results);
});

// ── 문자 발송 이력 ──
router.get('/sms', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM sms_log ORDER BY id DESC LIMIT 200').all());
});

// ── 현금영수증 / 전자세금계산서 발행 (모의 발행 — 실서비스에서는 국세청/팝빌 등 API 연동) ──
router.post('/receipts', requireAdmin, (req, res) => {
  const { unit_id, bill_id, type, amount, target, target_name } = req.body || {};
  if (!['cash', 'tax'].includes(type)) return res.status(400).json({ error: '발행 유형이 올바르지 않습니다.' });
  const amt = parseInt(amount, 10);
  if (!amt || amt <= 0) return res.status(400).json({ error: '금액을 입력하세요.' });
  if (!target) return res.status(400).json({ error: type === 'cash' ? '휴대폰번호를 입력하세요.' : '사업자등록번호를 입력하세요.' });
  const docNo = (type === 'cash' ? 'CR' : 'TX') + Date.now().toString(36).toUpperCase();
  const r = db.prepare(`INSERT INTO receipts (unit_id, bill_id, type, amount, target, target_name, doc_no)
                        VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(unit_id || null, bill_id || null, type, amt, String(target), String(target_name || ''), docNo);
  res.json({ id: r.lastInsertRowid, doc_no: docNo });
});

router.get('/receipts', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT r.*, u.dong, u.ho, b.name AS building_name
                       FROM receipts r LEFT JOIN units u ON u.id = r.unit_id
                       LEFT JOIN buildings b ON b.id = u.building_id
                       ORDER BY r.id DESC LIMIT 200`).all());
});

// ── 납부 내역 ──
router.get('/payments', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT p.*, bl.period, bl.dong, bl.ho, b.name AS building_name
                       FROM payments p JOIN bills bl ON bl.id = p.bill_id
                       JOIN buildings b ON b.id = bl.building_id
                       ORDER BY p.id DESC LIMIT 200`).all());
});

module.exports = router;
