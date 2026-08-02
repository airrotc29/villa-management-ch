// 공통 유틸 (모든 페이지에서 사용)
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return [...(root || document).querySelectorAll(sel)]; }

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function won(n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; }

function toast(msg, isError) {
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' error' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(path, opts = {}) {
  const init = { headers: {}, ...opts };
  if (init.body && !(init.body instanceof FormData)) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(init.body);
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch (e) { /* 비JSON 응답 */ }
  if (!res.ok) {
    const msg = (data && data.error) || `요청 실패 (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function qs(name) {
  return new URLSearchParams(location.search).get(name);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('링크가 복사되었습니다.');
  } catch (e) {
    prompt('아래 링크를 복사하세요:', text);
  }
}
