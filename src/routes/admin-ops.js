// 관리자 API: 전자투표, 차량(QR), 협력사 점검표, 현장순회, 공지사항, 민원
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { requireAdmin } = require('../auth');
const { token, normalizePhone, baseUrl, sendSms } = require('../util');

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const photoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, 'patrol-' + Date.now() + '-' + Math.round(Math.random() * 1e6) + ext);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(null, /^image\//.test(file.mimetype));
  },
});

// ── 전자투표 ──
router.get('/votes', requireAdmin, (req, res) => {
  const rows = db.prepare(`SELECT v.*, b.name AS building_name,
    (SELECT COUNT(*) FROM vote_ballots vb WHERE vb.vote_id = v.id) AS ballot_count,
    (SELECT COUNT(*) FROM vote_ballots vb WHERE vb.vote_id = v.id AND vb.choice = 'agree') AS agree,
    (SELECT COUNT(*) FROM vote_ballots vb WHERE vb.vote_id = v.id AND vb.choice = 'disagree') AS disagree,
    (SELECT COUNT(*) FROM vote_ballots vb WHERE vb.vote_id = v.id AND vb.choice = 'abstain') AS abstain
    FROM votes v JOIN buildings b ON b.id = v.building_id ORDER BY v.id DESC`).all();
  res.json(rows);
});

router.post('/votes', requireAdmin, (req, res) => {
  const { building_id, title, description, ends_at } = req.body || {};
  if (!building_id || !title || !ends_at) return res.status(400).json({ error: '빌라, 안건 제목, 마감일시는 필수입니다.' });
  const r = db.prepare('INSERT INTO votes (building_id, title, description, ends_at, token) VALUES (?, ?, ?, ?, ?)')
    .run(building_id, String(title), String(description || ''), String(ends_at), token());
  const vote = db.prepare('SELECT * FROM votes WHERE id = ?').get(r.lastInsertRowid);
  res.json({ id: vote.id, link: `${baseUrl(req)}/vote.html?t=${vote.token}` });
});

router.post('/votes/:id/close', requireAdmin, (req, res) => {
  db.prepare("UPDATE votes SET status = 'closed' WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

router.delete('/votes/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM votes WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// 투표 링크를 해당 빌라 전 세대에 문자 발송
router.post('/votes/:id/send', requireAdmin, (req, res) => {
  const vote = db.prepare('SELECT v.*, b.name AS building_name FROM votes v JOIN buildings b ON b.id = v.building_id WHERE v.id = ?').get(req.params.id);
  if (!vote) return res.status(404).json({ error: '투표를 찾을 수 없습니다.' });
  const link = `${baseUrl(req)}/vote.html?t=${vote.token}`;
  const units = db.prepare('SELECT * FROM units WHERE building_id = ?').all(vote.building_id);
  let sent = 0;
  for (const u of units) {
    const phones = [u.tenant_phone, u.owner_phone].map(normalizePhone).filter(Boolean);
    for (const p of [...new Set(phones)]) {
      sendSms(p, `[${vote.building_name}] 전자투표 안내: "${vote.title}" - 아래 링크에서 휴대폰 인증 후 투표해 주세요. (마감: ${vote.ends_at})`, link, 'vote');
      sent++;
    }
  }
  res.json({ sent, link });
});

// ── 차량 등록 / QR ──
router.get('/vehicles', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT v.*, b.name AS building_name FROM vehicles v
                       JOIN buildings b ON b.id = v.building_id ORDER BY v.id DESC`).all());
});

router.post('/vehicles', requireAdmin, (req, res) => {
  const { building_id, unit_id, dong, ho, plate, model, phone } = req.body || {};
  if (!building_id || !plate) return res.status(400).json({ error: '빌라와 차량번호는 필수입니다.' });
  const r = db.prepare(`INSERT INTO vehicles (building_id, unit_id, dong, ho, plate, model, phone, token)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(building_id, unit_id || null, String(dong || ''), String(ho || ''), String(plate), String(model || ''),
         normalizePhone(phone), token(12));
  res.json({ id: r.lastInsertRowid });
});

router.delete('/vehicles/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM vehicles WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── 협력사 점검표 (소방/청소/승강기) ──
const CHECKLIST_TYPES = { fire: '소방', cleaning: '청소', elevator: '승강기' };

router.get('/checklists', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT c.*, b.name AS building_name FROM checklists c
                       JOIN buildings b ON b.id = c.building_id ORDER BY c.id DESC`).all());
});

router.post('/checklists', requireAdmin, (req, res) => {
  const { building_id, type, partner_name, partner_phone } = req.body || {};
  if (!building_id || !CHECKLIST_TYPES[type] || !partner_name) {
    return res.status(400).json({ error: '빌라, 점검 유형, 협력사명은 필수입니다.' });
  }
  const t = token();
  const r = db.prepare('INSERT INTO checklists (building_id, type, partner_name, partner_phone, token) VALUES (?, ?, ?, ?, ?)')
    .run(building_id, type, String(partner_name), normalizePhone(partner_phone), t);
  const link = `${baseUrl(req)}/checklist.html?t=${t}`;
  if (partner_phone) {
    const b = db.prepare('SELECT name FROM buildings WHERE id = ?').get(building_id);
    sendSms(normalizePhone(partner_phone),
      `[${b.name}] ${CHECKLIST_TYPES[type]} 점검표 작성 요청드립니다. 아래 링크에서 점검 결과를 입력해 주세요.`, link, 'checklist');
  }
  res.json({ id: r.lastInsertRowid, link });
});

router.delete('/checklists/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM checklists WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── 현장 순회 점검 (사진 업로드) ──
router.get('/patrols', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT p.*, b.name AS building_name FROM patrols p
                       JOIN buildings b ON b.id = p.building_id ORDER BY p.id DESC LIMIT 200`).all());
});

router.post('/patrols', requireAdmin, photoUpload.single('photo'), (req, res) => {
  const { building_id, staff_name, note } = req.body || {};
  if (!building_id || !staff_name) return res.status(400).json({ error: '빌라와 점검자 이름은 필수입니다.' });
  const photoPath = req.file ? '/uploads/' + req.file.filename : '';
  const r = db.prepare('INSERT INTO patrols (building_id, staff_name, note, photo_path) VALUES (?, ?, ?, ?)')
    .run(building_id, String(staff_name), String(note || ''), photoPath);
  res.json({ id: r.lastInsertRowid });
});

router.delete('/patrols/:id', requireAdmin, (req, res) => {
  const p = db.prepare('SELECT * FROM patrols WHERE id = ?').get(req.params.id);
  if (p && p.photo_path) {
    const f = path.join(UPLOAD_DIR, path.basename(p.photo_path));
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  db.prepare('DELETE FROM patrols WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── 공지사항 ──
router.get('/notices', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT n.*, b.name AS building_name FROM notices n
                       LEFT JOIN buildings b ON b.id = n.building_id ORDER BY n.id DESC`).all());
});

router.post('/notices', requireAdmin, (req, res) => {
  const { building_id, title, body, send_sms } = req.body || {};
  if (!title || !body) return res.status(400).json({ error: '제목과 내용을 입력하세요.' });
  const r = db.prepare('INSERT INTO notices (building_id, title, body) VALUES (?, ?, ?)')
    .run(building_id || null, String(title), String(body));
  let sent = 0;
  if (send_sms) {
    const units = building_id
      ? db.prepare('SELECT * FROM units WHERE building_id = ?').all(building_id)
      : db.prepare('SELECT * FROM units').all();
    const link = `${baseUrl(req)}/resident.html`;
    for (const u of units) {
      const phones = [u.tenant_phone, u.owner_phone].map(normalizePhone).filter(Boolean);
      for (const p of [...new Set(phones)]) {
        sendSms(p, `[관리사무소 공지] ${title}`, link, 'notice');
        sent++;
      }
    }
  }
  res.json({ id: r.lastInsertRowid, sent });
});

router.delete('/notices/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── 민원 관리 ──
router.get('/complaints', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT c.*, b.name AS building_name FROM complaints c
                       LEFT JOIN buildings b ON b.id = c.building_id ORDER BY c.id DESC`).all());
});

router.post('/complaints/:id/answer', requireAdmin, (req, res) => {
  const { answer, status } = req.body || {};
  db.prepare('UPDATE complaints SET answer = ?, status = ? WHERE id = ?')
    .run(String(answer || ''), status === 'closed' ? 'closed' : 'answered', req.params.id);
  res.json({ ok: true });
});

module.exports = router;
