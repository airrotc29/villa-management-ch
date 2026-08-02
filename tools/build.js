// 단일 HTML 파일 빌드: 템플릿에 엑셀/QR 라이브러리를 내장해 배포 파일 생성
// 사용: node tools/build.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');

function lib(p) {
  // 스크립트 종료 태그 시퀀스가 있으면 이스케이프 (JS 의미는 동일)
  return fs.readFileSync(path.join(root, p), 'utf8').replace(/<\/script/gi, '<\\/script');
}

const xlsx = lib('node_modules/xlsx/dist/xlsx.full.min.js');
const qr = lib('node_modules/qrcode-generator/dist/qrcode.js') + '\n' +
           lib('node_modules/qrcode-generator/dist/qrcode_UTF8.js');

const out = template
  .split('//__INLINE_XLSX__').join(xlsx)
  .split('//__INLINE_QR__').join(qr);

const outPath = path.join(root, '빌라통합관리.html');
fs.writeFileSync(outPath, out);
console.log('생성:', outPath, Math.round(fs.statSync(outPath).size / 1024) + 'KB');
