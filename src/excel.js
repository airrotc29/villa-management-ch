// 엑셀 파일 자동 인식 → 고지서 데이터 추출
// 다양한 양식의 관리비 엑셀을 휴리스틱으로 인식한다:
//  1) 헤더 행을 탐색 (동/호 관련 컬럼이 있는 행)
//  2) 동·호 컬럼을 식별
//  3) 나머지 숫자 컬럼을 관리비 항목으로 간주 (합계 컬럼은 검증용으로 사용)
const XLSX = require('xlsx');

const DONG_KEYS = ['동', 'dong', '건물동'];
const HO_KEYS = ['호', '호수', '호실', 'ho', '세대', '세대번호', '동호수', '동/호'];
const TOTAL_KEYS = ['합계', '총액', '총합계', '납부금액', '청구금액', '금액계', 'total'];
const SKIP_KEYS = ['번호', 'no', '연번', '순번', '비고', '메모', '이름', '성명', '소유자', '임차인', '전화', '연락처', '주소'];

function norm(s) {
  return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
}

function matchKey(cell, keys) {
  const n = norm(cell);
  if (!n) return false;
  return keys.some(k => n === norm(k) || n.includes(norm(k)));
}

function toNumber(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Math.round(v);
  const s = String(v).replace(/[,원\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(parseFloat(s));
}

// "101-302", "가동 201호" 등에서 동/호 분리
function splitDongHo(v) {
  const s = String(v).trim();
  let m = s.match(/^(\S+)\s*[동]\s*(\S+?)\s*호?$/);
  if (m) return { dong: m[1], ho: m[2] };
  m = s.match(/^(\d+)\s*[-\/]\s*(\d+)$/);
  if (m) return { dong: m[1], ho: m[2] };
  return { dong: '', ho: s.replace(/호$/, '') };
}

function parseBillingExcel(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  if (!rows.length) throw new Error('엑셀에 데이터가 없습니다.');

  // 1) 헤더 행 탐색: 호 관련 키워드가 있는 첫 행
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    if (rows[i].some(c => matchKey(c, HO_KEYS))) { headerIdx = i; break; }
  }
  if (headerIdx === -1) throw new Error('헤더 행을 찾지 못했습니다. "호수" 또는 "동/호" 컬럼이 필요합니다.');

  const header = rows[headerIdx].map(c => String(c).trim());

  // 2) 컬럼 역할 식별
  let dongCol = -1, hoCol = -1, totalCol = -1;
  const itemCols = [];
  header.forEach((h, idx) => {
    if (!norm(h)) return;
    if (dongCol === -1 && matchKey(h, DONG_KEYS) && !matchKey(h, HO_KEYS)) { dongCol = idx; return; }
    if (hoCol === -1 && matchKey(h, HO_KEYS)) { hoCol = idx; return; }
    if (totalCol === -1 && matchKey(h, TOTAL_KEYS)) { totalCol = idx; return; }
    if (matchKey(h, SKIP_KEYS)) return;
    itemCols.push({ idx, name: h });
  });
  if (hoCol === -1) throw new Error('호수 컬럼을 식별하지 못했습니다.');
  if (!itemCols.length && totalCol === -1) throw new Error('관리비 항목 컬럼을 찾지 못했습니다.');

  // 3) 데이터 행 파싱
  const entries = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const hoRaw = row[hoCol];
    if (hoRaw == null || String(hoRaw).trim() === '') continue;
    if (matchKey(hoRaw, TOTAL_KEYS)) continue; // 합계 행 스킵

    let dong = dongCol !== -1 ? String(row[dongCol]).trim().replace(/동$/, '') : '';
    let ho;
    if (dongCol === -1) {
      const s = splitDongHo(hoRaw);
      dong = dong || s.dong;
      ho = s.ho;
    } else {
      ho = String(hoRaw).trim().replace(/호$/, '');
    }
    if (!ho) continue;

    const items = [];
    for (const col of itemCols) {
      const n = toNumber(row[col.idx]);
      if (n != null && n !== 0) items.push({ name: col.name, amount: n });
    }
    let total = items.reduce((a, b) => a + b.amount, 0);
    const declared = totalCol !== -1 ? toNumber(row[totalCol]) : null;
    if (!items.length && declared != null) {
      items.push({ name: '관리비', amount: declared });
      total = declared;
    }
    if (!items.length) continue;
    entries.push({ dong, ho, items, total, declaredTotal: declared });
  }
  if (!entries.length) throw new Error('고지 대상 세대 데이터를 찾지 못했습니다.');

  return { sheetName, header, entries };
}

module.exports = { parseBillingExcel };
