// 관리자 세션 인증 (쿠키 + 메모리 세션)
const crypto = require('crypto');
const db = require('./db');

const sessions = new Map(); // sid -> { adminId, name, createdAt }
const SESSION_TTL = 1000 * 60 * 60 * 12; // 12시간

function hashPassword(pw) {
  return crypto.createHash('sha256').update('villa-salt::' + pw).digest('hex');
}

function ensureDefaultAdmin() {
  const row = db.prepare('SELECT COUNT(*) AS c FROM admins').get();
  if (row.c === 0) {
    db.prepare('INSERT INTO admins (username, password_hash, name) VALUES (?, ?, ?)')
      .run('admin', hashPassword('admin1234'), '관리자');
    console.log('[init] 기본 관리자 계정 생성: admin / admin1234 (로그인 후 비밀번호를 변경하세요)');
  }
}

function login(username, password) {
  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(username);
  if (!admin || admin.password_hash !== hashPassword(password)) return null;
  const sid = crypto.randomBytes(24).toString('hex');
  sessions.set(sid, { adminId: admin.id, name: admin.name, createdAt: Date.now() });
  return sid;
}

function logout(sid) {
  sessions.delete(sid);
}

function getSession(sid) {
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  if (Date.now() - s.createdAt > SESSION_TTL) {
    sessions.delete(sid);
    return null;
  }
  return s;
}

// 관리자 전용 라우트 미들웨어
function requireAdmin(req, res, next) {
  const s = getSession(req.cookies.sid);
  if (!s) return res.status(401).json({ error: '로그인이 필요합니다.' });
  req.admin = s;
  next();
}

function changePassword(adminId, currentPw, newPw) {
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(adminId);
  if (!admin || admin.password_hash !== hashPassword(currentPw)) return false;
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(newPw), adminId);
  return true;
}

module.exports = { ensureDefaultAdmin, login, logout, getSession, requireAdmin, changePassword };
