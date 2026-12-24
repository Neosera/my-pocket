"""網站圖示(全部用假網站,不連外)。Playwright 會擋掉 /favicon.ico,所以用 apple-touch-icon.png"""
import struct, time, zlib
from helpers import Store, login, ok, open_popup


def png(n, rgba, frac=1.0):  # n×n,上方 frac 比例填色,其餘透明
    rows = b''.join(b'\0' + (bytes(rgba) if y < n * frac else b'\0\0\0\0') * n for y in range(n))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


RED, GREEN, WHITE = (255, 0, 0, 255), (0, 200, 0, 255), (255, 255, 255, 255)
head = lambda links='': f'<!doctype html><head>{links}</head>'.encode()
SITES = {
    'big.example/': head('<link rel="mask-icon" href="/mask.png" sizes="512x512"><link rel=icon sizes=16x16 href=/s.png><link rel="icon" sizes="192x192" href="/b.png?a=1&amp;b=2">'),
    'big.example/mask.png': png(200, RED), 'big.example/s.png': png(16, RED), 'big.example/b.png': png(192, GREEN),
    'tpl.example/': head('<template><link rel="icon" sizes="96x96" href="/t.png"></template>'), 'tpl.example/t.png': png(96, GREEN),
    'login.main.example/': head(), 'main.example/': head(), 'main.example/apple-touch-icon.png': png(64, GREEN),
    'white.example/': head(), 'white.example/apple-touch-icon.png': png(64, WHITE, 0.5),
    'svg.example/': head('<link rel="icon" href="/i.svg">'), 'svg.example/i.svg': b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#00c800"/></svg>',
    'html.example/': head(), 'html.example/apple-touch-icon.png': b'<!doctype html><p>not an icon</p>' * 9,
}
PICK = '''async (h) => {
  const r = await (await import('/favicon.js')).fetchIcon(h);
  if (!r.d) return [0, r.reached];
  const i = new Image(); i.src = r.d; await i.decode();
  const n = i.naturalWidth, c = Object.assign(document.createElement('canvas'), { width: n, height: n }), g = c.getContext('2d');
  g.drawImage(i, 0, 0);
  return [n, [...g.getImageData(n >> 1, n >> 2, 1, 1).data], [...g.getImageData(n >> 1, n - 3, 1, 1).data]];
}'''


def run(ctx, sw):
    hits, store = [], Store(sw)
    def route(r):
        key = r.request.url.split('://')[1].split('?')[0]
        hits.append(key)
        if 'offline' in key: return r.abort('internetdisconnected')
        body = SITES.get(key)
        r.fulfill(status=200 if body else 404, body=body or b'', content_type='text/html' if key.endswith('/') else 'application/octet-stream')
    ctx.route('**/*.example/**', route)
    page = open_popup(ctx, sw)
    pick = lambda host: page.evaluate(PICK, host)
    r = pick('big.example'); ok('選大圖、略過 mask-icon、縮到 128px', r[0] == 128 and r[1][1] > 150 and r[1][0] < 50, r)
    r = pick('tpl.example'); ok('讀得到 template 裡的圖示', r[0] == 96, r)
    r = pick('login.main.example'); ok('子網域沒有就用主網域', r[0] == 64, r)
    r = pick('white.example'); ok('白色圖示補深色底', r[2][3] == 255 and r[2][0] < 90 and r[1][0] > 250, r)
    r = pick('svg.example'); ok('SVG 轉成清晰的 PNG', r[0] == 128 and r[1][1] > 150, r)
    ok('不是圖片就不收', pick('html.example') == [0, True])
    ok('連不上會標記', pick('offline.example') == [0, False])
    page.close(), hits.clear()

    # 快取:連不上的 10 分鐘後重試、確定沒有的 3 天、過期的先沿用、刪掉的網站清除
    now, minute, old = int(time.time() * 1000), 60000, 'data:image/png;base64,AAAA'
    hosts = ['big.example', 'offline.example', 'html.example', 'offline2.example']
    store.set(logins=[login(h.split('.')[0], h) for h in hosts], icons={
        'gone.example': {'d': old, 't': now}, 'offline.example': {'d': '', 'off': True, 't': now - 11 * minute},
        'html.example': {'d': '', 't': now - 600 * minute}, 'offline2.example': {'d': old, 't': now - 40 * 1440 * minute}})
    page = open_popup(ctx, sw)
    page.wait_for_selector('.item .av[data-host="big.example"] img')
    ok('畫面直接換上新圖示', True)
    page.wait_for_timeout(500)
    icons = store.get('icons')
    ok('已刪除網站的快取會清掉', sorted(icons) == sorted(hosts), sorted(icons))
    ok('連不上的會重試', any(h.startswith('offline.example') for h in hits))
    ok('確定沒有的不重抓', not any(h.startswith('html.example') for h in hits), hits)
    ok('更新失敗時沿用舊圖示', icons['offline2.example']['d'] == old)
