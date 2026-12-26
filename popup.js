// 彈窗主畫面:資料夾、列表、詳情、編輯、密碼產生器
import { fixUrl, genPassword, hostOf, hostsOf, idsOf, isMail, loginsFor, mainId, splitIds, toUrl, totpCode } from './lib.js';
import { FOLDER_COLORS, newFolder, newLogin, TRASH_DAYS, trashLogin, trashPasskey } from './store.js';
import { fetchIcon, loadIcons, saveIcons } from './favicon.js';
import { $, ask, closeMenu, copy, esc, fmtTime, ic, openMenu, sheet, toast } from './ui.js';
import { change, FULL, load, onChange, S } from './state.js';
import { openFull, openSettings, paintSettingsButton, runTask } from './settings.js';

document.documentElement.classList.toggle('full', FULL);

const FOLDER_ICONS = ['folder', 'phone', 'plane', 'cart', 'game', 'brief', 'star', 'cloud', 'mail', 'heart', 'book', 'code', 'globe', 'lock'];
const AVATAR_COLORS = [['#FDEEF3', '#B9506F'], ['#E7F5FC', '#2F7396'], ['#FDF4DC', '#98731B'], ['#E3F6EC', '#3C8C69'], ['#F0E9F8', '#7A56A0'], ['#FDEBE0', '#B0683B']];

const passkeysOf = (l) => S.passkeys.filter((p) => p.loginId === l.id);
const folderOf = (l) => S.folders.find((f) => f.id === l.folderId);
const inFolder = (l) => !S.folder || (folderOf(l)?.id || 'none') === S.folder;
const lastTouched = (l) => Math.max(l.lastFill || 0, l.modified || 0, l.created || 0);
function visibleLogins() {
  const q = S.query.trim().toLowerCase();
  return S.logins.filter((l) => inFolder(l) && [l.name, l.username, l.email, ...l.urls].join(' ').toLowerCase().includes(q))
    .sort((a, b) => lastTouched(b) - lastTouched(a) || a.name.localeCompare(b.name, 'zh'));
}

// ---------- 畫面 ----------
function render() {
  document.body.classList.toggle('mask', S.mask);
  $('#btn-mask').innerHTML = ic(S.mask ? 'eyeoff' : 'eye');
  $('#btn-mask').classList.toggle('on', S.mask);
  $('#btn-mask').title = S.mask ? '隱私遮罩:開(滑過可偷看)' : '隱私遮罩:關';
  $('#btn-gen').classList.toggle('on', S.gen);
  paintSettingsButton();
  if (!S.logins.some((l) => l.id === S.selected)) S.selected = (loginsFor(visibleLogins(), S.host)[0] || visibleLogins()[0] || S.logins[0])?.id;
  renderFolders();
  renderList();
  if (S.editing) { if (form.of !== S.editing || !$('.edit')) renderEdit(); } // 表單已經在畫面上就不重畫,以免清掉輸入
  else if (S.gen) renderGenerator();
  else renderDetail();
  if (!FULL) saveView();
}

// 小彈窗點到外面就會關掉,所以記住看到哪裡(只在記憶體),30 分鐘內再打開就回到原處。
// 換到另一個有存帳號的網站時,改為顯示那個網站的帳號
const RESUME_MS = 30 * 60000;
const saveView = () => chrome.storage.session.set({ view: { t: Date.now(), host: S.host, selected: S.selected, folder: S.folder, query: S.query } });
function resumeView(v) {
  if (!v || Date.now() - v.t > RESUME_MS || (v.host !== S.host && loginsFor(S.logins, S.host).length)) return;
  S.selected = v.selected;
  S.query = $('#q').value = v.query;
  if (v.folder === 'none' || S.folders.some((f) => f.id === v.folder)) S.folder = v.folder;
  render();
  $('.item.on')?.scrollIntoView({ block: 'nearest' });
}

function renderFolders() {
  const folder = (id, icon, color, name, count, own) => `<div class="folder ${!S.gen && S.folder === id ? 'on' : ''}" data-folder="${id}" ${own ? 'draggable="true"' : ''}>
    <button data-do="folder"><span class="chip" style="background:${color}">${ic(icon, 15)}</span><b>${esc(name)}</b><small>${count}</small></button>
    ${own ? `<button class="cb" data-do="editFolder" title="編輯資料夾">${ic('edit', 13)}</button>` : ''}</div>`;
  $('#side').innerHTML = `<div class="side-head">資料夾<button class="cb" data-do="newFolder" title="新增資料夾">${ic('plus', 15)}</button></div>
    ${folder('', 'key', 'var(--soft)', '全部', S.logins.length)}
    ${S.folders.map((f) => folder(f.id, f.icon, f.color + '44', f.name, S.logins.filter((l) => l.folderId === f.id).length, true)).join('')}
    ${folder('none', 'folder', 'var(--line)', '其他', S.logins.filter((l) => !folderOf(l)).length)}
    ${S.folders.length ? '' : '<div class="hint">按 + 建立資料夾,把鑰匙分門別類吧</div>'}`;
}

const kindOf = (v) => (isMail(v) ? '電郵' : '用戶名');
const copyId = (v) => copy(v, `${kindOf(v)}已複製 ✨`);
const emptyHtml = (title, text) => `<div class="empty"><div class="ei">${ic('key', 24)}</div><b>${title}</b>${text}</div>`;
function avatar(l) {
  const host = hostsOf(l)[0] || '', src = icons[host]?.d;
  const [bg, fg] = AVATAR_COLORS[[...l.name].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 0) % AVATAR_COLORS.length];
  return `<div class="av" data-host="${esc(host)}" style="background:${src ? '#fff' : bg};color:${fg}">${src ? `<img src="${esc(src)}" alt="">` : esc([...l.name.trim()][0] || '?')}</div>`;
}
function itemHtml(l) {
  const on = S.selected === l.id && !S.editing && !S.gen;
  return `<div class="item ${on ? 'on' : ''}" data-id="${l.id}" data-do="select" draggable="true">${avatar(l)}
    <div class="tx"><b>${esc(l.name)}${passkeysOf(l).length ? ic('passkey', 13) : ''}${l.totp ? ic('clock', 13) : ''}</b><small>${esc(mainId(l) || hostsOf(l)[0])}</small></div>
    ${mainId(l) ? `<button class="cb" data-do="copyId" title="複製${kindOf(mainId(l))}">${ic('user', 16)}</button>` : ''}
    ${l.password ? `<button class="cb" data-do="copyPassword" title="複製密碼">${ic('key', 16)}</button>` : ''}</div>`;
}
function renderList() {
  const list = visibleLogins();
  const here = S.query || S.folder ? [] : loginsFor(list, S.host); // 目前網站的帳號置頂
  const rest = list.filter((l) => !here.includes(l));
  $('#items').innerHTML = (here.length ? `<div class="here">目前網站${here.map(itemHtml).join('')}點一下網頁的登入框,就能自動填入喔</div>` : '') + rest.map(itemHtml).join('')
    || (S.query ? emptyHtml('暫時沒有找到這把鑰匙呢', '換個關鍵字再找找看')
      : S.folder ? emptyHtml('這個資料夾還是空的', '按上面的 + 新增一把鑰匙')
        : emptyHtml('口袋裡還空空的', '按上面的 + 新增第一把鑰匙,<br>或從右上角的設定匯入'));
  fetchMissingIcons();
}

function strength(p) {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(p)).length;
  const [text, color] = p.length < 8 || kinds < 2 ? ['偏弱', '#F08A8A'] : p.length < 12 || kinds < 3 ? ['普通', '#F7D488'] : ['很強', '#7ED4AD'];
  return `<span class="meter" style="--level:${color}">${text}</span>`;
}
// 詳情的一列;有 act 就可以點
const field = (icon, label, html, act, extra = '') => `<div class="field" ${act ? `data-do="${act}"` : ''}>${ic(icon, 17)}<div><small>${label}</small>${html}</div>${extra}</div>`;
function renderDetail() {
  const l = S.logins.find((x) => x.id === S.selected);
  if (!l) { $('#detail').innerHTML = emptyHtml('選一把鑰匙看看吧', '點左邊的項目,詳細資料會顯示在這裡'); return; }
  const f = folderOf(l), shown = S.shownPw === l.id;
  const secret = (v) => `<div class="mono secret">${esc(v)}</div>`;
  const passkey = (p) => {
    const open = S.openPk === p.id, kv = (k, v) => `<div class="kv"><span>${k}</span><span>${esc(v)}</span></div>`;
    return `<div class="pk" data-pk="${p.id}">${field('passkey', `Passkey · ${esc(p.rpId)}`, esc(p.userName || p.rpId), 'togglePasskey', ic('chev', 16))}
      ${open ? `<div class="more">${kv('憑證 ID', p.id)}${kv('用戶 ID', p.userHandle)}${kv('使用次數', p.uses || 0)}${kv('建立', fmtTime(p.created))}${kv('最後使用', fmtTime(p.lastUsed))}
        <div class="acts"><button class="btn danger" data-do="deletePasskey">${ic('trash', 15)}刪除 passkey</button></div></div>` : ''}</div>`;
  };
  $('#detail').innerHTML = `<div data-id="${l.id}">
    <div class="dh">${avatar(l)}<div class="tx"><h1>${esc(l.name)}</h1><button class="tag" data-do="move" title="移到資料夾" ${f ? `style="background:${f.color}44"` : ''}>${ic(f?.icon || 'folder', 12)}${esc(f?.name || '其他')}${ic('chev', 12)}</button></div>
      <button class="ibtn" data-do="edit" title="編輯">${ic('edit', 15)}</button><button class="ibtn" data-do="delete" title="刪除">${ic('trash', 15)}</button></div>
    <div class="cols"><div>
      ${idsOf(l).map((v, i) => field(isMail(v) ? 'mail' : 'user', kindOf(v), secret(v), i ? 'copyId2' : 'copyId')).join('')}
      ${l.password ? field('key', `密碼 ${strength(l.password)}`, shown ? secret(l.password) : `<div class="mono">${'•'.repeat(Math.min(l.password.length, 14))}</div>`, 'copyPassword',
    `<button class="cb" data-do="togglePassword" title="${shown ? '隱藏' : '顯示'}">${ic(shown ? 'eyeoff' : 'eye', 16)}</button>`) : ''}
      ${l.totp ? field('lock', '兩步驗證碼', '<div id="totp">······</div><div class="time"><i></i></div>', 'copyTotp', '<span class="sec" id="totp-sec"></span>') : ''}
      ${passkeysOf(l).map(passkey).join('')}
    </div><div>
      ${l.urls.length ? field('globe', '網址', l.urls.map((u) => `<a href="${esc(toUrl(u))}" target="_blank" rel="noopener">${esc(u)}</a>`).join('')) : ''}
      ${l.notes ? field('note', '備註', `<div class="pre">${esc(l.notes)}</div>`, 'copyNotes') : ''}
      ${field('clock', '時間', `<small>建立 ${fmtTime(l.created)}</small><small>修改 ${fmtTime(l.modified)}</small><small>填入 ${fmtTime(l.lastFill)}</small>`)}
    </div></div></div>`;
  tick();
}
// 驗證碼每秒更新
async function tick() {
  const l = S.logins.find((x) => x.id === S.selected);
  if (!$('#totp') || !l?.totp) return;
  const t = await totpCode(l.totp).catch(() => null);
  if (!$('#totp')) return; // 等待時畫面可能已經換掉
  $('#totp').textContent = t ? t.code.replace(/^(\d{3})(\d{3})$/, '$1 $2') : '金鑰無效';
  $('#totp-sec').textContent = t ? t.remaining + 's' : '';
  $('.time i').style.width = t ? (100 * t.remaining) / t.period + '%' : 0;
}
setInterval(tick, 1000);

// 網站圖示:先畫文字,背景補抓,抓到就直接換上
let icons = {}, fetching = false;
async function fetchMissingIcons() {
  if (fetching) return;
  fetching = true;
  const avatars = () => [...document.querySelectorAll('.av[data-host]')];
  const queue = [...new Set(avatars().map((a) => a.dataset.host))].filter((h) => h && (!icons[h] || icons[h].stale));
  let done = {};
  const flush = () => { const got = done; done = {}; return saveIcons(got); };
  // 同時抓 6 個,抓完一個就接下一個,不會被慢的網站卡住
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let h; (h = queue.shift());) {
      const got = await fetchIcon(h);
      icons[h] = { d: got.d || icons[h]?.d };
      if (got.d) for (const a of avatars()) if (a.dataset.host === h) { a.style.background = '#fff'; a.innerHTML = `<img src="${got.d}" alt="">`; }
      done[h] = got;
      if (Object.keys(done).length >= 10) await flush();
    }
  }));
  await flush();
  fetching = false;
}

// ---------- 密碼產生器 ----------
const G = { len: 20, symbols: true, out: '' };
const regenerate = () => { G.out = genPassword(G.len, G.symbols); };
function renderGenerator() {
  if (!G.out) regenerate();
  $('#detail').innerHTML = `<div class="dh"><h1>密碼產生器</h1></div>
    <div class="out">${esc(G.out)}</div>
    <div class="acts"><button class="btn primary" data-do="genCopy">${ic('copy', 15)}複製</button><button class="btn" data-do="genNew">${ic('refresh', 15)}換一個</button><span class="sp"></span>${strength(G.out)}</div>
    <label class="row">長度<span class="sec">${G.len}</span></label><input type="range" id="gen-len" min="8" max="48" value="${G.len}">
    <label class="row">包含符號<input type="checkbox" id="gen-symbols" ${G.symbols ? 'checked' : ''}></label>`;
}

// ---------- 編輯 ----------
const form = { of: null, was: '' }; // 目前表單屬於哪個項目、剛打開時的內容
const urlRow = (u = '') => `<div class="inps"><input class="inp mono url" value="${esc(u)}" placeholder="https://" autocomplete="off"><button class="ibtn" data-do="removeUrl" title="移除">${ic('x', 16)}</button></div>`;
function renderEdit() {
  const l = S.editing, [id = '', id2 = ''] = idsOf(l);
  const text = (id, label, value, attrs = '') => `<label class="lbl" for="f-${id}">${label}</label><input class="inp" id="f-${id}" value="${esc(value)}" autocomplete="off" ${attrs}>`;
  $('#detail').innerHTML = `<div class="edit">
    <div class="edit-head"><button class="ibtn" data-do="cancelEdit" title="返回">${ic('back')}</button><h2>${S.logins.some((x) => x.id === l.id) ? '編輯' : '新增一把鑰匙'}</h2><button class="btn primary" data-do="saveEdit" title="Ctrl+S">儲存</button></div>
    ${text('name', '名稱', l.name, 'placeholder="例如:Google"')}
    <label class="lbl" for="f-id" id="l-id"></label><div class="inps"><input class="inp id" id="f-id" value="${esc(id)}" autocomplete="off"><button class="ibtn" data-do="addId">${ic('plus', 16)}</button></div>
    <div id="more-id" ${id2 ? '' : 'hidden'}><label class="lbl" for="f-id2" id="l-id2"></label><div class="inps"><input class="inp id" id="f-id2" value="${esc(id2)}" autocomplete="off"><button class="ibtn" data-do="removeId" title="移除">${ic('x', 16)}</button></div></div>
    <label class="lbl" for="f-password">密碼</label><div class="inps"><input class="inp mono" id="f-password" type="password" value="${esc(l.password)}" autocomplete="off"><button class="ibtn" data-do="showInput" title="顯示/隱藏">${ic('eye', 17)}</button><button class="ibtn" data-do="fillGenerated" title="產生強密碼">${ic('sparkle', 17)}</button></div>
    <label class="lbl">網址</label><div id="urls">${(l.urls.length ? l.urls : ['']).map(urlRow).join('')}</div>
    <button class="btn" data-do="addUrl">${ic('plus', 15)}加入網址</button>
    ${text('totp', '兩步驗證金鑰(Base32 或 otpauth:// 連結)', l.totp)}
    <label class="lbl" for="f-folder">資料夾</label><select class="inp" id="f-folder"><option value="">其他</option>${S.folders.map((f) => `<option value="${f.id}" ${l.folderId === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
    <label class="lbl" for="f-notes">備註</label><textarea class="inp" id="f-notes">${esc(l.notes)}</textarea></div>`;
  paintIds();
  form.of = l;
  form.was = JSON.stringify(readForm());
}
// 依輸入的內容顯示是電郵還是用戶名;+ 用來加另一種
function paintIds() {
  const a = $('#f-id').value.trim(), b = $('#f-id2').value.trim(), other = a && !isMail(a) ? '電郵' : '用戶名';
  $('#l-id').textContent = a ? kindOf(a) : '電郵/用戶名';
  $('#l-id2').textContent = b ? kindOf(b) : other;
  $('[data-do=addId]').title = '加入' + other;
  $('[data-do=addId]').hidden = !$('#more-id').hidden;
}
const typedUrls = () => [...document.querySelectorAll('.url')].map((i) => i.value);
function readForm() {
  const v = (id) => $('#f-' + id).value;
  return {
    name: v('name').trim(), ...splitIds(v('id').trim(), v('id2').trim()), password: v('password'), totp: v('totp').trim(), notes: v('notes'),
    urls: typedUrls().map(fixUrl).filter(Boolean), folderId: v('folder') || undefined,
  };
}
// 草稿:小彈窗點到外面就會被 Chrome 關掉,所以邊打邊記在記憶體(關閉 Chrome 就消失),下次打開接著編輯
const saveDraft = () => chrome.storage.session.set({ draft: { t: Date.now(), item: { ...S.editing, ...readForm(), urls: typedUrls() } } }); // 網址可能才打一半,先不補全
const clearDraft = () => chrome.storage.session.remove('draft');
async function resumeDraft() {
  const { draft } = await chrome.storage.session.get('draft');
  if (!draft || Date.now() - draft.t > RESUME_MS) return;
  S.editing = draft.item;
  render();
  form.was = ''; // 還沒儲存過,離開前要問
  toast('接著上次沒存完的內容');
}
// 離開編輯前確認;可以離開才回傳 true
async function leaveEdit() {
  if (!S.editing) return true;
  if (JSON.stringify(readForm()) !== form.was && !await ask({ title: '放棄這次修改嗎?', body: '剛才輸入的內容還沒儲存。', ok: '放棄', no: '繼續編輯', danger: true, icon: 'edit' })) return false;
  S.editing = null;
  clearDraft();
  return true;
}
async function saveEdit() {
  const l = S.editing, f = { ...readForm(), modified: Date.now() };
  if (f.totp) try { await totpCode(f.totp); } catch { return toast('這串兩步驗證金鑰好像不太對'); }
  f.name ||= hostOf(f.urls[0] || '') || '未命名';
  S.editing = null;
  S.selected = l.id;
  try {
    await change(({ logins }) => {
      const old = logins.find((x) => x.id === l.id);
      if (old) Object.assign(old, f);
      else logins.push({ ...l, ...f });
    });
  } catch { // 留在表單,草稿也還在
    S.editing = l;
    return toast('沒有存成功,請再試一次');
  }
  clearDraft();
  toast('已收進口袋 ✨');
}

// ---------- 資料夾 ----------
function folderSheet(f) {
  const cur = f ? { ...f } : newFolder();
  const d = sheet(() => `<h3>${f ? '編輯資料夾' : '新增資料夾'}</h3>
    <input class="inp" id="folder-name" value="${esc(cur.name)}" placeholder="例如:工作" maxlength="30">
    <label class="lbl">顏色</label><div class="swatches">${FOLDER_COLORS.map((c) => `<button data-do="color" data-v="${c}" class="${c === cur.color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>
    <label class="lbl">圖示</label><div class="icons">${FOLDER_ICONS.map((i) => `<button data-do="icon" data-v="${i}" class="${i === cur.icon ? 'on' : ''}">${ic(i, 17)}</button>`).join('')}</div>
    <div class="acts"><button class="btn primary" data-do="save">儲存</button><button class="btn" data-do="close">取消</button>${f ? `<span class="sp"></span><button class="btn danger" data-do="remove" title="刪除">${ic('trash', 15)}</button>` : ''}</div>`, {
    color: (b) => { cur.color = b.dataset.v; },
    icon: (b) => { cur.icon = b.dataset.v; },
    async save() {
      cur.name = cur.name.trim();
      if (!cur.name) return toast('幫資料夾取個名字吧');
      d.close();
      await change(({ folders }) => { const old = folders.find((x) => x.id === cur.id); if (old) Object.assign(old, cur); else folders.push(cur); });
    },
    async remove() {
      const n = S.logins.filter((l) => l.folderId === f.id).length;
      if (!await ask({ title: `刪除資料夾「${f.name}」嗎?`, body: n && `裡面的 ${n} 個項目不會被刪除,只是會放到「其他」。`, ok: '刪除', danger: true, icon: 'trash' })) return;
      d.close();
      await change((x) => {
        x.folders = x.folders.filter((y) => y.id !== f.id);
        for (const l of x.logins) if (l.folderId === f.id) delete l.folderId;
      });
    },
  });
  d.oninput = (e) => { cur.name = e.target.value; };
  d.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target.id !== 'folder-name') return;
    e.preventDefault(); // 視窗關掉後焦點會回到「新增」按鈕,不擋的話 Enter 會再按到它
    $('[data-do=save]', d).click();
  };
  $('#folder-name', d).focus();
}
async function moveTo(id, folderId) {
  const f = S.folders.find((x) => x.id === folderId);
  await change(({ logins }) => { const l = logins.find((x) => x.id === id); if (l) Object.assign(l, { folderId: f?.id, modified: Date.now() }); });
  toast(f ? `已放進「${f.name}」 ✨` : '已移出資料夾');
}

// 拖曳:項目 → 資料夾(移動);資料夾 → 資料夾(調整順序)
let drag = null; // { item } 或 { folder }
const clearDrop = () => { for (const n of document.querySelectorAll('.drop-in,.drop-before,.drop-after')) n.classList.remove('drop-in', 'drop-before', 'drop-after'); };
function dropTarget(e) {
  const to = e.target.closest('.folder');
  if (!to || !drag) return null;
  if (drag.item) return { to, mark: 'drop-in' };
  if (!to.draggable || to.dataset.folder === drag.folder) return null;
  const r = to.getBoundingClientRect();
  return { to, mark: e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after' };
}
document.addEventListener('dragstart', (e) => {
  const n = e.target.closest?.('.item,.folder[draggable]');
  drag = n && { item: n.dataset.id, folder: n.dataset.folder };
  e.dataTransfer.effectAllowed = 'move';
});
document.addEventListener('dragend', () => { drag = null; clearDrop(); });
$('#side').addEventListener('dragover', (e) => {
  clearDrop();
  const t = dropTarget(e);
  if (t) { e.preventDefault(); t.to.classList.add(t.mark); }
});
$('#side').addEventListener('dragleave', clearDrop);
$('#side').addEventListener('drop', (e) => {
  const t = dropTarget(e);
  if (!t) return;
  e.preventDefault();
  const { item, folder } = drag, to = t.to.dataset.folder;
  if (item) return moveTo(item, to);
  change((d) => {
    const moving = d.folders.find((f) => f.id === folder), rest = d.folders.filter((f) => f !== moving);
    rest.splice(rest.findIndex((f) => f.id === to) + (t.mark === 'drop-after'), 0, moving);
    d.folders = rest;
  });
});

// ---------- 操作:按下 [data-do=名稱] 就執行 ACTIONS[名稱](所屬項目, 按鈕) ----------
const ACTIONS = {
  async folder(l, b) { if (await leaveEdit()) { S.folder = b.closest('.folder').dataset.folder; S.gen = false; render(); } },
  newFolder: () => folderSheet(),
  editFolder: (l, b) => folderSheet(S.folders.find((f) => f.id === b.closest('.folder').dataset.folder)),

  async select(l) { if (await leaveEdit()) { S.selected = l.id; S.shownPw = null; S.gen = false; render(); } },
  copyId: (l) => copyId(idsOf(l)[0]),
  copyId2: (l) => copyId(idsOf(l)[1]),
  copyPassword: (l) => copy(l.password, '密碼已複製 ✨'),
  copyNotes: (l) => copy(l.notes),
  copyTotp: (l) => totpCode(l.totp).then((t) => copy(t.code, '驗證碼已複製 ✨'), () => toast('金鑰好像不太對')),
  togglePassword(l) { S.shownPw = S.shownPw ? null : l.id; render(); },
  move: (l, b) => openMenu(b, [{ id: undefined, icon: 'folder', name: '其他' }, ...S.folders].map((f) => ({ icon: f.id === folderOf(l)?.id ? 'check' : f.icon, label: f.name, fn: () => moveTo(l.id, f.id) }))),
  edit(l) { S.editing = { ...l }; render(); },
  async delete(l) {
    const n = passkeysOf(l).length;
    if (await ask({ title: `刪除「${l.name}」嗎?`, body: `${n ? `裡面的 ${n} 把 passkey 也會一起刪除。` : ''}會先移到垃圾桶,保留 ${TRASH_DAYS} 天。`, ok: '刪除', danger: true, icon: 'trash' })) change((d) => trashLogin(d, l.id));
  },
  togglePasskey(l, b) { const { pk } = b.closest('.pk').dataset; S.openPk = S.openPk === pk ? null : pk; render(); },
  async deletePasskey(l, b) {
    const { pk } = b.closest('.pk').dataset;
    if (await ask({ title: '刪除這把 passkey 嗎?', body: `刪除後,這個網站就不能再用它登入。會先移到垃圾桶,保留 ${TRASH_DAYS} 天。`, ok: '刪除', danger: true, icon: 'trash' })) change((d) => trashPasskey(d, pk));
  },

  genCopy: () => copy(G.out),
  genNew() { regenerate(); renderGenerator(); },

  async cancelEdit() { if (await leaveEdit()) render(); },
  saveEdit,
  addId() { $('#more-id').hidden = false; paintIds(); $('#f-id2').focus(); },
  removeId() { $('#f-id2').value = ''; $('#more-id').hidden = true; paintIds(); saveDraft(); },
  addUrl() { $('#urls').insertAdjacentHTML('beforeend', urlRow()); $('#urls').lastElementChild.firstElementChild.focus(); },
  removeUrl(l, b) { b.parentElement.remove(); if (!$('.url')) ACTIONS.addUrl(); saveDraft(); },
  showInput() { const i = $('#f-password'); i.type = i.type === 'password' ? 'text' : 'password'; },
  fillGenerated() { Object.assign($('#f-password'), { value: genPassword(), type: 'text' }); saveDraft(); },
};
$('main').addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (b) ACTIONS[b.dataset.do](S.logins.find((l) => l.id === b.closest('[data-id]')?.dataset.id), b);
});
$('main').addEventListener('input', (e) => {
  if (e.target.id === 'q') { S.query = e.target.value; S.gen = false; render(); }
  else if (e.target.closest('.edit')) { paintIds(); saveDraft(); }
  else if (e.target.id === 'gen-symbols') { G.symbols = e.target.checked; ACTIONS.genNew(); }
  else if (e.target.id === 'gen-len') {
    G.len = +e.target.value; // 拖動中不重畫滑桿
    regenerate();
    $('.out').textContent = G.out;
    $('.row .sec').textContent = G.len;
  }
});

// 離開網址欄時補全
$('main').addEventListener('focusout', ({ target: i }) => { if (i.matches('.url')) i.value = fixUrl(i.value); });

$('.search span').innerHTML = ic('search', 16);
$('#btn-add').innerHTML = ic('plus', 20);
$('#btn-gen').innerHTML = ic('sparkle');
$('#btn-full').innerHTML = ic('expand');
$('#btn-full').hidden = FULL;
$('#btn-full').onclick = () => openFull();
$('#btn-set').onclick = openSettings;
$('#btn-mask').onclick = () => { S.mask = !S.mask; localStorage.mask = S.mask ? '1' : '0'; render(); };
$('#btn-gen').onclick = async () => { if (await leaveEdit()) { S.gen = !S.gen; render(); } };
$('#btn-add').onclick = async () => {
  if (!await leaveEdit()) return;
  S.gen = false;
  S.editing = newLogin({ urls: S.site ? [fixUrl(S.site)] : [], folderId: S.folders.find((f) => f.id === S.folder)?.id });
  render();
};

// 編輯時:Enter 只完成目前這一欄,Ctrl+S 才儲存整筆。
// Esc 只關最上面那一層;不攔的話 Chrome 會把整個小彈窗關掉
document.addEventListener('keydown', async (e) => {
  if (e.isComposing) return; // 輸入法選字中
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (e.key === 'Enter' && !dialog && e.target.matches('.edit input')) return e.target.blur();
  if (S.editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault(); // 不要跳出 Chrome 的「另存網頁」
    if (!dialog && !e.repeat) saveEdit();
    return;
  }
  if (e.key !== 'Escape' || !(dialog || $('.pop') || S.editing || S.query)) return;
  e.preventDefault();
  if (dialog) dialog.close();
  else if ($('.pop')) closeMenu();
  else if (S.editing) ACTIONS.cancelEdit();
  else { S.query = $('#q').value = ''; render(); }
});

onChange(render);
icons = await loadIcons((await chrome.storage.local.get({ logins: [] })).logins.map((l) => hostsOf(l)[0]));
const { view } = await chrome.storage.session.get('view'); // 要在第一次畫面之前讀,畫了就會被蓋掉
await load();
resumeView(view);
await resumeDraft();
const task = new URLSearchParams(location.search).get('do');
if (task) {
  history.replaceState(null, '', '?full=1'); // 重新整理時不再跳出
  runTask(task);
}
