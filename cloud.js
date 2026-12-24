// Google 雲端硬碟:只負責授權、找檔、上傳、下載。上傳的內容一律是已加密的備份。
// 權限只有 drive.file:只看得到 My Pocket 自己建立的檔案
const API = 'https://www.googleapis.com/drive/v3/', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,modifiedTime,sha256Checksum';

// manifest.json 的 oauth2.client_id 換成自己的 Google 用戶端 ID 才能用
export const ready = () => /^[\w-]+\.apps\.googleusercontent\.com$/.test(chrome.runtime.getManifest().oauth2?.client_id);

// auth:需要使用者重新授權
const fail = (msg, auth = false) => Object.assign(new Error(msg), { auth });
const OFFLINE = '連不上 Google,稍後會再試', EXPIRED = 'Google 授權已失效,請重新連接';

async function getToken(interactive) {
  try {
    const { token } = await chrome.identity.getAuthToken({ interactive });
    if (token) return token;
  } catch ({ message: m }) {
    if (/network|connection|internet|offline|timed? ?out/i.test(m)) throw fail(OFFLINE);
    if (/client.?id|bad client/i.test(m)) throw fail('Google 用戶端 ID 不正確,請檢查設定', true);
    if (interactive) throw fail(/not approve|cancel|denied|closed/i.test(m) ? '沒有完成 Google 授權' : `Google 授權失敗(${m})`, true);
  }
  throw fail(EXPIRED, true);
}

async function call(url, opt = {}, interactive = false, retried = false) {
  const token = await getToken(interactive);
  const r = await fetch(url, { ...opt, headers: { ...opt.headers, Authorization: 'Bearer ' + token }, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(30000) })
    .catch(() => { throw fail(OFFLINE); });
  if (r.ok) return r;
  if (r.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    if (retried) throw fail(EXPIRED, true);
    return call(url, opt, interactive, true); // 權杖過期,換新的再試一次
  }
  const code = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason || '';
  if (code === 'storageQuotaExceeded') throw fail('Google 雲端硬碟空間已滿');
  if (code === 'accessNotConfigured') throw fail('Google Cloud 專案還沒啟用 Google Drive API');
  if (code === 'insufficientPermissions') throw fail('沒有取得雲端硬碟權限,請重新連接並允許存取', true);
  throw fail(`Google 雲端硬碟暫時無法使用(${r.status} ${code})`);
}

// 最新的一份備份;沒有就是 null(在垃圾桶裡的不算)
export async function find(interactive) {
  const q = "appProperties has { key='mypocket' and value='backup' } and trashed=false";
  const r = await call(`${API}files?${new URLSearchParams({ q, orderBy: 'modifiedTime desc', pageSize: '1', fields: `files(${FIELDS})` })}`, {}, interactive);
  return (await r.json()).files?.[0] || null;
}
export const download = async (id) => (await call(`${API}files/${id}?alt=media`)).text();
export const account = async () => (await (await call(`${API}about?fields=user(emailAddress)`)).json()).user?.emailAddress || '';

// 有 id 就更新同一個檔案(Google 會保留舊版本),沒有就新建。回傳內容的 SHA-256
export async function upload(text, id) {
  const meta = id ? {} : { name: 'My Pocket 備份.json', mimeType: 'application/json', appProperties: { mypocket: 'backup' } };
  const b = 'mypocket' + crypto.randomUUID();
  const part = (s) => `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${s}\r\n`;
  const r = await call(`${UPLOAD}${id ? '/' + id : ''}?uploadType=multipart&fields=${FIELDS}`, {
    method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: `${part(JSON.stringify(meta))}${part(text)}--${b}--`,
  });
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const sha = Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('');
  if ((await r.json()).sha256Checksum !== sha) throw fail('上傳到雲端的檔案不完整,稍後會再試');
  return sha;
}
