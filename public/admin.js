// 관리자 SPA
let buildings = [];

// ── 로그인 흐름 ──
async function boot() {
  try {
    const me = await api('/api/admin/me');
    $('#adminName').textContent = me.name + ' 님';
    $('#loginView').classList.add('hidden');
    $('#mainView').classList.remove('hidden');
    $('#logoutBtn').classList.remove('hidden');
    await refreshBuildings();
    showTab('dashboard');
  } catch (e) {
    $('#loginView').classList.remove('hidden');
    $('#mainView').classList.add('hidden');
    $('#logoutBtn').classList.add('hidden');
  }
}

$('#loginBtn').onclick = async () => {
  try {
    await api('/api/admin/login', { method: 'POST', body: { username: $('#loginUser').value, password: $('#loginPw').value } });
    await boot();
  } catch (e) { toast(e.message, true); }
};
$('#loginPw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#loginBtn').click(); });
$('#logoutBtn').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); location.reload(); };

$all('#mainTabs button').forEach(btn => btn.onclick = () => showTab(btn.dataset.tab));

function showTab(name) {
  $all('#mainTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  TABS[name]();
}

async function refreshBuildings() {
  buildings = await api('/api/admin/buildings');
}

function buildingOptions(selected, withAll) {
  return (withAll ? `<option value="">전체</option>` : `<option value="">빌라 선택</option>`) +
    buildings.map(b => `<option value="${b.id}" ${String(selected) === String(b.id) ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
}

function buildingName(id) {
  const b = buildings.find(x => String(x.id) === String(id));
  return b ? b.name : '';
}

const C = () => $('#tabContent');

// ══════════════ 대시보드 ══════════════
async function tabDashboard() {
  const d = await api('/api/admin/dashboard');
  C().innerHTML = `
  <div class="stats">
    <div class="stat"><div class="v">${d.buildings}</div><div class="k">관리 빌라</div></div>
    <div class="stat"><div class="v">${d.units}</div><div class="k">등록 세대</div></div>
    <div class="stat"><div class="v">${d.unpaidBills}</div><div class="k">미납 고지서</div></div>
    <div class="stat"><div class="v">${Number(d.unpaidTotal).toLocaleString()}원</div><div class="k">미납 합계</div></div>
    <div class="stat"><div class="v">${d.openVotes}</div><div class="k">진행중 투표</div></div>
    <div class="stat"><div class="v">${d.openComplaints}</div><div class="k">미처리 민원</div></div>
    <div class="stat"><div class="v">${d.pendingChecklists}</div><div class="k">대기중 점검표</div></div>
    <div class="stat"><div class="v">${d.vehicles}</div><div class="k">등록 차량</div></div>
  </div>
  <div class="card mt">
    <h2>업무 안내</h2>
    <p class="muted small">① 빌라·세대 탭에서 건물과 동호수/소유자/임차인을 등록하세요. → ② 고지서 탭에서 엑셀을 업로드하면 자동으로 고지서가 생성됩니다. → ③ 문자 또는 URL로 발송하면 입주민이 확인·납부할 수 있습니다.</p>
  </div>`;
}

// ══════════════ 빌라·세대 ══════════════
async function tabBuildings() {
  await refreshBuildings();
  const bRows = buildings.map(b => `
    <tr><td>${b.id}</td><td><strong>${esc(b.name)}</strong></td><td>${esc(b.address)}</td>
    <td class="num">${b.unit_count}세대</td>
    <td><button class="btn small danger" onclick="delBuilding(${b.id})">삭제</button></td></tr>`).join('');

  C().innerHTML = `
  <div class="card">
    <h2>빌라(건물) 등록</h2>
    <div class="row">
      <div><label>빌라명 *</label><input id="bName" placeholder="예: 행복빌라"></div>
      <div><label>주소</label><input id="bAddr" placeholder="주소"></div>
      <button class="btn fixed" onclick="addBuilding()">등록</button>
    </div>
    <div class="table-wrap mt"><table>
      <thead><tr><th>ID</th><th>빌라명</th><th>주소</th><th>세대수</th><th></th></tr></thead>
      <tbody>${bRows || '<tr><td colspan="5" class="muted center">등록된 빌라가 없습니다.</td></tr>'}</tbody></table></div>
  </div>

  <div class="card">
    <h2>세대(동호수) · 소유자/임차인 등록</h2>
    <div class="row">
      <div><label>빌라 *</label><select id="uBuilding">${buildingOptions()}</select></div>
      <div><label>동</label><input id="uDong" placeholder="(없으면 비움)"></div>
      <div><label>호수 *</label><input id="uHo" placeholder="예: 302"></div>
    </div>
    <div class="row">
      <div><label>소유자</label><input id="uOwner"></div>
      <div><label>소유자 전화</label><input id="uOwnerPhone" placeholder="010-0000-0000"></div>
      <div><label>임차인</label><input id="uTenant"></div>
      <div><label>임차인 전화</label><input id="uTenantPhone" placeholder="010-0000-0000"></div>
      <button class="btn fixed" onclick="addUnit()">세대 등록</button>
    </div>
    <div class="row mt">
      <div><label>세대 목록 필터</label><select id="uFilter" onchange="renderUnits()">${buildingOptions(null, true)}</select></div>
    </div>
    <div class="table-wrap mt" id="unitTable"></div>
  </div>`;
  await renderUnits();
}

async function renderUnits() {
  const bid = $('#uFilter').value;
  const units = await api('/api/admin/units' + (bid ? '?building_id=' + bid : ''));
  const rows = units.map(u => `
    <tr>
      <td>${esc(u.building_name || buildingName(u.building_id))}</td>
      <td>${u.dong ? esc(u.dong) + '동 ' : ''}${esc(u.ho)}호</td>
      <td>${esc(u.owner_name)}<div class="muted small">${esc(u.owner_phone)}</div></td>
      <td>${esc(u.tenant_name)}<div class="muted small">${esc(u.tenant_phone)}</div></td>
      <td><button class="btn small danger" onclick="delUnit(${u.id})">삭제</button></td>
    </tr>`).join('');
  $('#unitTable').innerHTML = `<table>
    <thead><tr><th>빌라</th><th>동/호</th><th>소유자</th><th>임차인</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="muted center">등록된 세대가 없습니다.</td></tr>'}</tbody></table>`;
}

async function addBuilding() {
  try {
    await api('/api/admin/buildings', { method: 'POST', body: { name: $('#bName').value.trim(), address: $('#bAddr').value.trim() } });
    toast('빌라가 등록되었습니다.');
    tabBuildings();
  } catch (e) { toast(e.message, true); }
}
async function delBuilding(id) {
  if (!confirm('빌라를 삭제하면 소속 세대·고지서도 함께 삭제됩니다. 계속할까요?')) return;
  await api('/api/admin/buildings/' + id, { method: 'DELETE' });
  tabBuildings();
}
async function addUnit() {
  try {
    await api('/api/admin/units', { method: 'POST', body: {
      building_id: $('#uBuilding').value, dong: $('#uDong').value.trim(), ho: $('#uHo').value.trim(),
      owner_name: $('#uOwner').value.trim(), owner_phone: $('#uOwnerPhone').value.trim(),
      tenant_name: $('#uTenant').value.trim(), tenant_phone: $('#uTenantPhone').value.trim(),
    }});
    toast('세대가 등록되었습니다.');
    ['uDong','uHo','uOwner','uOwnerPhone','uTenant','uTenantPhone'].forEach(id => $('#' + id).value = '');
    renderUnits();
  } catch (e) { toast(e.message, true); }
}
async function delUnit(id) {
  if (!confirm('세대를 삭제할까요?')) return;
  await api('/api/admin/units/' + id, { method: 'DELETE' });
  renderUnits();
}

// ══════════════ 고지서 ══════════════
async function tabBills() {
  await refreshBuildings();
  const now = new Date();
  const ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  C().innerHTML = `
  <div class="card">
    <h2>① 엑셀 업로드 → 고지서 자동 생성</h2>
    <p class="muted small mb">관리비 엑셀 파일을 업로드하면 동/호수·항목·금액을 자동으로 인식합니다. "호수(또는 동/호)" 컬럼과 항목별 금액 컬럼이 있으면 어떤 양식이든 인식합니다.</p>
    <div class="row">
      <div><label>빌라 *</label><select id="exBuilding">${buildingOptions()}</select></div>
      <div><label>부과 년월 *</label><input id="exPeriod" type="month" value="${ym}"></div>
      <div><label>납부 기한</label><input id="exDue" type="date"></div>
    </div>
    <label>엑셀 파일 (.xlsx/.xls)</label>
    <input type="file" id="exFile" accept=".xlsx,.xls,.csv">
    <div class="row mt">
      <button class="btn secondary" onclick="previewExcel()">미리보기 (인식 확인)</button>
      <button class="btn" onclick="generateBills()">고지서 생성</button>
    </div>
    <div id="exPreview" class="mt"></div>
  </div>

  <div class="card">
    <h2>② 고지서 목록 · 발송</h2>
    <div class="row">
      <div><label>빌라</label><select id="blBuilding" onchange="renderBills()">${buildingOptions(null, true)}</select></div>
      <div><label>부과 년월</label><input id="blPeriod" type="month" value="${ym}" onchange="renderBills()"></div>
      <div><label>상태</label><select id="blStatus" onchange="renderBills()">
        <option value="">전체</option><option value="unpaid">미납</option><option value="paid">납부완료</option></select></div>
    </div>
    <div class="row mt">
      <div><label>발송 대상</label><select id="blTo">
        <option value="tenant">임차인 (거주자)</option><option value="owner">소유자</option><option value="both">둘 다</option></select></div>
      <button class="btn fixed" onclick="sendBills()">선택 고지서 문자 발송</button>
      <button class="btn ghost fixed" onclick="deletePeriodBills()">해당 월 고지서 전체 삭제</button>
    </div>
    <div class="table-wrap mt" id="billTable"></div>
  </div>`;
  await renderBills();
}

async function previewExcel() {
  const f = $('#exFile').files[0];
  if (!f) return toast('엑셀 파일을 선택하세요.', true);
  const fd = new FormData(); fd.append('file', f);
  try {
    const p = await api('/api/admin/excel/preview', { method: 'POST', body: fd });
    const rows = p.entries.slice(0, 30).map(e => `
      <tr><td>${e.dong ? esc(e.dong) + '동 ' : ''}${esc(e.ho)}호</td>
      <td class="small">${e.items.map(i => esc(i.name) + ' ' + i.amount.toLocaleString()).join(', ')}</td>
      <td class="num"><strong>${won(e.total)}</strong>${e.declaredTotal != null && e.declaredTotal !== e.total ? `<div class="small" style="color:var(--danger)">엑셀 합계 ${won(e.declaredTotal)} (불일치)</div>` : ''}</td></tr>`).join('');
    $('#exPreview').innerHTML = `
      <p class="small"><span class="badge blue">${p.entries.length}세대 인식됨</span> (시트: ${esc(p.sheetName)})</p>
      <div class="table-wrap mt"><table>
        <thead><tr><th>동/호</th><th>인식된 항목</th><th>합계</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      ${p.entries.length > 30 ? `<p class="muted small">외 ${p.entries.length - 30}세대…</p>` : ''}`;
  } catch (e) { toast(e.message, true); }
}

async function generateBills() {
  const f = $('#exFile').files[0];
  if (!f) return toast('엑셀 파일을 선택하세요.', true);
  if (!$('#exBuilding').value) return toast('빌라를 선택하세요.', true);
  const fd = new FormData();
  fd.append('file', f);
  fd.append('building_id', $('#exBuilding').value);
  fd.append('period', $('#exPeriod').value);
  fd.append('due_date', $('#exDue').value);
  try {
    const r = await api('/api/admin/excel/generate', { method: 'POST', body: fd });
    let msg = `고지서 ${r.created}건 생성 (세대정보 매칭 ${r.matched}건)`;
    if (r.unmatched.length) msg += ` / 미매칭: ${r.unmatched.join(', ')}`;
    toast(msg);
    $('#blBuilding').value = $('#exBuilding').value;
    $('#blPeriod').value = $('#exPeriod').value;
    await renderBills();
  } catch (e) { toast(e.message, true); }
}

async function renderBills() {
  const params = new URLSearchParams();
  if ($('#blBuilding').value) params.set('building_id', $('#blBuilding').value);
  if ($('#blPeriod').value) params.set('period', $('#blPeriod').value);
  if ($('#blStatus').value) params.set('status', $('#blStatus').value);
  const bills = await api('/api/admin/bills?' + params);
  const rows = bills.map(b => `
    <tr>
      <td><input type="checkbox" class="billChk" value="${b.id}"></td>
      <td>${esc(b.building_name)}<div class="muted small">${esc(b.period)}</div></td>
      <td>${b.dong ? esc(b.dong) + '동 ' : ''}${esc(b.ho)}호
        <div class="muted small">${esc(b.tenant_name || b.owner_name || '')}</div></td>
      <td class="num"><strong>${won(b.total)}</strong></td>
      <td>${b.status === 'paid' ? '<span class="badge green">납부완료</span>' : '<span class="badge red">미납</span>'}</td>
      <td>
        <button class="btn small secondary" onclick="copyText(location.origin + '/bill.html?t=${b.token}')">URL 복사</button>
        <button class="btn small ghost" onclick="window.open('/bill.html?t=${b.token}')">보기</button>
        <button class="btn small danger" onclick="delBill(${b.id})">삭제</button>
      </td>
    </tr>`).join('');
  $('#billTable').innerHTML = `<table>
    <thead><tr><th><input type="checkbox" onchange="$all('.billChk').forEach(c=>c.checked=this.checked)"></th>
    <th>빌라/월</th><th>세대</th><th>금액</th><th>상태</th><th>발송·관리</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="muted center">고지서가 없습니다. 엑셀을 업로드해 생성하세요.</td></tr>'}</tbody></table>`;
}

async function sendBills() {
  const ids = $all('.billChk:checked').map(c => Number(c.value));
  if (!ids.length) return toast('발송할 고지서를 선택하세요.', true);
  try {
    const r = await api('/api/admin/bills/send', { method: 'POST', body: { bill_ids: ids, to: $('#blTo').value } });
    let msg = `문자 ${r.sent}건 발송 완료`;
    if (r.noPhone.length) msg += ` / 전화번호 없음: ${r.noPhone.join(', ')}`;
    toast(msg);
  } catch (e) { toast(e.message, true); }
}

async function delBill(id) {
  if (!confirm('고지서를 삭제할까요?')) return;
  await api('/api/admin/bills/' + id, { method: 'DELETE' });
  renderBills();
}

async function deletePeriodBills() {
  const bid = $('#blBuilding').value, period = $('#blPeriod').value;
  if (!bid || !period) return toast('빌라와 부과 년월을 먼저 선택하세요.', true);
  if (!confirm(`${buildingName(bid)} ${period} 고지서를 전체 삭제할까요?`)) return;
  const r = await api(`/api/admin/bills?building_id=${bid}&period=${period}`, { method: 'DELETE' });
  toast(`${r.deleted}건 삭제되었습니다.`);
  renderBills();
}

// ══════════════ 영수증·계산서 ══════════════
async function tabReceipts() {
  await refreshBuildings();
  const units = await api('/api/admin/units');
  const unitOpts = units.map(u =>
    `<option value="${u.id}">${esc(u.building_name)} ${u.dong ? esc(u.dong) + '동 ' : ''}${esc(u.ho)}호</option>`).join('');
  C().innerHTML = `
  <div class="card">
    <h2>현금영수증 · 전자세금계산서 발행</h2>
    <p class="muted small mb">호실을 선택하고 금액을 입력하면 즉시 발행됩니다. (데모: 발행 이력이 기록되며, 실서비스에서는 국세청 연동 API로 전송됩니다)</p>
    <div class="row">
      <div><label>호실</label><select id="rUnit"><option value="">선택 안함</option>${unitOpts}</select></div>
      <div><label>발행 유형</label><select id="rType" onchange="$('#rTargetLabel').textContent = this.value === 'cash' ? '휴대폰번호' : '사업자등록번호'">
        <option value="cash">현금영수증</option><option value="tax">전자세금계산서</option></select></div>
      <div><label>금액 *</label><input id="rAmount" inputmode="numeric" placeholder="원"></div>
    </div>
    <div class="row">
      <div><label id="rTargetLabel">휴대폰번호</label><input id="rTarget" placeholder="숫자만 입력"></div>
      <div><label>수취인/상호</label><input id="rName" placeholder="(선택)"></div>
      <button class="btn fixed" onclick="issueReceipt()">발행하기</button>
    </div>
  </div>
  <div class="card"><h2>발행 이력</h2><div class="table-wrap" id="rTable"></div></div>
  <div class="card"><h2>납부 내역</h2><div class="table-wrap" id="pTable"></div></div>`;
  await renderReceipts();
  await renderPayments();
}

async function renderReceipts() {
  const rows = (await api('/api/admin/receipts')).map(r => `
    <tr><td>${r.doc_no}</td>
    <td>${r.type === 'cash' ? '<span class="badge blue">현금영수증</span>' : '<span class="badge amber">세금계산서</span>'}</td>
    <td>${r.building_name ? esc(r.building_name) + ' ' + (r.dong ? esc(r.dong) + '동 ' : '') + esc(r.ho) + '호' : '-'}</td>
    <td class="num">${won(r.amount)}</td><td>${esc(r.target)}<div class="muted small">${esc(r.target_name)}</div></td>
    <td class="small muted">${esc(r.created_at)}</td></tr>`).join('');
  $('#rTable').innerHTML = `<table><thead><tr><th>발행번호</th><th>유형</th><th>호실</th><th>금액</th><th>대상</th><th>발행일</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="muted center">발행 이력이 없습니다.</td></tr>'}</tbody></table>`;
}

async function renderPayments() {
  const rows = (await api('/api/admin/payments')).map(p => `
    <tr><td>${esc(p.building_name)} ${p.dong ? esc(p.dong) + '동 ' : ''}${esc(p.ho)}호</td>
    <td>${esc(p.period)}</td><td>${p.method === 'card' ? '카드' : '계좌'} <span class="muted small">${esc(p.method_label)}</span></td>
    <td class="num">${won(p.amount)}</td><td class="small muted">${esc(p.created_at)}</td></tr>`).join('');
  $('#pTable').innerHTML = `<table><thead><tr><th>세대</th><th>부과월</th><th>결제수단</th><th>금액</th><th>결제일</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="muted center">납부 내역이 없습니다.</td></tr>'}</tbody></table>`;
}

async function issueReceipt() {
  try {
    const r = await api('/api/admin/receipts', { method: 'POST', body: {
      unit_id: $('#rUnit').value || null, type: $('#rType').value,
      amount: $('#rAmount').value, target: $('#rTarget').value, target_name: $('#rName').value,
    }});
    toast(`발행 완료 (문서번호: ${r.doc_no})`);
    renderReceipts();
  } catch (e) { toast(e.message, true); }
}

// ══════════════ 전자투표 ══════════════
async function tabVotes() {
  await refreshBuildings();
  C().innerHTML = `
  <div class="card">
    <h2>전자투표 만들기</h2>
    <p class="muted small mb">입주민은 휴대폰 인증(등록된 소유자/임차인 번호) 후 1인 1표로 참여하며, 인원수 기준으로 집계됩니다.</p>
    <div class="row">
      <div><label>빌라 *</label><select id="vBuilding">${buildingOptions()}</select></div>
      <div><label>마감 일시 *</label><input id="vEnds" type="datetime-local"></div>
    </div>
    <label>안건 제목 *</label><input id="vTitle" placeholder="예: 옥상 방수공사 진행의 건">
    <label>안건 설명</label><textarea id="vDesc" placeholder="안건 상세 설명"></textarea>
    <button class="btn mt" onclick="addVote()">투표 생성</button>
  </div>
  <div id="voteList"></div>`;
  await renderVotes();
}

async function renderVotes() {
  const votes = await api('/api/admin/votes');
  $('#voteList').innerHTML = votes.length ? votes.map(v => `
    <div class="card">
      <div class="row" style="align-items:center; justify-content:space-between">
        <div><strong>${esc(v.title)}</strong> <span class="muted small">${esc(v.building_name)} · 마감 ${esc(v.ends_at)}</span></div>
        <span class="badge ${v.status === 'open' ? 'blue' : 'gray'} fixed">${v.status === 'open' ? '진행중' : '마감'}</span>
      </div>
      <p class="small mt">찬성 <strong style="color:var(--success)">${v.agree}</strong> · 반대 <strong style="color:var(--danger)">${v.disagree}</strong> · 기권 ${v.abstain} (총 ${v.ballot_count}명)</p>
      <div class="row mt">
        <button class="btn small secondary fixed" onclick="copyText(location.origin + '/vote.html?t=${v.token}')">투표 URL 복사</button>
        <button class="btn small fixed" onclick="sendVote(${v.id})">전 세대 문자 발송</button>
        ${v.status === 'open' ? `<button class="btn small ghost fixed" onclick="closeVote(${v.id})">마감하기</button>` : ''}
        <button class="btn small danger fixed" onclick="delVote(${v.id})">삭제</button>
      </div>
    </div>`).join('') : '<div class="card center muted">생성된 투표가 없습니다.</div>';
}

async function addVote() {
  try {
    const r = await api('/api/admin/votes', { method: 'POST', body: {
      building_id: $('#vBuilding').value, title: $('#vTitle').value.trim(),
      description: $('#vDesc').value.trim(), ends_at: $('#vEnds').value.replace('T', ' '),
    }});
    toast('투표가 생성되었습니다.');
    copyText(r.link);
    renderVotes();
  } catch (e) { toast(e.message, true); }
}
async function sendVote(id) {
  const r = await api(`/api/admin/votes/${id}/send`, { method: 'POST' });
  toast(`문자 ${r.sent}건 발송 완료`);
}
async function closeVote(id) {
  if (!confirm('투표를 마감할까요?')) return;
  await api(`/api/admin/votes/${id}/close`, { method: 'POST' });
  renderVotes();
}
async function delVote(id) {
  if (!confirm('투표와 투표 결과가 삭제됩니다. 계속할까요?')) return;
  await api('/api/admin/votes/' + id, { method: 'DELETE' });
  renderVotes();
}

// ══════════════ 차량·QR ══════════════
async function tabVehicles() {
  await refreshBuildings();
  C().innerHTML = `
  <div class="card">
    <h2>입주민 차량 등록 · QR 발급</h2>
    <div class="row">
      <div><label>빌라 *</label><select id="vhBuilding">${buildingOptions()}</select></div>
      <div><label>동</label><input id="vhDong"></div>
      <div><label>호수</label><input id="vhHo"></div>
    </div>
    <div class="row">
      <div><label>차량번호 *</label><input id="vhPlate" placeholder="예: 12가3456"></div>
      <div><label>차종</label><input id="vhModel" placeholder="예: 아반떼 흰색"></div>
      <div><label>연락처</label><input id="vhPhone" placeholder="010-0000-0000"></div>
      <button class="btn fixed" onclick="addVehicle()">등록 + QR 발급</button>
    </div>
  </div>
  <div class="card"><h2>등록 차량</h2><div class="table-wrap" id="vhTable"></div></div>`;
  await renderVehicles();
}

async function renderVehicles() {
  const rows = (await api('/api/admin/vehicles')).map(v => `
    <tr><td><strong>${esc(v.plate)}</strong><div class="muted small">${esc(v.model)}</div></td>
    <td>${esc(v.building_name)} ${v.dong ? esc(v.dong) + '동 ' : ''}${v.ho ? esc(v.ho) + '호' : ''}</td>
    <td class="small">${esc(v.phone)}</td>
    <td>
      <button class="btn small secondary" onclick="window.open('/vehicle.html?t=${v.token}')">QR 보기</button>
      <button class="btn small ghost" onclick="copyText(location.origin + '/vehicle.html?t=${v.token}')">URL 복사</button>
      <button class="btn small danger" onclick="delVehicle(${v.id})">삭제</button>
    </td></tr>`).join('');
  $('#vhTable').innerHTML = `<table><thead><tr><th>차량</th><th>세대</th><th>연락처</th><th>QR·관리</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4" class="muted center">등록된 차량이 없습니다.</td></tr>'}</tbody></table>`;
}

async function addVehicle() {
  try {
    await api('/api/admin/vehicles', { method: 'POST', body: {
      building_id: $('#vhBuilding').value, dong: $('#vhDong').value.trim(), ho: $('#vhHo').value.trim(),
      plate: $('#vhPlate').value.trim(), model: $('#vhModel').value.trim(), phone: $('#vhPhone').value.trim(),
    }});
    toast('차량이 등록되었습니다. QR 보기를 눌러 출력·전달하세요.');
    renderVehicles();
  } catch (e) { toast(e.message, true); }
}
async function delVehicle(id) {
  if (!confirm('차량 등록을 삭제할까요?')) return;
  await api('/api/admin/vehicles/' + id, { method: 'DELETE' });
  renderVehicles();
}

// ══════════════ 점검표 ══════════════
const CK_TYPE = { fire: ['소방', 'red'], cleaning: ['청소', 'blue'], elevator: ['승강기', 'amber'] };

async function tabChecklists() {
  await refreshBuildings();
  C().innerHTML = `
  <div class="card">
    <h2>협력사 점검표 요청</h2>
    <p class="muted small mb">협력사에 URL을 보내면, 협력사가 링크에서 점검 결과를 입력·제출합니다. 연락처를 입력하면 문자로도 발송됩니다.</p>
    <div class="row">
      <div><label>빌라 *</label><select id="ckBuilding">${buildingOptions()}</select></div>
      <div><label>점검 유형 *</label><select id="ckType">
        <option value="fire">소방</option><option value="cleaning">청소</option><option value="elevator">승강기</option></select></div>
      <div><label>협력사명 *</label><input id="ckPartner" placeholder="예: OO소방안전"></div>
      <div><label>협력사 연락처</label><input id="ckPhone" placeholder="010-0000-0000"></div>
      <button class="btn fixed" onclick="addChecklist()">요청 생성</button>
    </div>
  </div>
  <div id="ckList"></div>`;
  await renderChecklists();
}

async function renderChecklists() {
  const rows = await api('/api/admin/checklists');
  $('#ckList').innerHTML = rows.length ? rows.map(c => {
    const [label, color] = CK_TYPE[c.type] || [c.type, 'gray'];
    return `
    <div class="card">
      <div class="row" style="align-items:center; justify-content:space-between">
        <div><span class="badge ${color}">${label}</span> <strong>${esc(c.building_name)}</strong>
          <span class="muted small">· ${esc(c.partner_name)} · 요청일 ${esc(c.created_at)}</span></div>
        <span class="badge ${c.status === 'submitted' ? 'green' : 'amber'} fixed">${c.status === 'submitted' ? '제출완료' : '작성 대기'}</span>
      </div>
      ${c.status === 'submitted' ? `<p class="small mt muted">점검자 ${esc(c.inspector)} · 제출 ${esc(c.submitted_at)}</p>` : ''}
      <div class="row mt">
        <button class="btn small secondary fixed" onclick="copyText(location.origin + '/checklist.html?t=${c.token}')">URL 복사</button>
        <button class="btn small ghost fixed" onclick="window.open('/checklist.html?t=${c.token}')">${c.status === 'submitted' ? '결과 보기' : '양식 보기'}</button>
        <button class="btn small danger fixed" onclick="delChecklist(${c.id})">삭제</button>
      </div>
    </div>`;
  }).join('') : '<div class="card center muted">요청된 점검표가 없습니다.</div>';
}

async function addChecklist() {
  try {
    const r = await api('/api/admin/checklists', { method: 'POST', body: {
      building_id: $('#ckBuilding').value, type: $('#ckType').value,
      partner_name: $('#ckPartner').value.trim(), partner_phone: $('#ckPhone').value.trim(),
    }});
    toast('점검표 요청이 생성되었습니다.');
    copyText(r.link);
    renderChecklists();
  } catch (e) { toast(e.message, true); }
}
async function delChecklist(id) {
  if (!confirm('점검표를 삭제할까요?')) return;
  await api('/api/admin/checklists/' + id, { method: 'DELETE' });
  renderChecklists();
}

// ══════════════ 현장순회 ══════════════
async function tabPatrols() {
  await refreshBuildings();
  C().innerHTML = `
  <div class="card">
    <h2>현장 순회 점검 기록</h2>
    <p class="muted small mb">현장에서 특이사항을 사진과 함께 기록하세요. (휴대폰에서 촬영 후 바로 업로드 가능)</p>
    <div class="row">
      <div><label>빌라 *</label><select id="ptBuilding">${buildingOptions()}</select></div>
      <div><label>점검자 *</label><input id="ptStaff" placeholder="직원 이름"></div>
    </div>
    <label>특이사항</label><textarea id="ptNote" placeholder="예: 지하주차장 누수 발견, 3층 복도 전등 교체 필요"></textarea>
    <label>사진</label><input type="file" id="ptPhoto" accept="image/*" capture="environment">
    <button class="btn mt" onclick="addPatrol()">기록 저장</button>
  </div>
  <div class="card"><h2>순회 기록</h2><div class="table-wrap" id="ptTable"></div></div>`;
  await renderPatrols();
}

async function renderPatrols() {
  const rows = (await api('/api/admin/patrols')).map(p => `
    <tr><td>${p.photo_path ? `<a href="${p.photo_path}" target="_blank"><img class="photo-thumb" src="${p.photo_path}"></a>` : '<span class="muted small">사진 없음</span>'}</td>
    <td>${esc(p.building_name)}</td><td>${esc(p.staff_name)}</td>
    <td class="small" style="white-space:pre-wrap">${esc(p.note)}</td>
    <td class="small muted">${esc(p.created_at)}</td>
    <td><button class="btn small danger" onclick="delPatrol(${p.id})">삭제</button></td></tr>`).join('');
  $('#ptTable').innerHTML = `<table><thead><tr><th>사진</th><th>빌라</th><th>점검자</th><th>특이사항</th><th>일시</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="muted center">순회 기록이 없습니다.</td></tr>'}</tbody></table>`;
}

async function addPatrol() {
  if (!$('#ptBuilding').value || !$('#ptStaff').value.trim()) return toast('빌라와 점검자 이름을 입력하세요.', true);
  const fd = new FormData();
  fd.append('building_id', $('#ptBuilding').value);
  fd.append('staff_name', $('#ptStaff').value.trim());
  fd.append('note', $('#ptNote').value.trim());
  const f = $('#ptPhoto').files[0];
  if (f) fd.append('photo', f);
  try {
    await api('/api/admin/patrols', { method: 'POST', body: fd });
    toast('순회 기록이 저장되었습니다.');
    $('#ptNote').value = ''; $('#ptPhoto').value = '';
    renderPatrols();
  } catch (e) { toast(e.message, true); }
}
async function delPatrol(id) {
  if (!confirm('기록을 삭제할까요?')) return;
  await api('/api/admin/patrols/' + id, { method: 'DELETE' });
  renderPatrols();
}

// ══════════════ 공지 ══════════════
async function tabNotices() {
  await refreshBuildings();
  C().innerHTML = `
  <div class="card">
    <h2>공지사항 등록</h2>
    <div class="row">
      <div><label>대상 빌라</label><select id="nBuilding">${buildingOptions(null, true)}</select></div>
      <div class="fixed" style="align-self:flex-end"><label style="display:inline"><input type="checkbox" id="nSms" style="width:auto"> 전 세대 문자 발송</label></div>
    </div>
    <label>제목 *</label><input id="nTitle" placeholder="예: 정화조 청소 안내 (8/15 오전)">
    <label>내용 *</label><textarea id="nBody" placeholder="공지 내용"></textarea>
    <button class="btn mt" onclick="addNotice()">공지 등록</button>
  </div>
  <div id="noticeList"></div>`;
  await renderNotices();
}

async function renderNotices() {
  const rows = await api('/api/admin/notices');
  $('#noticeList').innerHTML = rows.length ? rows.map(n => `
    <div class="card">
      <div class="row" style="align-items:center; justify-content:space-between">
        <strong>${esc(n.title)}</strong>
        <button class="btn small danger fixed" onclick="delNotice(${n.id})">삭제</button>
      </div>
      <p class="muted small">${n.building_name ? esc(n.building_name) : '전체'} · ${esc(n.created_at)}</p>
      <p class="small mt" style="white-space:pre-wrap">${esc(n.body)}</p>
    </div>`).join('') : '<div class="card center muted">등록된 공지가 없습니다.</div>';
}

async function addNotice() {
  try {
    const r = await api('/api/admin/notices', { method: 'POST', body: {
      building_id: $('#nBuilding').value || null, title: $('#nTitle').value.trim(),
      body: $('#nBody').value.trim(), send_sms: $('#nSms').checked,
    }});
    toast('공지가 등록되었습니다.' + (r.sent ? ` (문자 ${r.sent}건 발송)` : ''));
    $('#nTitle').value = ''; $('#nBody').value = '';
    renderNotices();
  } catch (e) { toast(e.message, true); }
}
async function delNotice(id) {
  if (!confirm('공지를 삭제할까요?')) return;
  await api('/api/admin/notices/' + id, { method: 'DELETE' });
  renderNotices();
}

// ══════════════ 민원 ══════════════
const CP_STATUS = { open: ['접수됨', 'amber'], answered: ['답변완료', 'green'], closed: ['처리완료', 'gray'] };

async function tabComplaints() {
  C().innerHTML = `<div id="cpList"></div>`;
  const rows = await api('/api/admin/complaints');
  $('#cpList').innerHTML = rows.length ? rows.map(c => {
    const [label, color] = CP_STATUS[c.status] || ['접수됨', 'amber'];
    return `
    <div class="card">
      <div class="row" style="align-items:center; justify-content:space-between">
        <strong>${esc(c.title)}</strong>
        <span class="badge ${color} fixed">${label}</span>
      </div>
      <p class="muted small">${c.building_name ? esc(c.building_name) : ''} ${esc(c.unit_label)} · ${esc(c.name)} ${esc(c.phone)} · ${esc(c.created_at)}</p>
      <p class="small mt" style="white-space:pre-wrap">${esc(c.body)}</p>
      <hr class="divider">
      <label>답변</label>
      <textarea id="ans-${c.id}" placeholder="답변 내용">${esc(c.answer)}</textarea>
      <div class="row mt">
        <button class="btn small fixed" onclick="answerComplaint(${c.id}, 'answered')">답변 등록</button>
        <button class="btn small ghost fixed" onclick="answerComplaint(${c.id}, 'closed')">처리 완료로 종결</button>
      </div>
    </div>`;
  }).join('') : '<div class="card center muted">접수된 민원이 없습니다.</div>';
}

async function answerComplaint(id, status) {
  try {
    await api(`/api/admin/complaints/${id}/answer`, { method: 'POST', body: { answer: $('#ans-' + id).value, status } });
    toast('처리되었습니다.');
    tabComplaints();
  } catch (e) { toast(e.message, true); }
}

// ══════════════ 문자 이력 ══════════════
const SMS_KIND = { bill: '고지서', vote: '투표', notice: '공지', checklist: '점검표', etc: '기타' };

async function tabSms() {
  const rows = (await api('/api/admin/sms')).map(s => `
    <tr><td><span class="badge gray">${SMS_KIND[s.kind] || s.kind}</span></td>
    <td>${esc(s.phone)}</td><td class="small">${esc(s.message)}${s.link ? `<div><a href="${esc(s.link)}" target="_blank" class="small">${esc(s.link)}</a></div>` : ''}</td>
    <td class="small muted">${esc(s.created_at)}</td></tr>`).join('');
  C().innerHTML = `
  <div class="card">
    <h2>문자 발송 이력</h2>
    <p class="muted small mb">데모 모드에서는 실제 문자가 발송되지 않고 이력만 기록됩니다. 실서비스 전환 시 SMS 발송 API(알리고, 솔라피 등)를 연동하세요.</p>
    <div class="table-wrap"><table><thead><tr><th>구분</th><th>수신번호</th><th>내용</th><th>발송일시</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4" class="muted center">발송 이력이 없습니다.</td></tr>'}</tbody></table></div>
  </div>`;
}

// ══════════════ 설정 ══════════════
async function tabSettings() {
  C().innerHTML = `
  <div class="card narrow">
    <h2>비밀번호 변경</h2>
    <label>현재 비밀번호</label><input id="pwCur" type="password">
    <label>새 비밀번호 (8자 이상)</label><input id="pwNew" type="password">
    <button class="btn mt" onclick="changePw()">변경하기</button>
  </div>`;
}

async function changePw() {
  try {
    await api('/api/admin/password', { method: 'POST', body: { current: $('#pwCur').value, next: $('#pwNew').value } });
    toast('비밀번호가 변경되었습니다.');
    $('#pwCur').value = ''; $('#pwNew').value = '';
  } catch (e) { toast(e.message, true); }
}

const TABS = {
  dashboard: tabDashboard, buildings: tabBuildings, bills: tabBills, receipts: tabReceipts,
  votes: tabVotes, vehicles: tabVehicles, checklists: tabChecklists, patrols: tabPatrols,
  notices: tabNotices, complaints: tabComplaints, sms: tabSms, settings: tabSettings,
};

boot();
