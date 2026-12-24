// Passkey(WebAuthn)軟體驗證器:ES256,attestation = none。list 是密碼庫的 passkeys 陣列,會直接修改
import { b64u } from './lib.js';

// My Pocket 的驗證器型號代碼(AAGUID)。全填 0 會被部分網站誤認成別家產品;定下來後請勿更改
const AAGUID = [0x89, 0xf7, 0x33, 0x1f, 0x53, 0x0f, 0x43, 0x3f, 0x85, 0x95, 0x27, 0xe9, 0x30, 0x43, 0xfe, 0xe8];
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
// 可同步的 passkey 計數固定為 0,避免多台電腦次數不同而被網站拒絕
const COUNTER = [0, 0, 0, 0];

const utf8 = (s) => new TextEncoder().encode(s);
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const cat = (...parts) => Uint8Array.from(parts.flatMap((p) => [...p]));

const cborHead = (major, n) => (n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255]);
const cborText = (s) => cat(cborHead(3, s.length), utf8(s));
const cborBytes = (b) => cat(cborHead(2, b.length), b);

// 簽章由 r||s 轉成網站要的 DER 格式
function toDer(raw) {
  const int = (b) => {
    b = b.slice(b.findIndex((x) => x)); // 去掉開頭的 0;最高位是 1 時要補一個 0,才不會變成負數
    if (b[0] & 0x80) b = cat([0], b);
    return cat([0x02, b.length], b);
  };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat([0x30, body.length], body);
}

// a:{ rpId, rpName, clientDataJSON, user:{ id, name, displayName }, algs:[], exclude:[憑證 id] }
export async function createPasskey(list, a) {
  if (a.algs.length && !a.algs.includes(-7)) return { unsupported: true };
  if (list.some((p) => p.rpId === a.rpId && a.exclude.includes(p.id))) return { excluded: true };

  const { publicKey, privateKey } = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey)); // 04 || x || y
  const credId = crypto.getRandomValues(new Uint8Array(32));
  const id = b64u.enc(credId);
  const cose = cat([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20], raw.slice(1, 33), [0x22, 0x58, 0x20], raw.slice(33));
  // 0x5d = UP | UV | BE | BS | AT(BE、BS:可同步、已備份)
  const authData = cat(await sha256(utf8(a.rpId)), [0x5d], COUNTER, AAGUID, [0, credId.length], credId, cose);

  // 保留同帳號的舊 passkey:這時網站還沒確認登記成功,先刪掉可能兩把都不能用
  list.push({
    id, rpId: a.rpId, rpName: a.rpName || a.rpId, userHandle: a.user.id, userName: a.user.name || a.user.displayName || '',
    jwk: await crypto.subtle.exportKey('jwk', privateKey), uses: 0, created: Date.now(),
  });
  return {
    id,
    clientDataJSON: b64u.enc(utf8(a.clientDataJSON)),
    attestationObject: b64u.enc(cat([0xa3], cborText('fmt'), cborText('none'), cborText('attStmt'), [0xa0], cborText('authData'), cborBytes(authData))),
    authData: b64u.enc(authData),
    publicKey: b64u.enc(await crypto.subtle.exportKey('spki', publicKey)),
  };
}

// 新的在前;allow 是網站接受的憑證 id,空的代表不限
export const findPasskeys = (list, { rpId, allow }) => list
  .filter((p) => p.rpId === rpId && (!allow.length || allow.includes(p.id)))
  .sort((a, b) => (b.created || 0) - (a.created || 0))
  .map(({ id, userName, created }) => ({ id, userName, created }));

export async function signPasskey(list, { rpId, id, clientDataJSON }) {
  const p = list.find((x) => x.id === id && x.rpId === rpId);
  if (!p) throw new Error('找不到 passkey');
  const key = await crypto.subtle.importKey('jwk', p.jwk, EC, false, ['sign']);
  const clientData = utf8(clientDataJSON);
  const authData = cat(await sha256(utf8(rpId)), [0x1d], COUNTER); // UP | UV | BE | BS
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, cat(authData, await sha256(clientData)));
  Object.assign(p, { uses: (p.uses || 0) + 1, lastUsed: Date.now() });
  return { id, clientDataJSON: b64u.enc(clientData), authData: b64u.enc(authData), signature: b64u.enc(toDer(new Uint8Array(sig))), userHandle: p.userHandle };
}
