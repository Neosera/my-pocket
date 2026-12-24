// 彈窗的狀態。S 是密碼庫目前的內容加上畫面狀態;資料一變動就呼叫 onChange 登記的函式重畫
import { hostOf } from './lib.js';
import { getData, KEYS, linkPasskeys, update } from './store.js';
import { getCloud, getState } from './backup.js';

export const FULL = location.search.includes('full'); // 在整個分頁中開啟
export const S = {
  logins: [], passkeys: [], folders: [], trash: [], backup: null, cloud: null,
  site: '', host: '', // 目前分頁的來源(https://example.com)與網域
  folder: '', // '' 全部、'none' 其他,或資料夾 id
  query: '', selected: null, editing: null, gen: false, shownPw: null, openPk: null,
  mask: localStorage.mask === '1',
};

const listeners = [];
export const onChange = (fn) => listeners.push(fn);
const notify = () => { for (const fn of listeners) fn(); };

async function read() {
  Object.assign(S, await getData(), { backup: await getState(), cloud: await getCloud() });
  if (S.folder !== 'none' && !S.folders.some((f) => f.id === S.folder)) S.folder = '';
}
export async function load() {
  if (linkPasskeys(await getData())) await update((d) => { linkPasskeys(d); });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  S.site = /^https?:/.test(tab?.url) ? new URL(tab.url).origin : '';
  S.host = hostOf(S.site);
  await read();
  notify();
}
// 修改資料並更新畫面
export async function change(fn) {
  const r = await update(fn);
  await read();
  notify();
  return r;
}
// 別的地方(網頁儲存、另一個視窗、背景備份)改了資料時跟著更新
const WATCH = [...KEYS, 'backup', 'cloud'], snapshot = () => JSON.stringify(WATCH.map((k) => S[k]));
let timer;
chrome.storage.local.onChanged.addListener((c) => {
  if (!WATCH.some((k) => c[k])) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const was = snapshot();
    await read();
    if (snapshot() !== was) notify(); // 自己剛改的,畫面已是最新
  }, 100);
});

// 請背景做事:彈窗關掉也會做完
export async function sendBg(type, args) {
  const x = await chrome.runtime.sendMessage({ type, ...args });
  await read();
  notify();
  if (!x?.ok) throw new Error(x?.error || '沒有回應');
  return x.r;
}
