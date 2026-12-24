// 網站圖示:直接向網站自己抓,不經第三方,結果存在本機快取。需要 DOM,只能在彈窗頁面使用
import { isLocalHost } from './lib.js';
import { regDomain } from './psl.js';

const DAY = 864e5, MAX_PX = 128, MAX_BYTES = 1.5e6, MAX_HTML = 4e5;
const request = (url) => fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(6000) });

// 下載並轉成最大 128px 的 PNG:{ d: data URL, px }。不是圖片、太小或全透明就回傳 null
async function loadImage(url) {
  const r = await request(url);
  if (!r.ok || +r.headers.get('content-length') > MAX_BYTES) return null;
  let blob = await r.blob();
  if (blob.size > MAX_BYTES) return null;
  const svg = /<svg[\s>]/i.test(await blob.slice(0, 2000).text());
  if (svg) blob = new Blob([blob], { type: 'image/svg+xml' });
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try {
    await img.decode();
    const w = img.naturalWidth || MAX_PX, h = img.naturalHeight || MAX_PX;
    const px = svg ? MAX_PX : Math.min(MAX_PX, Math.max(w, h)), k = px / Math.max(w, h);
    if (px < 12) return null;
    const c = Object.assign(document.createElement('canvas'), { width: px, height: px });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (px - w * k) / 2, (px - h * k) / 2, w * k, h * k);
    const a = g.getImageData(0, 0, px, px).data;
    let seen = 0, light = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i + 3] > 40) { seen++; if (Math.min(a[i], a[i + 1], a[i + 2]) > 225) light++; }
    if (seen < px * px * 0.01) return null;
    // 透明底的白色圖示在白底上看不見,補上深色底
    if (light > seen * 0.95 && seen < px * px * 0.9) {
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = '#383234';
      g.fillRect(0, 0, px, px);
    }
    return { d: c.toDataURL('image/png'), px };
  } finally { URL.revokeObjectURL(img.src); }
}

// 只讀網頁開頭(圖示都宣告在 <head>),不下載整頁
async function readHead(r) {
  const reader = r.body.getReader(), dec = new TextDecoder();
  let html = '';
  try {
    while (html.length < MAX_HTML && !/<\/head>/i.test(html.slice(-70000))) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
    }
  } catch {} // 中途斷線:有讀到的部分就先用
  reader.cancel().catch(() => {});
  return html;
}
// 網頁宣告的圖示網址,適合的在前
function iconLinks(html, pageUrl) {
  const doc = new DOMParser().parseFromString(html.replace(/<\/?template\b[^>]*>/gi, ''), 'text/html'); // 有些網站把圖示放在 <template> 裡
  const base = URL.parse(doc.querySelector('base[href]')?.getAttribute('href') || '', pageUrl) || pageUrl;
  const out = [];
  for (const l of doc.querySelectorAll('link[rel][href]')) {
    const rel = l.rel.toLowerCase().split(/\s+/), href = l.getAttribute('href');
    const apple = rel.some((x) => x.startsWith('apple-touch-icon'));
    if (!(apple || rel.includes('icon')) || /dark/.test(l.media)) continue; // 單色的 mask-icon 也略過
    const size = parseInt(l.getAttribute('sizes'), 10) || 0, svg = /svg/.test(l.type) || /\.svg(\?|$)/i.test(href);
    const score = svg ? 90 : size >= 96 ? 100 - Math.min(size, 1000) / 100 : apple ? 85 : size || 40;
    const url = URL.parse(href, base)?.href;
    if (url) out.push({ url, score });
  }
  return [...new Set(out.sort((a, b) => b.score - a.score).map((x) => x.url))].slice(0, 5);
}

// 抓一個網站的圖示:{ d: data URL 或空字串, reached: 是否連得上 }
export async function fetchIcon(host) {
  if (isLocalHost(host)) return { d: '', reached: true };
  const site = regDomain(host);
  let best = null, reached = false;
  // 依序試:網站本身 → 主網域(子網域常沒有圖示)→ www
  for (const h of new Set([host, site, 'www.' + site])) {
    let urls = [`https://${h}/apple-touch-icon.png`, `https://${h}/favicon.ico`];
    try {
      const r = await request(`https://${h}/`);
      reached = true;
      const links = iconLinks(await readHead(r), r.url);
      // 被轉到別的網站(例如共用登入頁)時,那邊的圖示最後才考慮
      urls = regDomain(new URL(r.url).hostname) === site ? [...links, ...urls] : [...urls, ...links];
    } catch {}
    for (const u of urls) {
      const x = await loadImage(u).catch(() => null);
      if (x && !(best?.px >= x.px)) best = x;
      if (best?.px >= 64) break;
    }
    if (best) break;
  }
  return { d: best?.d || '', reached: reached || !!best };
}

// ---------- 快取:{ 網域: { d, t 時間, off 當時連不上 } } ----------
const edit = (fn) => navigator.locks.request('my-pocket-icons', async () => {
  const { icons } = await chrome.storage.local.get({ icons: {} });
  fn(icons);
  await chrome.storage.local.set({ icons });
});
// 回傳 { 網域: { d, stale } },並清掉已不在密碼庫裡的網站。stale 是該重抓的,更新前先沿用。
// 抓到的保留 30 天、確定沒有的 3 天、連不上的(例如當時斷網)10 分鐘後就重試
export async function loadIcons(hosts) {
  const keep = new Set(hosts), { icons } = await chrome.storage.local.get({ icons: {} });
  const gone = Object.keys(icons).filter((h) => !keep.has(h));
  if (gone.length) await edit((all) => { for (const h of gone) delete all[h]; });
  return Object.fromEntries(Object.entries(icons).filter(([h]) => keep.has(h)).map(([h, { d, t, off }]) =>
    [h, { d, stale: Date.now() - t > (d ? 30 * DAY : off ? DAY / 144 : 3 * DAY) }]));
}
export const saveIcons = (got) => edit((icons) => {
  for (const [h, { d, reached }] of Object.entries(got)) {
    if (!d && icons[h]?.d) icons[h].t = Date.now() - 29 * DAY; // 這次沒抓到就沿用舊圖示,明天再試
    else icons[h] = { d, t: Date.now(), ...(reached ? {} : { off: true }) };
  }
});
