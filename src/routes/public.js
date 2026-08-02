// 공개 API: 고지서 열람·납부, 전자투표, 협력사 점검표, 차량 QR, 공지, 민원, 휴대폰 인증
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const { normalizePhone, baseUrl, issueOtp, verifyOtp } = require('../util');

const router = express.Router();

const CHECKLIST_TEMPLATES = {
  fire: {
    label: '소방 점검표',
    items: ['소화기 비치 및 압력 상태', '옥내소화전 작동 상태', '자동화재탐지설비(감지기) 작동', '유도등·비상조명 점등 상태', '완강기 및 피난기구 상태', '방화문 폐쇄 상태', '비상구 적치물 여부'],
  },
  cleaning: {
    label: '청소 점검표',
    items: ['공용 계단·복도 청소 상태', '1층 현관·우편함 주변 정리', '분리수거장 정리 상태', '음식물쓰레기통 세척', '지하주차장 바닥 청소', '옥상·외부 배수구 이물질 제거'],
  },
  elevator: {
    label: '승강기 점검표',
    items: ['운행 상태(소음·진동)', '도어 개폐 동작', '비상통화장치 작동', '조명·표시등 상태', '기계실 상태 점검', '검사합격증 유효기간 확인'],
  },
};

// ── 휴대폰 인증(모의 OTP) ──
router.post('/otp/request', (req, res) => {
  const phone = normalizePhone((req.body || {}).phone);
  if (!/^01[0-9]{8,9}$/.test(phone)) return res.status(400).json({ error: '올바른 휴대폰 번호를 입력하세요.' });
  const code = issueOtp(phone);
  // 데모 모드: 실제 SMS 대신 응답으로 인증번호 반환 (실서비스에서는 SMS API로 발송)
  res.json({ ok: true, demo_code: code });
});

// ── 고지서 열람 ──
router.get('/bill/:token', (req, res) => {
  const bill = db.prepare(`SELECT bl.*, b.name AS building_name, b.address,
                           u.owner_name, u.tenant_name, u.id AS uid
                           FROM bills bl JOIN buildings b ON b.id = bl.building_id
                           LEFT JOIN units u ON u.id = bl.unit_id WHERE bl.token = ?`).get(req.params.token);
  if (!bill) return res.status(404).json({ error: '고지서를 찾을 수 없습니다.' });
  const methods = bill.unit_id
    ? db.prepare('SELECT id, type, label FROM payment_methods WHERE unit_id = ?').all(bill.unit_id)
    : [];
  res.json({
    building_name: bill.building_name, address: bill.address,
    period: bill.period, dong: bill.dong, ho: bill.ho,
    name: bill.tenant_name || bill.owner_name || '',
    items: JSON.parse(bill.items_json), total: bill.total,
    due_date: bill.due_date, status: bill.status, paid_at: bill.paid_at,
    methods,
  });
});

// ── 결제수단 등록 (모의 — 실서비스에서는 PG사 빌링키 발급으로 대체) ──
router.post('/bill/:token/method', (req, res) => {
  const bill = db.prepare('SELECT * FROM bills WHERE token = ?').get(req.params.token);
  if (!bill) return res.status(404).json({ error: '고지서를 찾을 수 없습니다.' });
  if (!bill.unit_id) return res.status(400).json({ error: '세대 정보가 연결되지 않은 고지서입니다. 관리사무소에 문의하세요.' });
  const { type, number, extra } = req.body || {};
  if (!['card', 'account'].includes(type)) return res.status(400).json({ error: '결제수단 유형이 올바르지 않습니다.' });
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (digits.length < 10) return res.status(400).json({ error: type === 'card' ? '카드번호를 확인하세요.' : '계좌번호를 확인하세요.' });
  const masked = type === 'card'
    ? `카드 ****-****-****-${digits.slice(-4)}`
    : `${String(extra || '은행')} ***${digits.slice(-4)}`;
  const r = db.prepare('INSERT INTO payment_methods (unit_id, type, label) VALUES (?, ?, ?)')
    .run(bill.unit_id, type, masked);
  res.json({ id: r.lastInsertRowid, label: masked });
});

// ── 납부하기 (모의 결제 — 실서비스에서는 PG 결제창/자동이체 API로 대체) ──
router.post('/bill/:token/pay', (req, res) => {
  const bill = db.prepare('SELECT * FROM bills WHERE token = ?').get(req.params.token);
  if (!bill) return res.status(404).json({ error: '고지서를 찾을 수 없습니다.' });
  if (bill.status === 'paid') return res.status(400).json({ error: '이미 납부된 고지서입니다.' });
  const { method_id } = req.body || {};
  const method = method_id ? db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(method_id) : null;
  if (!method || method.unit_id !== bill.unit_id) {
    return res.status(400).json({ error: '결제수단을 먼저 등록하고 선택하세요.' });
  }
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO payments (bill_id, method, method_label, amount) VALUES (?, ?, ?, ?)')
      .run(bill.id, method.type, method.label, bill.total);
    db.prepare("UPDATE bills SET status = 'paid', paid_at = datetime('now','localtime') WHERE id = ?").run(bill.id);
  });
  tx();
  res.json({ ok: true, paid_at: new Date().toISOString() });
});

// ── 전자투표 ──
router.get('/vote/:token', (req, res) => {
  const vote = db.prepare(`SELECT v.*, b.name AS building_name FROM votes v
                           JOIN buildings b ON b.id = v.building_id WHERE v.token = ?`).get(req.params.token);
  if (!vote) return res.status(404).json({ error: '투표를 찾을 수 없습니다.' });
  const counts = db.prepare(`SELECT choice, COUNT(*) c FROM vote_ballots WHERE vote_id = ? GROUP BY choice`).all(vote.id);
  const tally = { agree: 0, disagree: 0, abstain: 0 };
  counts.forEach(r => { tally[r.choice] = r.c; });
  const closed = vote.status === 'closed' || new Date(vote.ends_at.replace(' ', 'T')) < new Date();
  res.json({
    building_name: vote.building_name, title: vote.title, description: vote.description,
    ends_at: vote.ends_at, closed, tally, total: tally.agree + tally.disagree + tally.abstain,
  });
});

// 투표 참여: 휴대폰 인증(OTP) 후 1인 1표, 인원수 기준 집계
router.post('/vote/:token/cast', (req, res) => {
  const vote = db.prepare('SELECT * FROM votes WHERE token = ?').get(req.params.token);
  if (!vote) return res.status(404).json({ error: '투표를 찾을 수 없습니다.' });
  if (vote.status === 'closed' || new Date(vote.ends_at.replace(' ', 'T')) < new Date()) {
    return res.status(400).json({ error: '마감된 투표입니다.' });
  }
  const { phone, code, choice } = req.body || {};
  const p = normalizePhone(phone);
  if (!['agree', 'disagree', 'abstain'].includes(choice)) return res.status(400).json({ error: '선택이 올바르지 않습니다.' });
  if (!verifyOtp(p, code)) return res.status(400).json({ error: '휴대폰 인증에 실패했습니다. 인증번호를 다시 요청하세요.' });

  // 해당 빌라의 등록 세대(소유자/임차인) 전화번호인지 확인
  const member = db.prepare(`SELECT id FROM units WHERE building_id = ?
    AND (replace(replace(owner_phone,'-',''),' ','') = ? OR replace(replace(tenant_phone,'-',''),' ','') = ?)`)
    .get(vote.building_id, p, p);
  if (!member) return res.status(403).json({ error: '해당 빌라에 등록된 입주민(소유자/임차인) 번호가 아닙니다. 관리사무소에 문의하세요.' });

  try {
    db.prepare('INSERT INTO vote_ballots (vote_id, phone, choice) VALUES (?, ?, ?)').run(vote.id, p, choice);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(400).json({ error: '이미 투표에 참여하셨습니다.' });
    throw e;
  }
  res.json({ ok: true });
});

// ── 협력사 점검표 ──
router.get('/checklist/:token', (req, res) => {
  const c = db.prepare(`SELECT c.*, b.name AS building_name FROM checklists c
                        JOIN buildings b ON b.id = c.building_id WHERE c.token = ?`).get(req.params.token);
  if (!c) return res.status(404).json({ error: '점검표를 찾을 수 없습니다.' });
  const tpl = CHECKLIST_TEMPLATES[c.type];
  res.json({
    building_name: c.building_name, type: c.type, type_label: tpl.label,
    partner_name: c.partner_name, status: c.status,
    template: tpl.items,
    items: JSON.parse(c.items_json || '[]'),
    inspector: c.inspector, submitted_at: c.submitted_at,
  });
});

router.post('/checklist/:token/submit', (req, res) => {
  const c = db.prepare('SELECT * FROM checklists WHERE token = ?').get(req.params.token);
  if (!c) return res.status(404).json({ error: '점검표를 찾을 수 없습니다.' });
  if (c.status === 'submitted') return res.status(400).json({ error: '이미 제출된 점검표입니다.' });
  const { inspector, items } = req.body || {};
  if (!inspector) return res.status(400).json({ error: '점검자 이름을 입력하세요.' });
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: '점검 항목을 입력하세요.' });
  const clean = items.map(i => ({
    label: String(i.label || ''),
    result: ['ok', 'issue', 'na'].includes(i.result) ? i.result : 'na',
    note: String(i.note || ''),
  }));
  db.prepare(`UPDATE checklists SET status = 'submitted', items_json = ?, inspector = ?,
              submitted_at = datetime('now','localtime') WHERE id = ?`)
    .run(JSON.stringify(clean), String(inspector), c.id);
  res.json({ ok: true });
});

// ── 차량 QR 출입증 ──
router.get('/vehicle/:token', (req, res) => {
  const v = db.prepare(`SELECT v.*, b.name AS building_name FROM vehicles v
                        JOIN buildings b ON b.id = v.building_id WHERE v.token = ?`).get(req.params.token);
  if (!v) return res.status(404).json({ error: '차량 정보를 찾을 수 없습니다.' });
  res.json({
    building_name: v.building_name, dong: v.dong, ho: v.ho,
    plate: v.plate, model: v.model, created_at: v.created_at,
  });
});

router.get('/vehicle/:token/qr', async (req, res) => {
  const v = db.prepare('SELECT * FROM vehicles WHERE token = ?').get(req.params.token);
  if (!v) return res.status(404).json({ error: '차량 정보를 찾을 수 없습니다.' });
  const url = `${baseUrl(req)}/vehicle.html?t=${v.token}`;
  const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 1 });
  res.json({ qr: dataUrl, url });
});

// ── 공지사항 (입주민 열람) ──
router.get('/notices', (req, res) => {
  res.json(db.prepare(`SELECT n.id, n.title, n.body, n.created_at, b.name AS building_name
                       FROM notices n LEFT JOIN buildings b ON b.id = n.building_id
                       ORDER BY n.id DESC LIMIT 50`).all());
});

// ── 민원게시판 ──
router.get('/complaints', (req, res) => {
  // 개인정보 보호를 위해 이름·전화번호는 마스킹하여 공개
  const rows = db.prepare(`SELECT id, unit_label, title, status, answer, created_at
                           FROM complaints ORDER BY id DESC LIMIT 50`).all();
  res.json(rows);
});

router.post('/complaints', (req, res) => {
  const { building_name, unit_label, name, phone, title, body } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: '제목과 내용을 입력하세요.' });
  const building = building_name
    ? db.prepare('SELECT id FROM buildings WHERE name = ?').get(String(building_name))
    : null;
  const r = db.prepare(`INSERT INTO complaints (building_id, unit_label, name, phone, title, body)
                        VALUES (?, ?, ?, ?, ?, ?)`)
    .run(building ? building.id : null, String(unit_label || ''), String(name || ''),
         normalizePhone(phone), String(title), String(body));
  res.json({ id: r.lastInsertRowid });
});

// 건물 이름 목록 (민원 접수 폼용)
router.get('/buildings', (req, res) => {
  res.json(db.prepare('SELECT id, name FROM buildings ORDER BY name').all());
});

module.exports = router;
