// 加密自動備份:固定寫到「下載」資料夾裡的同一個檔案,每次用最新資料取代;有連接雲端就跟著上傳
import { b64u } from './lib.js';
import { getData, KEYS } from './store.js';
import * as cloud from './cloud.js';

const FILE = 'My Pocket/My Pocket 備份.json';
const HOUR = 36e5, ITER = 600000;
const enc = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 加密格式:gzip → AES-256-GCM,金鑰由備份密碼經 PBKDF2 產生 ----------
const pipe = async (bytes, t) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(t)).arrayBuffer());
async function derive(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256));
}
const aes = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

export async function newSecret(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { salt: b64u.enc(salt), iter: ITER, key: b64u.enc(await derive(password, salt, ITER)) };
}
export async function sealBackup(data, { salt, iter, key }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const gz = await pipe(enc.encode(JSON.stringify(data)), new CompressionStream('gzip'));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(b64u.dec(key), 'encrypt'), gz);
  return JSON.stringify({ app: 'My Pocket', v: 1, saved: new Date().toISOString(), kdf: 'PBKDF2-SHA256', iter, salt, iv: b64u.enc(iv), data: b64u.enc(ct) });
}
// 是加密備份就回傳其內容,否則 null(例如未加密的 JSON)
export function readSealed(text) {
  try { const o = JSON.parse(text); return o?.app === 'My Pocket' && typeof o.data === 'string' ? o : null; } catch { return null; }
}
async function unseal(o, raw) {
  const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(o.iv) }, await aes(raw, 'decrypt'), b64u.dec(o.data));
  return new TextDecoder().decode(await pipe(gz, new DecompressionStream('gzip')));
}
// 回傳解密後的 JSON 文字
export async function openSealed(o, password) {
  if (o.v !== 1 || !(o.iter >= 1e5 && o.iter <= 1e7)) throw new Error('這份備份的格式不支援');
  try { return await unseal(o, await derive(password, b64u.dec(o.salt), o.iter)); } catch { throw new Error('密碼不對,或檔案已損壞'); }
}

// ---------- 狀態(chrome.storage.local 的 backup) ----------
// { salt, iter, key, last 上次成功時間, count, hash, downloadId, path, err, hold:{from,to} 大量減少而暫停, stop 需要使用者處理才再試 }
export const getState = async () => (await chrome.storage.local.get('backup')).backup || null;
async function setState(s) {
  await chrome.storage.local.set({ backup: s });
  await badge();
}
// 要不要提醒使用者。雲端只是暫時斷線不用,要重新授權或三天都沒成功才提醒
export const needsCare = (s, c) => !!(s?.err || s?.hold || (c?.err && (c.auth || Date.now() - c.last > 72 * HOUR)));
async function badge() {
  const bad = needsCare(await getState(), await getCloud());
  await chrome.action.setBadgeText({ text: bad ? '!' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#C85555' });
  await chrome.action.setTitle({ title: bad ? 'My Pocket:自動備份需要處理' : 'My Pocket' });
}
const countOf = (d) => d.logins.length + d.passkeys.length;
// 單純填入或使用 passkey 不算變動
async function hashOf(d) {
  const s = JSON.stringify(d, (k, v) => (['lastFill', 'lastUsed', 'uses'].includes(k) ? undefined : v));
  return b64u.enc(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

// ---------- 雲端狀態(chrome.storage.local 的 cloud) ----------
// { email, last 上次確認雲端是最新的時間, want 雲端目前是哪一版, sha, err, auth 需要重新授權 }
export const getCloud = async () => (await chrome.storage.local.get('cloud')).cloud || null;
async function setCloud(c) {
  if (c) await chrome.storage.local.set({ cloud: c });
  else await chrome.storage.local.remove('cloud');
  await badge();
}
// 讓雲端跟上本機最近一次成功的備份。本機暫停或失敗時,雲端保持原樣
async function syncCloud(force = false) {
  const c = await getCloud(), s = await getState();
  if (!c || !s?.last || s.hold) return;
  const want = s.hash + '.' + s.salt, same = c.want === want;
  if (same && !c.err && !force && Date.now() - c.last < 24 * HOUR) return;
  try {
    const data = await getData();
    if (await hashOf(data) !== s.hash) return; // 剛好又有變動,等下一次本機備份後再一起上傳
    const f = await cloud.find();
    // 每天核對一次:雲端檔案還在、內容沒變就不用重傳
    const sha = f && same && f.sha256Checksum === c.sha ? c.sha : await cloud.upload(await makeText(data, s), f?.id);
    await setCloud({ email: c.email, last: Date.now(), want, sha });
  } catch (e) {
    await setCloud({ ...c, err: e.message, auth: !!e.auth });
  }
}

// ---------- 寫檔 ----------
const ASK_MSG = 'Chrome 沒有自動存檔。請到 Chrome 設定 → 下載,關閉「下載每個檔案前先詢問儲存位置」,再按「立即備份」';
async function writeFile(text, conflictAction) {
  const url = 'data:application/json,' + encodeURIComponent(text);
  if (url.length > 1.9e6) throw new Error('資料太大,無法自動備份');
  let d;
  await chrome.downloads.setUiOptions({ enabled: false }); // 暫時不跳下載提示
  try {
    const id = await chrome.downloads.download({ url, filename: FILE, conflictAction, saveAs: false });
    for (let i = 0; i < 150; i++) {
      [d] = await chrome.downloads.search({ id });
      if (!d || d.state !== 'in_progress') break;
      await sleep(200);
    }
    if (d?.state === 'in_progress') { await chrome.downloads.cancel(id); d.error = 'USER_CANCELED'; }
  } finally { await chrome.downloads.setUiOptions({ enabled: true }); }
  if (d?.state !== 'complete') {
    if (d) await chrome.downloads.erase({ id: d.id }).catch(() => {}); // 失敗的不留在下載紀錄
    const e = new Error(d?.error === 'USER_CANCELED' ? ASK_MSG : `寫入失敗(${d?.error || '未知原因'})`);
    e.stop = d?.error === 'USER_CANCELED'; // 不要每小時都跳出另存視窗
    throw e;
  }
  if (d.fileSize !== enc.encode(text).length) throw new Error('寫入的檔案不完整');
  return d;
}
// 加密後先在記憶體裡解開比對一次,確認這份備份真的還原得回來
async function makeText(data, secret) {
  const text = await sealBackup(data, secret);
  if (await unseal(JSON.parse(text), b64u.dec(secret.key)) !== JSON.stringify(data)) throw new Error('備份自我檢查沒有通過');
  return text;
}
const locked = (fn) => navigator.locks.request('my-pocket-backup', fn);

async function save(s, data) {
  const text = await makeText(data, s);
  let d;
  for (let i = 1; !d; i++) {
    // 雲端同步或防毒軟體可能剛好佔用檔案,稍等再試
    try { d = await writeFile(text, 'overwrite'); } catch (e) {
      if (e.stop || i === 4) throw e;
      await sleep(i * 2000);
    }
  }
  if (s.downloadId) await chrome.downloads.erase({ id: s.downloadId }).catch(() => {}); // 下載紀錄只留最新一筆
  await setState({ salt: s.salt, iter: s.iter, key: s.key, last: Date.now(), count: countOf(data), hash: await hashOf(data), downloadId: d.id, path: d.filename });
}

// 設定或變更密碼。第一次啟用時,若資料夾裡已有備份就先回報 { exists },不直接蓋掉(可能是重裝後還沒還原)
export const setup = ({ password, force }) => locked(async () => {
  if (typeof password !== 'string' || password.length < 8) throw new Error('備份密碼至少要 8 個字');
  const old = await getState();
  const s = { ...(await newSecret(password)), downloadId: old?.downloadId };
  const data = await getData();
  if (!old && !force) {
    const d = await writeFile(await makeText({ logins: [], passkeys: [], folders: [], trash: [] }, s), 'uniquify');
    await chrome.downloads.removeFile(d.id).catch(() => {});
    await chrome.downloads.erase({ id: d.id });
    if (!d.filename.replace(/\\/g, '/').endsWith('/' + FILE)) return { exists: true };
  }
  await save(s, data);
  await syncCloud();
  return { ok: true };
});

// 連接 Google 雲端硬碟。雲端已有別的備份(例如重裝前的)就先回報 { exists },不直接蓋掉
export const cloudConnect = ({ force } = {}) => locked(async () => {
  const s = await getState();
  if (!s) throw new Error('請先啟用自動備份');
  const f = await cloud.find(true);
  if (f && !force && !await getCloud()) {
    const o = readSealed(await cloud.download(f.id));
    if (o?.salt !== s.salt) return { exists: true, saved: o?.saved || f.modifiedTime };
  }
  await setCloud({ email: await cloud.account(), last: 0 });
  await syncCloud(true);
  const { err } = await getCloud();
  if (err) { await setCloud(null); throw new Error(err); }
  return { ok: true };
});
// 只是停止上傳,雲端上的檔案不刪
export const cloudOff = () => locked(() => setCloud(null));
// 取得雲端上最新的備份(仍是加密的);沒有就是 null
export async function cloudGet() {
  const f = await cloud.find(true);
  return f && cloud.download(f.id);
}

// 執行備份。manual:使用者按了「立即備份」,忽略間隔與暫停
export const run = (manual = false) => locked(async () => {
  try { await runLocal(manual); } finally { await syncCloud(manual); }
});
async function runLocal(manual) {
  const s = await getState();
  if (!s) return;
  const data = await getData();
  const age = Date.now() - (s.last || 0);
  const count = countOf(data);
  if (!manual) {
    if (s.stop || s.hold) return;
    const changed = (await hashOf(data)) !== s.hash;
    // 有變動:最多每小時一次;沒變動:每天重寫一次,檔案若損壞或被刪也會補回來
    if (age < (changed ? HOUR : 24 * HOUR)) {
      if (changed) await chrome.alarms.create('backup-soon', { when: s.last + HOUR });
      return;
    }
    if (s.count >= 5 && count < s.count / 2) return setState({ ...s, hold: { from: s.count, to: count } });
  }
  try { await save(s, data); } catch (e) {
    await setState({ ...s, err: e.message, stop: !!e.stop });
    if (manual) throw e;
  }
}

export function start() {
  chrome.alarms.get('backup-check').then((a) => { if (!a) chrome.alarms.create('backup-check', { delayInMinutes: 1, periodInMinutes: 60 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name.startsWith('backup-')) run().catch(console.error); });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && KEYS.some((k) => c[k])) chrome.alarms.create('backup-soon', { delayInMinutes: 1 });
  });
}
