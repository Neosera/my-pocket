// 純函式:網域比對、密碼產生、兩步驗證碼、base64url
import { regDomain } from './psl.js';

export const b64u = {
  enc: (buf) => btoa(Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

// ---------- 網域 ----------
export const toUrl = (s) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s);
export function hostOf(url) {
  try { return new URL(toUrl(url)).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
// 補全使用者輸入的網址:example.com → https://example.com/(本機與區網用 http)。看不懂的保持原樣
export function fixUrl(s) {
  s = s.trim();
  if (/^(https?:\/\/)?$/i.test(s)) return '';
  const host = hostOf(s);
  if (!host) return s;
  if (!s.includes('://')) s = (isLocalHost(host) ? 'http://' : 'https://') + s;
  return /^https?:\/\/[^/?#]+$/i.test(s) ? s + '/' : s;
}
export const hostsOf = (l) => l.urls.map(hostOf).filter(Boolean);

// 2 = 完全相同,1 = 同一個可註冊網域(a.example.co.uk ≈ example.co.uk),0 = 不符。
// github.io 這類公共後綴的每個子網域屬於不同的人,必須完全相同
function hostScore(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 2;
  const reg = regDomain(a);
  return reg.includes('.') && reg === regDomain(b) ? 1 : 0;
}
export const sameSite = (a, b) => hostScore(a, b) > 0;

// 屬於這個網站的項目,最相近的在前
export function loginsFor(logins, host) {
  const score = (l) => Math.max(0, ...hostsOf(l).map((h) => hostScore(h, host)));
  return logins.map((l) => [score(l), l]).filter(([s]) => s).sort((a, b) => b[0] - a[0]).map(([, l]) => l);
}

// 沒加密的 HTTP 頁面可能被竄改:只有本機、區網,或項目本來就存成 http:// 才能填入
export const isLocalHost = (h) => !h.includes('.') || /^[\d.]+$/.test(h) || h.startsWith('[') || /\.(localhost|local|lan|home|internal|test)$/.test(h);
export function safeOn(l, origin) {
  const { protocol, hostname } = new URL(origin);
  return protocol === 'https:' || isLocalHost(hostname) || l.urls.some((u) => /^http:\/\//i.test(u) && sameSite(hostOf(u), hostOf(origin)));
}

// rpId 必須是目前主機本身或上層網域,且不能是公共後綴
export function rpIdOk(rpId, host) {
  if (!rpId || !host) return false;
  const reg = regDomain(host);
  return rpId === host || (host.endsWith('.' + rpId) && (rpId === reg || rpId.endsWith('.' + reg)));
}

// ---------- 電郵與用戶名 ----------
// 一個項目可以有電郵、用戶名,或兩者都有。只有一個時存在 username
export const isMail = (s) => s.includes('@');
export const idsOf = (l) => [...new Set([l.username, l.email])].filter(Boolean).sort((a, b) => isMail(b) - isMail(a)); // 電郵在前
export const mainId = (l) => idsOf(l)[0] || '';
export const nameId = (l) => idsOf(l).find((v) => !isMail(v)) || mainId(l);
export function splitIds(a, b) {
  const l = { username: a, email: b }, username = nameId(l);
  return { username, email: idsOf(l).find((v) => v !== username) || '' };
}

// ---------- 密碼產生 ----------
function rnd(n) {
  const limit = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1); // 超過 limit 就重抽,避免偏差
  do crypto.getRandomValues(a); while (a[0] >= limit);
  return a[0] % n;
}
export function genPassword(len = 20, symbols = true) {
  const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', ...(symbols ? ['!@#$%^&*-_+=?'] : [])];
  const all = sets.join('');
  const out = sets.map((s) => s[rnd(s.length)]); // 每一類至少一個
  while (out.length < len) out.push(all[rnd(all.length)]);
  for (let i = out.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

// ---------- 兩步驗證碼(TOTP,RFC 6238) ----------
function b32decode(s) {
  let bits = '';
  for (const c of s.replace(/[\s=-]/g, '').toUpperCase()) {
    const i = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    if (i < 0) throw new Error('金鑰不是有效的 Base32');
    bits += i.toString(2).padStart(5, '0');
  }
  return Uint8Array.from(bits.match(/.{8}/g) || [], (b) => parseInt(b, 2));
}
// input:Base32 金鑰,或 otpauth:// 連結
export async function totpCode(input, now = Date.now()) {
  const q = /^\s*otpauth:\/\//i.test(input) ? new URL(input.trim()).searchParams : new URLSearchParams({ secret: input });
  const digits = +(q.get('digits') || 6), period = +(q.get('period') || 30);
  const hash = (q.get('algorithm') || 'SHA1').toUpperCase().replace(/^SHA-?/, 'SHA-');
  const key = await crypto.subtle.importKey('raw', b32decode(q.get('secret') || ''), { name: 'HMAC', hash }, false, ['sign']);
  const sec = Math.floor(now / 1000), msg = new DataView(new ArrayBuffer(8));
  msg.setBigUint64(0, BigInt(Math.floor(sec / period)));
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, msg));
  const bin = mac.getUint32(mac.getUint8(mac.byteLength - 1) & 15) & 0x7fffffff;
  return { code: String(bin % 10 ** digits).padStart(digits, '0'), period, remaining: period - (sec % period) };
}
