// 彈窗共用的介面元件:圖示、提示、選單、對話框
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* 圖示來自 Lucide(https://lucide.dev),部分經過修改。ISC License
   Copyright (c) Lucide Icons and Contributors(部分源自 Feather,MIT License,Copyright (c) Cole Bemis)
   Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
   granted, provided that the above copyright notice and this permission notice appear in all copies.
   THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
   IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
   INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
   AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
   PERFORMANCE OF THIS SOFTWARE. */
const ICONS = {
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".6" fill="currentColor"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="3"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  note: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 13h4M10 17h4"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c4.5 0 8.3 2.9 9.94 7a10.7 10.7 0 0 1-1.7 2.9"/><path d="M6.61 6.61A10.74 10.74 0 0 0 2.06 12c1.64 4.1 5.44 7 9.94 7a10.4 10.4 0 0 0 5.39-1.61"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="m2 2 20 20"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="3"/><path d="M4 16c-1.1 0-2-.9-2-2V5a3 3 0 0 1 3-3h9c1.1 0 2 .9 2 2"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  set: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  sparkle: '<path d="M9.94 14.06 8 20l-1.94-5.94L0 12l6.06-2.06L8 4l1.94 5.94L16 12z" transform="translate(3 0)"/><path d="M20 3v4M18 5h4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  plane: '<path d="M21 3 3 10.5l6.5 2.5L12 20l2.5-6.5z"/><path d="m9.5 13 5-5"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/>',
  game: '<rect x="2" y="7" width="20" height="11" rx="5.5"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="15.5" cy="11.5" r=".6"/><circle cx="18" cy="13.5" r=".6"/>',
  brief: '<rect x="2" y="7" width="20" height="14" rx="3"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20"/>',
  star: '<path d="m12 2.5 3 6.5 7 .8-5.2 4.8 1.4 6.9L12 18l-6.2 3.5 1.4-6.9L2 9.8 9 9z"/>',
  cloud: '<path d="M18 18a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.6 9.2 4.5 4.5 0 0 0 7 18z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  passkey: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a5 5 0 0 1 5-5h4"/><circle cx="18" cy="14" r="2.5"/><path d="M18 16.5V22l2-1.5-2-1.5"/>',
};
export const ic = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24">${ICONS[name] || ICONS.folder}</svg>`;

export const fmtTime = (t) => (t ? new Date(t).toLocaleString('zh-TW', { hour12: false }) : '—');

// 用 popover 顯示在最上層,對話框打開時也看得到
export function toast(text) {
  const n = $('#toast');
  n.innerHTML = ic('check', 16) + esc(text);
  n.hidePopover();
  n.showPopover();
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => n.hidePopover(), 1800);
}
export async function copy(text, msg = '已複製 ✨') {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('沒有複製成功,請再點一次'); }
}

// ---------- 選單:entries = [{ icon, label, fn }] ----------
export const closeMenu = () => $('.pop')?.remove();
export function openMenu(anchor, entries) {
  const again = $('.pop')?.anchor === anchor; // 再按一次同一個按鈕就收起
  closeMenu();
  if (again) return;
  const n = Object.assign(document.createElement('div'), { className: 'pop', anchor });
  n.innerHTML = entries.map((e, i) => `<button data-i="${i}">${ic(e.icon, 17)}${esc(e.label)}</button>`).join('');
  n.onclick = (e) => { const b = e.target.closest('button'); if (b) { closeMenu(); entries[b.dataset.i].fn(); } };
  document.body.append(n);
  const r = anchor.getBoundingClientRect();
  n.style.top = r.bottom + 6 + 'px';
  n.style.maxHeight = innerHeight - r.bottom - 14 + 'px';
  n.style.left = Math.max(8, Math.min(r.right, innerWidth - 8) - n.offsetWidth) + 'px';
}
// 點別的地方就收起
document.addEventListener('click', (e) => { if (!$('.pop')?.anchor.contains(e.target)) closeMenu(); });

// ---------- 對話框 ----------
function openDialog(cls, html) {
  const d = Object.assign(document.createElement('dialog'), { className: cls, innerHTML: html });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
const head = (icon, title, body, danger) => `<div class="ei ${danger ? 'bad' : ''}">${ic(icon, 22)}</div><h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}`;

// 確認視窗,回傳 true/false。no 設成空字串就只有一個按鈕(純提醒);alt 是另一個選項,選它回傳 'alt'
export function ask({ title, body, ok = '確定', no = '取消', alt, danger, icon = 'key' }) {
  const button = (value, text, cls = '') => (text ? `<button class="btn ${cls}" value="${value}">${esc(text)}</button>` : '');
  const d = openDialog('ask', `${head(icon, title, body, danger)}<div class="acts">${button('', no)}${button('alt', alt)}${button('ok', ok, danger ? 'del' : 'primary')}</div>`);
  if (!danger) $('[value=ok]', d).focus();
  d.onclick = (e) => { const b = e.target.closest('button'); if (b) d.close(b.value); };
  return new Promise((res) => { d.addEventListener('close', () => res(d.returnValue === 'alt' ? 'alt' : d.returnValue === 'ok')); });
}
export const tell = (title, body, icon) => ask({ title, body, icon, ok: '知道了', no: '' });

// 輸入密碼的視窗。submit(密碼) 丟出錯誤時顯示訊息並留在原地;成功回傳其結果,取消回傳 undefined
export function askPassword({ title, body, ok, twice, submit }) {
  const input = (hint) => `<input class="inp" type="password" placeholder="${hint}" autocomplete="off">`;
  const d = openDialog('ask', `<form>${head('lock', title, body)}${input('備份密碼')}${twice ? input('再輸入一次') : ''}
    <div class="perr"></div><div class="acts"><button type="button" class="btn">取消</button><button class="btn primary">${esc(ok)}</button></div></form>`);
  const [pw, again] = d.querySelectorAll('input'), [no, go] = d.querySelectorAll('button');
  const err = (t) => { $('.perr', d).textContent = t; };
  let out;
  no.onclick = () => d.close();
  $('form', d).onsubmit = async (e) => {
    e.preventDefault();
    if (twice && pw.value.length < 8) return err('至少要 8 個字');
    if (twice && pw.value !== again.value) return err('兩次輸入的不一樣');
    go.disabled = true;
    err('');
    try { out = await submit(pw.value); d.close(); } catch (x) { err(x.message); go.disabled = false; }
  };
  return new Promise((res) => { d.addEventListener('close', () => res(out)); });
}

// 內容會變動的視窗:draw() 回傳 HTML;按下 [data-do=名稱] 就執行 actions[名稱](按鈕, 視窗),做完重畫。
// data-do="close" 或點視窗外面會關閉
export function sheet(draw, actions) {
  const d = openDialog('sheet', draw());
  d.onclick = async (e) => {
    const b = e.target.closest('[data-do]'), r = d.getBoundingClientRect();
    if (b?.dataset.do === 'close' || (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom))) return d.close();
    if (!b) return;
    b.disabled = true;
    await actions[b.dataset.do](b, d);
    if (d.open) d.innerHTML = draw();
  };
  return d;
}
