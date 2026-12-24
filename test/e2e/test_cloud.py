"""Google 雲端備份。Google 是模擬的(授權與 Drive API 換成記憶體版本),其餘走真的程式"""
from helpers import Store, answer, login, menu, ok, open_popup, type_password, until

PW, H = '備份密碼 test-1234', 3600000
CLIENT = "if (globalThis.chrome?.runtime?.getManifest) { const m = chrome.runtime.getManifest(); chrome.runtime.getManifest = () => ({ ...m, oauth2: { client_id: '1-fake.apps.googleusercontent.com' } }); }"
FAKE = r"""() => {
  const D = self.D = { files: [], n: 0, calls: [], token: 't1', granted: false, approve: true, offline: false, status: 0, reason: '', corrupt: false };
  const man = chrome.runtime.getManifest(); chrome.runtime.getManifest = () => ({ ...man, oauth2: { client_id: '1-fake.apps.googleusercontent.com' } });
  chrome.identity.getAuthToken = async ({ interactive }) => {
    if (D.offline) throw new Error('OAuth2 request failed: Connection failed (-106).');
    if (!D.granted) { if (!interactive) throw new Error('OAuth2 not granted or revoked.'); if (!D.approve) throw new Error('The user did not approve access.'); D.granted = true; }
    return { token: D.cached ??= D.token };
  };
  chrome.identity.removeCachedAuthToken = async () => { D.cached = null; };
  const real = self.fetch, J = (o, status = 200) => new Response(JSON.stringify(o), { status });
  const E = (s, reason) => J({ error: { errors: [{ reason }] } }, s);
  const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  self.fetch = async (u, o = {}) => {
    u = new URL(u); if (u.hostname !== 'www.googleapis.com') return real(u, o);
    const m = o.method || 'GET'; D.calls.push(m + ' ' + u.pathname);
    if (D.offline) throw new TypeError('Failed to fetch');
    if (o.headers.Authorization !== 'Bearer ' + D.token) return E(401, 'authError');
    if (D.status) return E(D.status, D.reason);
    if (u.pathname === '/drive/v3/about') return J({ user: { emailAddress: 'me@example.com' } });
    const id = u.pathname.split('/files/')[1], view = async (f) => ({ id: f.id, size: String(f.text.length), modifiedTime: new Date(f.t).toISOString(), sha256Checksum: await sha(f.text) });
    if (u.pathname.startsWith('/upload/')) {
      const b = /boundary=(.+)/.exec(o.headers['Content-Type'])[1], p = o.body.split('--' + b).slice(1, 3).map((x) => x.slice(x.indexOf('\r\n\r\n') + 4, -2)), meta = JSON.parse(p[0]);
      let f = D.files.find((x) => x.id === id);
      if (m === 'POST') { f = { id: 'f' + ++D.n, props: meta.appProperties, name: meta.name, old: [] }; D.files.push(f); } else { if (!f) return E(404, 'notFound'); f.old.push(f.text); }
      f.text = D.corrupt ? p[1].slice(0, 50) : p[1]; f.t = Date.now(); return J(await view(f));
    }
    if (id) { const f = D.files.find((x) => x.id === id); return f ? new Response(f.text) : E(404, 'notFound'); }
    if (!u.searchParams.get('q').includes("key='mypocket' and value='backup'") || !u.searchParams.get('q').includes('trashed=false')) return E(400, 'invalid');
    return J({ files: await Promise.all(D.files.filter((f) => f.props?.mypocket === 'backup' && !f.trashed).sort((a, b) => b.t - a.t).slice(0, 1).map(view)) });
  };
}"""


def run(ctx, sw):
    store = Store(sw)
    get = store.get
    D = lambda expr: sw.evaluate('() => { const D = self.D; return (' + expr + '); }')
    google = lambda js: sw.evaluate('() => { const D = self.D; ' + js + '; }')
    badge = lambda: sw.evaluate('() => chrome.action.getBadgeText({})')
    put = lambda *ids: store.set(logins=[login(i) for i in ids])
    age = lambda key, hours: store.patch(key, last=get(key)['last'] - hours * H)
    def fire(ms=900): sw.evaluate('() => chrome.alarms.create("backup-check", { when: Date.now() })'), page.wait_for_timeout(ms)
    enable = lambda pw: (menu(page, '啟用自動備份'), type_password(page, pw, pw), until(page, lambda: get('backup')), page.wait_for_timeout(300))
    connect = lambda: (page.click('[data-do=cloud]'), answer(page, '連接 Google 雲端硬碟'))
    connected = lambda: page.wait_for_selector('.cbox:has-text("me@example.com")')
    ten = [f's{i}' for i in range(10)]

    put(*ten)
    page = open_popup(ctx, sw)
    enable(PW)
    if '換成' in sw.evaluate('() => chrome.runtime.getManifest().oauth2.client_id'):  # 已填入自己的 ID 時略過
        menu(page, '自動備份')
        ok('沒有用戶端 ID 時說明', '填入自己的 Google 用戶端 ID' in page.inner_text('dialog') and page.locator('[data-do=cloud]').count() == 0)
    page.close()

    # 連接
    sw.evaluate(FAKE), ctx.add_init_script(CLIENT)
    small = open_popup(ctx, sw, full=False)
    menu(small, '自動備份')
    ok('小彈窗放得下', small.evaluate("(() => { const r = document.querySelector('dialog').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()"))
    with ctx.expect_page() as opened: small.click('[data-do=cloud]')
    page = opened.value
    google('D.approve = false'), answer(page, '連接 Google 雲端硬碟'), page.wait_for_selector('text=沒有完成 Google 授權')
    ok('拒絕授權時說明,不留下狀態', get('cloud') is None)
    answer(page, '沒有連接成功'), google('D.approve = true'), menu(page, '自動備份'), connect(), connected()
    ok('連接並上傳一份', D('D.files.map((f) => f.name)') == ['My Pocket 備份.json'] and not get('cloud').get('err'))
    page.click('[data-do=close]')
    up = D('D.files[0].text')
    ok('雲端只有加密內容', 'SECRET' not in up and 's1.test' not in up and '"app":"My Pocket"' in up)

    # 自動更新
    put(*ten, 'new'), age('backup', 1), fire()
    ok('有變動就更新同一個檔案', until(page, lambda: D('D.files[0].old.length') == 1) and D('D.files.length') == 1)
    page.wait_for_timeout(300)
    n = D('D.calls.length')
    fire()
    ok('沒變動不連線', D('D.calls.length') == n)
    age('cloud', 25), fire()
    ok('每天核對,相同就不重傳', D('D.calls.length') == n + 1 and D('D.files[0].old.length') == 1)
    google('D.files[0].trashed = true'), age('cloud', 25), fire()
    ok('雲端檔案被刪會補回', D('D.files.length') == 2)
    google('D.token = "t2"'), age('cloud', 25), fire()
    ok('權杖過期自動換新', not get('cloud').get('err') and D('D.cached') == 't2')

    # 失敗與恢復
    def after(js): google(js), store.patch('cloud', want='x'), fire(); return get('cloud')
    ok('斷線先不打擾', '連不上' in after('D.offline = true')['err'] and badge() == '')
    age('cloud', 73), fire()
    ok('三天都不成功才提醒', badge() == '!')
    google('D.offline = false'), fire()
    ok('恢復連線自動補傳', not get('cloud').get('err') and badge() == '')
    ok('空間已滿有說明', '空間已滿' in after('D.status = 403; D.reason = "storageQuotaExceeded"')['err'])
    ok('沒啟用 API 有說明', '還沒啟用' in after('D.reason = "accessNotConfigured"')['err'])
    ok('上傳不完整會發現', '不完整' in after('D.status = 0; D.corrupt = true')['err'])
    ok('授權失效立刻提醒', after('D.corrupt = false; D.granted = false; D.cached = null')['auth'] and badge() == '!')
    page.wait_for_timeout(200), menu(page, '需要處理'), connect(), page.wait_for_selector('.cbox:has-text("上次確認")')
    ok('重新連接後恢復', until(page, lambda: badge() == '') and not get('cloud').get('err'))
    page.click('[data-do=close]')

    keep = D('D.files[1].text')
    put('s1'), age('backup', 1), fire(1500)
    ok('大量減少時雲端也不覆蓋', get('backup')['hold'] and D('D.files[1].text') == keep)
    put(*ten), page.wait_for_timeout(300), menu(page, '自動備份'), page.click('[data-do=now]')
    ok('立即備份也更新雲端', until(page, lambda: 'hold' not in get('backup') and D('D.files[1].text') != keep))
    keep = D('D.files[1].text')
    page.close()

    # 換電腦:什麼都沒有,從雲端還原,接著更新同一份
    store.clear(), (ctx.downloads / 'My Pocket' / 'My Pocket 備份.json').unlink()
    page = open_popup(ctx, sw)
    enable('another-password'), menu(page, '自動備份'), connect()
    answer(page, '雲端已經有一份備份', ''), answer(page, '要取代那份備份嗎', '')
    ok('不會直接蓋掉雲端舊備份', D('D.files[1].text') == keep and get('cloud') is None)
    store.clear(), page.reload(), page.wait_for_timeout(400)
    menu(page, '從備份還原'), answer(page, '從備份還原', 'alt'), type_password(page, PW), answer(page, '還原這份備份嗎')
    ok('從雲端還原成功', len(store.names()) == 10)
    answer(page, '繼續自動備份嗎'), connected()
    ok('還原後接著更新雲端同一份', D('D.files.length') == 2 and D('D.files[1].text') != keep and not get('cloud').get('err'))
    page.click('[data-do=off]'), answer(page, '停止上傳到雲端嗎')
    ok('停止上傳,雲端檔案保留', until(page, lambda: get('cloud') is None) and not D('!!D.files[1].trashed') and '還沒連接' in page.inner_text('dialog'))
    page.click('[data-do=close]'), google('D.files = []'), menu(page, '從備份還原'), answer(page, '從備份還原', 'alt'), page.wait_for_selector('text=雲端沒有找到備份')
    ok('雲端沒有備份時說明', True)
