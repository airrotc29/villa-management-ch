// 빌라 통합관리 웹앱 서버
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');

require('./src/db');
const { ensureDefaultAdmin } = require('./src/auth');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

app.use('/api/admin', require('./src/routes/admin-core'));
app.use('/api/admin', require('./src/routes/admin-billing'));
app.use('/api/admin', require('./src/routes/admin-ops'));
app.use('/api', require('./src/routes/public'));

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

// API 오류 핸들러
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

ensureDefaultAdmin();

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`빌라 통합관리 웹앱 실행 중: http://localhost:${PORT}`);
  console.log(`관리자 페이지: http://localhost:${PORT}/admin.html`);
});
