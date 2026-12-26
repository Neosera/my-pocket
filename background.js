// 背景:唯一能讀寫密碼庫的地方,網頁裡的內容腳本只能透過訊息要求
import { fixUrl, genPassword, hostOf, idsOf, loginsFor, mainId, nameId, rpIdOk, safeOn, sameSite, totpCode } from './lib.js';
import { getData, linkPasskeys, newLogin, update } from './store.js';
import { createPasskey, findPasskeys, signPasskey } from './passkey.js';
import * as backup from './backup.js';

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
backup.start();

// 來源一律以瀏覽器提供的 sender 為準,不相信訊息裡自稱的網域
function pageOf(sender) {
  const { origin, hostname } = new URL(sender.origin ?? sender.url); // 沙盒頁面的 origin 是 "null",會在這裡丟出錯誤
  return { origin, hostname, host: hostOf(origin) };
}
function loginFor(logins, id, sender) {
  const { origin, host } = pageOf(sender);
  const l = loginsFor(logins, host).find((x) => x.id === id);
  if (!l) throw new Error('找不到帳號');
  if (!safeOn(l, origin)) throw new Error('這個頁面沒有加密(HTTP),為了安全不填入');
  return l;
}

// ---------- 登入後詢問儲存:暫存在 session(只在記憶體),使用者決定後才刪除 ----------
const PENDING_MS = 120000;
const pendingKey = (tabId) => 'pending_' + tabId;
async function readPending(sender) {
  const key = pendingKey(sender.tab.id);
  const p = (await chrome.storage.session.get(key))[key];
  return p && Date.now() - p.t < PENDING_MS ? p : null;
}
const clearPending = (tabId) => chrome.storage.session.remove(pendingKey(tabId));
chrome.tabs.onRemoved.addListener(clearPending);

// 這組帳密是新的(new)、已經存過(none)、要更新(update),還是沒抓到帳號、要讓使用者從 choices 選(ask)
function matchPending(p, logins) {
  const user = p.username.toLowerCase();
  const choices = loginsFor(logins, p.host).filter((l) => !user || idsOf(l).some((v) => v.toLowerCase() === user));
  return { choices, mode: !choices.length ? 'new' : choices.some((l) => l.password === p.password) ? 'none' : user ? 'update' : 'ask' };
}

// ---------- Passkey ----------
function checkRp(sender, rpId) {
  const { origin, hostname } = pageOf(sender);
  if (sender.frameId !== 0 || !(origin.startsWith('https:') || hostname === 'localhost') || !rpIdOk(rpId, hostname)) throw new Error('passkey 的網域與網站不符');
  return origin;
}
const clientData = (type, { challenge, rpId }, sender) => JSON.stringify({ type, challenge: String(challenge), origin: checkRp(sender, rpId), crossOrigin: false });

// ---------- 網頁可以要求的 ----------
const pageHandlers = {
  async listForHost(m, sender) {
    const { origin, host } = pageOf(sender);
    const all = loginsFor((await getData()).logins, host), safe = all.filter((l) => safeOn(l, origin));
    return { list: safe.map((l) => ({ id: l.id, name: l.name, user: mainId(l), hasTotp: !!l.totp })), blocked: all.length - safe.length };
  },
  fill: ({ id }, sender) => update((d) => {
    const l = loginFor(d.logins, id, sender);
    l.lastFill = Date.now();
    return { mail: mainId(l), name: nameId(l), password: l.password };
  }),
  totp: async ({ id }, sender) => (await totpCode(loginFor((await getData()).logins, id, sender).totp)).code,
  gen: () => genPassword(),

  async pending({ username, password }, sender) {
    const { origin, host } = pageOf(sender);
    const old = await readPending(sender);
    const prev = old && sameSite(old.host, host) ? old : null; // 別的網站輸入的帳號不能沿用
    let rec;
    if (!password && prev?.password) rec = { ...prev, nextUser: username }; // 已有等待儲存的密碼:只記下帳號,不要蓋掉
    else {
      username ||= prev?.nextUser || prev?.username || '';
      const repeat = prev?.username === username && prev.password === password;
      rec = { id: repeat ? prev.id : crypto.randomUUID(), host, url: origin, t: Date.now(), username, password };
    }
    await chrome.storage.session.set({ [pendingKey(sender.tab.id)]: rec });
  },
  async peekPending(m, sender) {
    const p = await readPending(sender);
    if (!p?.password) return { mode: 'none' };
    const { mode, choices } = matchPending(p, (await getData()).logins);
    if (mode === 'none') await clearPending(sender.tab.id);
    return { mode, id: p.id, site: p.host, username: p.username, choices: choices.map((l) => ({ id: l.id, label: mainId(l) || l.name })) };
  },
  // to:沒抓到帳號時,使用者選擇要更新的那一筆;沒有就另存新的
  async savePending({ id, to }, sender) {
    const p = await readPending(sender);
    if (p?.id !== id) throw new Error('這組密碼已過期,請重新登入一次');
    await update(({ logins }) => {
      const { mode, choices } = matchPending(p, logins);
      const login = choices.find((l) => (to ? l.id === to : mode === 'update'));
      if (to && !login) throw new Error('找不到這個帳號');
      if (login) Object.assign(login, { password: p.password, modified: Date.now() });
      else if (mode !== 'none') logins.push(newLogin({ name: p.host, urls: [fixUrl(p.url)], username: p.username, password: p.password }));
    });
    await clearPending(sender.tab.id);
  },
  async dropPending({ id }, sender) {
    if ((await readPending(sender))?.id === id) await clearPending(sender.tab.id);
  },

  pkCreate(m, sender) {
    const clientDataJSON = clientData('webauthn.create', m, sender);
    return update(async (d) => {
      const r = await createPasskey(d.passkeys, { ...m, clientDataJSON });
      linkPasskeys(d);
      return r;
    });
  },
  // total:不看網站的清單時,這個網域共有幾把(用來說明為什麼沒接手)
  async pkFind({ rpId, allow }, sender) {
    checkRp(sender, rpId);
    const { passkeys } = await getData();
    return { list: findPasskeys(passkeys, { rpId, allow }), total: findPasskeys(passkeys, { rpId, allow: [] }).length };
  },
  pkSign(m, sender) {
    const clientDataJSON = clientData('webauthn.get', m, sender);
    return update((d) => signPasskey(d.passkeys, { rpId: m.rpId, id: m.id, clientDataJSON }));
  },
  // iframe 裡的提示轉給最上層頁面顯示
  pkNote: (m, sender) => chrome.tabs.sendMessage(sender.tab.id, { type: 'pkNote', host: pageOf(sender).hostname }, { frameId: 0 }),
};

// ---------- 只有 My Pocket 自己的頁面可以要求的(在背景執行,彈窗關掉也會做完) ----------
const ownHandlers = {
  backupSetup: backup.setup,
  backupNow: () => backup.run(true),
  cloudConnect: backup.cloudConnect,
  cloudOff: backup.cloudOff,
  cloudGet: backup.cloudGet,
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handlers = sender.url?.startsWith(chrome.runtime.getURL('')) ? ownHandlers : pageHandlers;
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, msg?.type)) return false;
  (async () => handlers[msg.type](msg, sender))().then(
    (r) => sendResponse({ ok: true, r }),
    (e) => sendResponse({ ok: false, error: e.message }),
  );
  return true;
});
