// 設定選單:自動備份、Google 雲端、還原、匯入、垃圾桶
import { mainId } from './lib.js';
import { mergeLogins, parseBackup, parseLoginsCsv, TRASH_DAYS, untrash } from './store.js';
import { needsCare, openSealed, readSealed } from './backup.js';
import { ready as cloudReady } from './cloud.js';
import { $, ask, askPassword, copy, esc, ic, openMenu, sheet, tell, toast } from './ui.js';
import { change, FULL, S, sendBg } from './state.js';

const ago = (t) => {
  const d = new Date(t), today = d.toDateString() === new Date().toDateString();
  return (today ? '今天' : d.toLocaleDateString('zh-TW')) + ' ' + d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
};
const countText = (d) => `${d.logins.length} 個項目、${d.passkeys.length} 把 passkey`;

export function paintSettingsButton() {
  const bad = needsCare(S.backup, S.cloud);
  $('#btn-set').innerHTML = ic('set') + (!S.backup || bad ? '<i class="dot"></i>' : '');
  $('#btn-set').title = !S.backup ? '設定(還沒啟用自動備份)' : bad ? '設定(自動備份需要處理)' : '設定';
}
export function openSettings() {
  const backup = !S.backup ? '啟用自動備份' : `自動備份(${needsCare(S.backup, S.cloud) ? '需要處理' : ago(S.backup.last)})`;
  openMenu($('#btn-set'), [
    { icon: 'download', label: backup, fn: backupSheet },
    { icon: 'refresh', label: '從備份還原', fn: () => runTask('restore') },
    { icon: 'upload', label: '從其他管理器匯入(CSV)', fn: () => runTask('csv') },
    { icon: 'trash', label: `垃圾桶(${S.trash.length})`, fn: trashSheet },
  ]);
}

// 選檔案與 Google 授權都會跳出視窗,小彈窗會因此被 Chrome 關掉,所以到整個分頁接著做
export const openFull = (task = '') => chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?full=1' + (task && '&do=' + task)) });
const TASKS = {
  cloud: () => connectCloud(),
  async csv() {
    if (await ask({ title: '從其他管理器匯入', body: '請選擇匯出的 CSV 檔。會加進現有資料,不會覆蓋。', ok: '選擇檔案', icon: 'upload' })) pickFile('.csv', importCsv);
  },
  async restore() {
    const body = `請選擇備份檔「My Pocket 備份.json」。\n位置:${S.backup?.path || '「下載」裡的 My Pocket 資料夾'}`;
    const how = await ask({ title: '從備份還原', body, ok: '選擇檔案', alt: cloudReady() && '從雲端', icon: 'refresh' });
    if (how === 'alt') restoreFromCloud();
    else if (how) pickFile('.json', restore);
  },
};
export function runTask(name) {
  if (!FULL) openFull(name);
  else TASKS[name]?.();
}
function pickFile(accept, use) {
  const input = Object.assign($('#file'), { accept, value: '' });
  input.onchange = async () => use(await input.files[0].text());
  input.click();
}

// ---------- 匯入與還原 ----------
async function importCsv(text) {
  const { items, skipped } = parseLoginsCsv(text);
  const { added, conflicts } = await change((d) => mergeLogins(d, items));
  const missed = [
    conflicts && `・${conflicts} 筆同網站同帳號、但密碼不同(保留原本的密碼)`,
    skipped && `・${skipped} 筆不是登入資料(例如筆記、信用卡)`,
  ].filter(Boolean);
  const title = `匯入了 ${added} 筆(略過重複 ${items.length - added - conflicts})`;
  if (missed.length) tell(title, `以下沒有匯入,刪除 CSV 前請先確認:\n${missed.join('\n')}`, 'upload');
  else toast(title);
}
// text:加密的備份檔,或未加密的 JSON。fromCloud:還原後直接接著更新雲端那一份
async function restore(text, fromCloud = false) {
  const box = readSealed(text);
  let password, data;
  if (box) {
    text = await askPassword({ title: '輸入備份密碼', body: `這份備份存於 ${ago(box.saved)}。`, ok: '打開', submit: (p) => { password = p; return openSealed(box, p); } });
    if (text === undefined) return;
  }
  try { data = parseBackup(text); } catch { return toast('這不是 My Pocket 的備份檔,資料沒有變動'); }
  if (!await ask({ title: '還原這份備份嗎?', body: `會覆蓋目前所有資料。\n目前:${countText(S)}\n備份:${countText(data)}`, ok: '還原', danger: true, icon: 'refresh' })) return;
  await change((d) => { Object.assign(d, data); });
  toast('已還原 ✨');
  if (!password || S.backup || !await ask({ title: '繼續自動備份嗎?', body: '沿用同一個備份密碼,之後有變動就自動更新備份檔。', ok: '繼續備份', no: '先不用', icon: 'download' })) return;
  try { await sendBg('backupSetup', { password, force: true }); } catch (e) { return tell('沒有備份成功', e.message); }
  toast('自動備份已啟用 ✨');
  if (fromCloud) connectCloud(true);
}
async function restoreFromCloud() {
  toast('正在連接 Google…');
  let text;
  try { text = await sendBg('cloudGet'); } catch (e) { return tell('沒有取得雲端備份', e.message); }
  if (text) restore(text, true);
  else tell('雲端沒有找到備份', '請確認登入的是當初備份用的 Google 帳號。');
}

// ---------- 自動備份 ----------
// 已經有別的備份(例如重裝前的)時,先確認才取代。回傳 true = 可以取代
async function mayReplace(where, detail, restoreIt) {
  if (await ask({ title: `${where}已經有一份備份`, body: `${detail}如果你剛重裝 My Pocket,請先從那份備份還原。`, ok: '先還原', no: '不還原', icon: 'refresh' })) return void restoreIt();
  return ask({ title: '要取代那份備份嗎?', body: `會換成目前的 ${countText(S)}。`, ok: '取代', danger: true, icon: 'refresh' });
}
async function setupBackup() {
  const had = !!S.backup;
  let password;
  const r = await askPassword({
    title: had ? '變更備份密碼' : '啟用自動備份', ok: had ? '變更' : '啟用', twice: true,
    body: '還原時需要這個密碼,平常不用輸入。請寫在紙上,不要只存在 My Pocket 裡,不然需要還原時會看不到。',
    submit: (p) => { password = p; return sendBg('backupSetup', { password }); },
  });
  if (!r) return;
  if (r.exists) {
    if (!await mayReplace('資料夾裡', '', () => runTask('restore'))) return;
    try { await sendBg('backupSetup', { password, force: true }); } catch (e) { return tell('沒有備份成功', e.message); }
  }
  toast(had ? '密碼已變更,也重新備份了 ✨' : '自動備份已啟用 ✨');
}
async function connectCloud(force = false) {
  if (!S.backup) return setupBackup();
  if (!force && !await ask({ title: '連接 Google 雲端硬碟', body: '備份會先加密再上傳,Google 看不到內容。\nMy Pocket 只能存取自己建立的檔案,看不到你雲端裡的其他東西。', ok: '連接', icon: 'upload' })) return;
  toast('正在連接 Google…');
  let r;
  try { r = await sendBg('cloudConnect', { force }); } catch (e) { return tell('沒有連接成功', e.message); }
  if (r.exists) return await mayReplace('雲端', `存於 ${ago(r.saved)}。\n`, restoreFromCloud) && connectCloud(true);
  backupSheet();
  toast('已上傳到 Google 雲端 ✨');
}

function cloudBox() {
  const c = S.cloud, button = (name, text) => `<button class="btn" data-do="${name}">${text}</button>`;
  const box = (lines, buttons) => `<div class="cbox"><b>Google 雲端(選用)</b>${lines.map((t) => `<small>${esc(t)}</small>`).join('')}<div class="acts">${buttons}</div></div>`;
  if (!cloudReady()) return box(['要先填入自己的 Google 用戶端 ID,步驟請看 README。建立時需要這個擴充功能的 ID:'], button('id', '複製擴充功能 ID'));
  if (!c) return box(['還沒連接,備份只在這台電腦上。'], button('cloud', '連接 Google 雲端硬碟'));
  return (c.err ? `<div class="bwarn">雲端:${esc(c.err)}</div>` : '')
    + box([c.email, c.last ? `上次確認 ${ago(c.last)}` : '還沒上傳成功'], (c.auth ? button('cloud', '重新連接') : '') + button('off', '停止上傳'));
}
function backupSheet() {
  if (!S.backup) return setupBackup();
  const row = (k, v) => `<div class="kv"><span>${k}</span><span>${esc(v)}</span></div>`;
  sheet(() => {
    const b = S.backup;
    return `<h3>自動備份</h3>
      ${b.hold ? `<div class="bwarn">資料從 ${b.hold.from} 筆變成 ${b.hold.to} 筆,減少很多,所以先暫停,沒有蓋掉原本的備份。確定沒問題的話,請按「用目前資料備份」。</div>` : ''}
      ${b.err ? `<div class="bwarn">${esc(b.err)}</div>` : ''}
      ${row('上次備份', b.last ? ago(b.last) : '—')}${row('內容', `${b.count ?? 0} 筆(帳號與 passkey)`)}${row('位置', b.path || '—')}
      <p>有變動就會自動取代同一個檔案,最多每小時一次。</p>
      ${cloudBox()}
      <div class="acts"><button class="btn primary" data-do="now">${b.hold ? '用目前資料備份' : '立即備份'}</button><button class="btn" data-do="show">打開資料夾</button></div>
      <div class="acts"><button class="btn" data-do="password">變更密碼</button><span class="sp"></span><button class="btn" data-do="close">關閉</button></div>`;
  }, {
    id: () => copy(chrome.runtime.id, '擴充功能 ID 已複製 ✨'),
    show: () => chrome.downloads.show(S.backup.downloadId),
    password: (b, d) => { d.close(); setupBackup(); },
    cloud: (b, d) => { d.close(); runTask('cloud'); },
    async now() {
      try { await sendBg('backupNow'); } catch { return toast('備份沒有成功'); } // 原因會顯示在視窗裡
      toast(S.cloud?.err ? '本機備份好了,雲端沒有成功' : '備份好了 ✨');
    },
    async off() {
      if (await ask({ title: '停止上傳到雲端嗎?', body: '雲端上現有的備份會保留,但不再更新。', ok: '停止', danger: true, icon: 'upload' })) await sendBg('cloudOff');
    },
  });
}

// ---------- 垃圾桶 ----------
function trashSheet() {
  const row = (x) => {
    const info = [(x.login && mainId(x.login)) || x.passkeys[0]?.userName, x.passkeys.length && '含 passkey', `剩 ${Math.max(1, Math.ceil(TRASH_DAYS - (Date.now() - x.t) / 864e5))} 天`];
    return `<div class="tr" data-id="${esc(x.id)}"><div class="tx"><b>${esc(x.name)}</b><small>${esc(info.filter(Boolean).join(' · '))}</small></div>
      <button class="btn" data-do="back">還原</button><button class="cb" data-do="kill" title="永久刪除">${ic('trash', 15)}</button></div>`;
  };
  const idOf = (b) => b.closest('[data-id]').dataset.id;
  const sure = (title) => ask({ title, body: '刪除後無法復原。', ok: '永久刪除', danger: true, icon: 'trash' });
  sheet(() => `<h3>垃圾桶</h3><p>刪除的項目會保留 ${TRASH_DAYS} 天。</p>
    <div class="tlist">${S.trash.map(row).join('') || '<p class="none">垃圾桶是空的</p>'}</div>
    <div class="acts">${S.trash.length ? '<button class="btn danger" data-do="empty">清空</button>' : ''}<span class="sp"></span><button class="btn" data-do="close">關閉</button></div>`, {
    async back(b) { await change((d) => untrash(d, idOf(b))); toast('已還原 ✨'); },
    async kill(b) { const id = idOf(b); if (await sure('永久刪除這個項目嗎?')) await change((d) => { d.trash = d.trash.filter((x) => x.id !== id); }); },
    async empty() { if (await sure(`永久刪除 ${S.trash.length} 個項目嗎?`)) await change((d) => { d.trash = []; }); },
  });
}
