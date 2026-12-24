// 密碼庫:讀寫、垃圾桶、passkey 歸屬、還原與匯入
// login:{ id, name, urls[], username, email, password, totp, notes, folderId?, created, modified?, lastFill? }
import { hostOf, hostsOf, loginsFor } from './lib.js';

export const KEYS = ['logins', 'passkeys', 'folders', 'trash'];
export const TRASH_DAYS = 90;
export const FOLDER_COLORS = ['#89CFF0', '#F2A7BE', '#7ED4AD', '#F7D488', '#C9B6E8', '#F5B895', '#A8C5E8', '#B8B0AB'];

export const newLogin = (fields) => ({ id: crypto.randomUUID(), name: '', urls: [], username: '', email: '', password: '', totp: '', notes: '', created: Date.now(), ...fields });
export const newFolder = (fields) => ({ id: crypto.randomUUID(), name: '', color: FOLDER_COLORS[0], icon: 'folder', ...fields });

export async function getData() {
  const { logins = [], passkeys = [], folders = [], trash = [] } = await chrome.storage.local.get(KEYS);
  return { logins, passkeys, folders, trash: trash.filter((x) => Date.now() - x.t < TRASH_DAYS * 864e5) }; // 順序固定,備份靠它判斷有沒有變動
}
// 所有修改都走這裡:上鎖、讀最新資料、交給 fn 修改、寫回,多個頁面同時修改也不會互相覆蓋。
// fn 丟出錯誤就不寫入;fn 裡不可再呼叫 update(會卡死)
export const update = (fn) => navigator.locks.request('my-pocket-data', async () => {
  const d = await getData(), r = await fn(d);
  await chrome.storage.local.set(d);
  return r;
});

// ---------- 垃圾桶:{ id, t 刪除時間, name, login?, passkeys } ----------
const toTrash = (d, x) => d.trash.unshift({ id: crypto.randomUUID(), t: Date.now(), ...x });
export function trashLogin(d, id) {
  const login = d.logins.find((l) => l.id === id);
  if (!login) return;
  toTrash(d, { name: login.name, login, passkeys: d.passkeys.filter((p) => p.loginId === id) });
  d.logins = d.logins.filter((l) => l !== login);
  d.passkeys = d.passkeys.filter((p) => p.loginId !== id);
}
export function trashPasskey(d, id) {
  const p = d.passkeys.find((x) => x.id === id);
  if (!p) return;
  toTrash(d, { name: p.rpName || p.rpId, passkeys: [p] });
  d.passkeys = d.passkeys.filter((x) => x !== p);
}
export function untrash(d, id) {
  const x = d.trash.find((e) => e.id === id);
  if (!x) return;
  const add = (list, item) => { if (!list.some((e) => e.id === item.id)) list.push(item); };
  if (x.login) add(d.logins, x.login);
  for (const p of x.passkeys) add(d.passkeys, p);
  d.trash = d.trash.filter((e) => e !== x);
  linkPasskeys(d);
}

// ---------- Passkey 歸屬 ----------
// 同網站的項目中,帳號 user 屬於哪一筆。看得出是不同帳號,或有多個可能時,回傳 undefined
function ownerOf(logins, user) {
  const u = (user || '').toLowerCase();
  const ids = (l) => [l.username, l.email].filter(Boolean).map((v) => v.toLowerCase());
  const exact = logins.find((l) => u && ids(l).includes(u));
  if (exact) return exact;
  // 同為電郵(或同為一般名稱)卻不相等 → 不同帳號;種類不同(例如網站給的是內部代號)則無法判斷
  const maybe = logins.filter((l) => !u || !ids(l).some((v) => v.includes('@') === u.includes('@')));
  return maybe.length === 1 ? maybe[0] : undefined;
}
// 讓每把 passkey 都屬於一個項目,沒有就建立。回傳是否有變動
export function linkPasskeys(d) {
  let changed = false;
  // 自動建立、使用者沒動過的空項目,之後有了同帳號的正式項目就併過去
  for (const s of [...d.logins]) {
    if (s.password || s.totp || s.notes || s.email || s.folderId || s.modified || s.lastFill) continue;
    const mine = d.passkeys.filter((p) => p.loginId === s.id);
    if (!mine.length) continue;
    const full = d.logins.filter((l) => l !== s && l.password);
    const to = ownerOf([...new Set(hostsOf(s).flatMap((h) => loginsFor(full, h)))], s.username);
    if (!to) continue;
    for (const p of mine) p.loginId = to.id;
    d.logins = d.logins.filter((l) => l !== s);
    changed = true;
  }
  for (const p of d.passkeys) {
    if (d.logins.some((l) => l.id === p.loginId)) continue;
    let l = ownerOf(loginsFor(d.logins, hostOf(p.rpId)), p.userName);
    if (!l) d.logins.push(l = newLogin({ name: p.rpName || p.rpId, urls: ['https://' + p.rpId], username: p.userName || '' }));
    p.loginId = l.id;
    changed = true;
  }
  return changed;
}

// ---------- 還原 ----------
// 檢查並整理備份內容;格式不對就丟出錯誤,避免選錯檔案把資料清空
export function parseBackup(text) {
  const { logins, passkeys = [], folders = [], trash = [] } = JSON.parse(text) || {};
  const check = (list, ok = () => true) => {
    if (!Array.isArray(list) || !list.every((x) => /^[\w-]{1,200}$/.test(x?.id ?? '') && ok(x))) throw new Error('不是 My Pocket 的備份檔');
  };
  const checkKeys = (list) => check(list, (p) => typeof p.rpId === 'string' && p.jwk);
  check(logins); checkKeys(passkeys); check(folders); check(trash);
  for (const x of trash) { checkKeys(x.passkeys); if (x.login) check([x.login]); }
  // 舊版備份把網址存成一個字串 url
  const login = ({ url, host, ...l }) => newLogin({ ...l, name: String(l.name || '未命名'), urls: Array.isArray(l.urls) ? l.urls.map(String) : splitUrls(url) });
  return {
    logins: logins.map(login),
    passkeys,
    folders: folders.map((f) => ({ id: f.id, name: String(f.name || '未命名'), color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : FOLDER_COLORS[0], icon: /^[a-z]+$/.test(f.icon ?? '') ? f.icon : 'folder' })),
    trash: trash.map((x) => (x.login ? { ...x, login: login(x.login) } : x)),
  };
}

// ---------- CSV 匯入 ----------
const splitUrls = (s) => [...new Set(String(s || '').split(/[\s,;]+/).filter((u) => u.includes('://') || u.includes('.')))];
function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const endCell = () => { rows.at(-1).push(cell); cell = ''; };
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') endCell();
    else if (c === '\n') { endCell(); rows.push([]); } else cell += c;
  }
  endCell();
  return rows.filter((r) => r.some(Boolean));
}
// 各家匯出檔的欄位名稱(小寫)
const COLUMNS = {
  type: ['type'], name: ['name', 'title'], email: ['email'],
  url: ['url', 'autofillurls', 'login_uri'],
  username: ['username', 'login_username'],
  password: ['password', 'login_password'],
  totp: ['totp', 'login_totp', 'otpauth'],
  notes: ['note', 'notes', 'extra'],
  folder: ['vault', 'folder', 'grouping'],
  created: ['createtime', 'timecreated'],
  modified: ['modifytime', 'timepasswordchanged'],
};
// 回傳 { items, skipped };items 的 folder 是資料夾名稱,skipped 是筆記、信用卡等非登入資料的筆數
export function parseLoginsCsv(text) {
  const [head = [], ...rows] = parseCsv(text);
  const names = head.map((h) => h.trim().toLowerCase());
  const time = (s) => (+s > 1e9 ? (+s < 1e11 ? s * 1000 : +s) : undefined); // 秒或毫秒
  const items = [];
  for (const r of rows) {
    const col = (key) => COLUMNS[key].map((n) => r[names.indexOf(n)]).filter(Boolean).join(' ');
    const c = Object.fromEntries(Object.keys(COLUMNS).map((k) => [k, col(k)]));
    const username = c.username || c.email;
    if ((c.type && c.type !== 'login') || !(username || c.password || c.totp)) continue;
    const urls = splitUrls(c.url);
    items.push({
      ...newLogin({ name: c.name || hostOf(urls[0] || '') || '未命名', urls, username, email: c.email === username ? '' : c.email, password: c.password, totp: c.totp, notes: c.notes, created: time(c.created) || Date.now(), modified: time(c.modified) }),
      folder: c.folder.trim(),
    });
  }
  return { items, skipped: rows.length - items.length };
}
// 加進現有資料,不覆蓋。回傳 { added, conflicts };conflicts 是同網站同帳號但密碼不同、沒有匯入的筆數
export function mergeLogins(d, items) {
  const key = (l) => { const h = hostsOf(l)[0] || ''; return JSON.stringify(h || l.username ? [h, l.username.toLowerCase()] : [l.name, l.password, '']); };
  const seen = new Map(d.logins.map((l) => [key(l), l]));
  let added = 0, conflicts = 0;
  for (const { folder, ...l } of items) {
    const old = seen.get(key(l));
    if (old) { if (old.password !== l.password) conflicts++; continue; }
    if (folder) {
      let f = d.folders.find((x) => x.name === folder);
      if (!f) d.folders.push(f = newFolder({ name: folder, color: FOLDER_COLORS[d.folders.length % FOLDER_COLORS.length] }));
      l.folderId = f.id;
    }
    d.logins.push(l);
    added++;
  }
  return { added, conflicts };
}
