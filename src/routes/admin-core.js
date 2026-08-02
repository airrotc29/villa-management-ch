// 관리자 API: 인증, 빌라(건물), 세대(동호수) 로데이터, 대시보드
const express = require('express');
const db = require('../db');
const { login, logout, requireAdmin, changePassword } = require('../auth');

const router = express.Router();

// ── 인증 ──
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  const sid = login(String(username || ''), String(password || ''));
  if (!sid) return res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
  res.cookie('sid', sid, { httpOnly: true, sameSite: 'lax' });
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  logout(req.cookies.sid);
  res.clearCookie('sid');
  res.json({ ok: true });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ name: req.admin.name });
});

router.post('/password', requireAdmin, (req, res) => {
  const { current, next } = req.body || {};
  if (!next || String(next).length < 8) return res.status(400).json({ error: '새 비밀번호는 8자 이상이어야 합니다.' });
  if (!changePassword(req.admin.adminId, String(current || ''), String(next))) {
    return res.status(400).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
  }
  res.json({ ok: true });
});

// ── 대시보드 ──
router.get('/dashboard', requireAdmin, (req, res) => {
  const count = q => db.prepare(q).get().c;
  res.json({
    buildings: count('SELECT COUNT(*) c FROM buildings'),
    units: count('SELECT COUNT(*) c FROM units'),
    unpaidBills: count("SELECT COUNT(*) c FROM bills WHERE status = 'unpaid'"),
    unpaidTotal: db.prepare("SELECT COALESCE(SUM(total),0) s FROM bills WHERE status = 'unpaid'").get().s,
    openVotes: count("SELECT COUNT(*) c FROM votes WHERE status = 'open'"),
    openComplaints: count("SELECT COUNT(*) c FROM complaints WHERE status = 'open'"),
    pendingChecklists: count("SELECT COUNT(*) c FROM checklists WHERE status = 'pending'"),
    vehicles: count('SELECT COUNT(*) c FROM vehicles'),
  });
});

// ── 빌라(건물) ──
router.get('/buildings', requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT b.*, (SELECT COUNT(*) FROM units u WHERE u.building_id = b.id) AS unit_count
    FROM buildings b ORDER BY b.id`).all();
  res.json(rows);
});

router.post('/buildings', requireAdmin, (req, res) => {
  const { name, address, memo } = req.body || {};
  if (!name) return res.status(400).json({ error: '빌라 이름을 입력하세요.' });
  const r = db.prepare('INSERT INTO buildings (name, address, memo) VALUES (?, ?, ?)')
    .run(String(name), String(address || ''), String(memo || ''));
  res.json({ id: r.lastInsertRowid });
});

router.put('/buildings/:id', requireAdmin, (req, res) => {
  const { name, address, memo } = req.body || {};
  db.prepare('UPDATE buildings SET name = ?, address = ?, memo = ? WHERE id = ?')
    .run(String(name || ''), String(address || ''), String(memo || ''), req.params.id);
  res.json({ ok: true });
});

router.delete('/buildings/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM buildings WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── 세대(동호수) / 소유자·임차인 로데이터 ──
router.get('/units', requireAdmin, (req, res) => {
  const { building_id } = req.query;
  let rows;
  if (building_id) {
    rows = db.prepare('SELECT * FROM units WHERE building_id = ? ORDER BY dong, CAST(ho AS INTEGER), ho').all(building_id);
  } else {
    rows = db.prepare(`SELECT u.*, b.name AS building_name FROM units u
                       JOIN buildings b ON b.id = u.building_id
                       ORDER BY u.building_id, u.dong, CAST(u.ho AS INTEGER), u.ho`).all();
  }
  res.json(rows);
});

router.post('/units', requireAdmin, (req, res) => {
  const { building_id, dong, ho, owner_name, owner_phone, tenant_name, tenant_phone, memo } = req.body || {};
  if (!building_id || !ho) return res.status(400).json({ error: '빌라와 호수는 필수입니다.' });
  try {
    const r = db.prepare(`INSERT INTO units (building_id, dong, ho, owner_name, owner_phone, tenant_name, tenant_phone, memo)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(building_id, String(dong || ''), String(ho), String(owner_name || ''), String(owner_phone || ''),
           String(tenant_name || ''), String(tenant_phone || ''), String(memo || ''));
    res.json({ id: r.lastInsertRowid });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(400).json({ error: '이미 등록된 동/호수입니다.' });
    throw e;
  }
});

router.put('/units/:id', requireAdmin, (req, res) => {
  const { dong, ho, owner_name, owner_phone, tenant_name, tenant_phone, memo } = req.body || {};
  db.prepare(`UPDATE units SET dong = ?, ho = ?, owner_name = ?, owner_phone = ?,
              tenant_name = ?, tenant_phone = ?, memo = ? WHERE id = ?`)
    .run(String(dong || ''), String(ho || ''), String(owner_name || ''), String(owner_phone || ''),
         String(tenant_name || ''), String(tenant_phone || ''), String(memo || ''), req.params.id);
  res.json({ ok: true });
});

router.delete('/units/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM units WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
