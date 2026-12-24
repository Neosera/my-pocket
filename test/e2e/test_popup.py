"""彈窗(800×600)的每個按鈕"""
from helpers import Store, answer, folder, login, menu, ok, open_popup


def run(ctx, sw):
    store, errors = Store(sw), []
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    ctx.route('https://**', lambda r: r.abort())
    ctx.on('weberror', lambda e: errors.append(str(e.error)))
    store.set(
        logins=[login('aa', email='aa@example.com', totp='GEZDGNBVGY3TQOJQ', notes='note', modified=3), login('bb', modified=2), login('cc', username='very.long.address@subdomain.example.com', folderId='f1', name='名字非常非常長的服務 Very Long Service Name')],
        folders=[folder(f'f{i}', f'F{i}') for i in range(20)],
        passkeys=[{'id': 'pk1', 'rpId': 'aa.test', 'rpName': 'AA', 'userHandle': 'dQ', 'userName': 'user-aa', 'loginId': 'aa', 'jwk': {}, 'created': 1}])
    page = open_popup(ctx, sw, full=False)
    gap = lambda: page.wait_for_timeout(200)
    seen = lambda s: page.locator(s).count() > 0
    do = lambda name: (page.click(f'[data-do={name}]'), gap())
    select = lambda id: (page.click(f'.item[data-id={id}]'), gap())
    order = lambda: page.locator('.item').evaluate_all('l => l.map((n) => n.dataset.id)')
    clip = lambda: page.evaluate('navigator.clipboard.readText()')
    def inside(sel): return page.evaluate('(s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; }', sel)

    # 列表與資料夾
    ok('最近用過的在前', order() == ['aa', 'bb', 'cc'], order())
    ok('沒有橫向捲軸', page.evaluate('[...document.querySelectorAll("#side, #items, #detail")].every((n) => n.scrollWidth <= n.clientWidth)'))
    page.fill('#q', 'long'), gap()
    ok('搜尋', order() == ['cc'])
    page.keyboard.press('Escape'), gap()
    ok('Esc 清除搜尋', page.input_value('#q') == '' and len(order()) == 3)
    page.click('[data-folder=f1] [data-do=folder]'), gap()
    ok('資料夾', order() == ['cc'])
    page.click('[data-folder=none] [data-do=folder]'), gap()
    ok('其他', order() == ['aa', 'bb'])
    page.click('[data-folder=""] [data-do=folder]')
    page.drag_and_drop('.item[data-id=bb]', '[data-folder=f2]'), gap()
    ok('拖曳項目到資料夾', store.get('logins')[1]['folderId'] == 'f2')
    page.drag_and_drop('[data-folder=f2]', '[data-folder=f0]', target_position={'x': 40, 'y': 3}), gap()
    ok('拖曳調整資料夾順序', [f['id'] for f in store.get('folders')][:3] == ['f2', 'f0', 'f1'])

    # 詳情
    select('aa')
    for name, want in (('copyUser', 'user-aa'), ('copyEmail', 'aa@example.com'), ('copyPassword', 'SECRET-aa'), ('copyNotes', 'note')):
        page.click(f'#detail [data-do={name}] small'), gap()
        ok(name, clip() == want, clip())
    page.click('#detail [data-do=copyTotp] small'), gap()
    ok('copyTotp', len(clip()) == 6 and clip().isdigit() and page.inner_text('#totp').replace(' ', '') == clip())
    do('togglePassword')
    ok('顯示密碼', 'SECRET-aa' in page.inner_text('#detail'))
    select('bb'), select('aa')
    ok('換項目後密碼自動隱藏', 'SECRET-aa' not in page.inner_text('#detail'))
    do('togglePasskey')
    ok('passkey 詳細資料', 'pk1' in page.inner_text('.pk'))
    do('deletePasskey')
    ok('刪 passkey 前確認,視窗在畫面內', inside('dialog.ask'))
    page.keyboard.press('Escape'), gap()
    do('move')
    ok('20 個資料夾的選單不超出畫面', inside('.pop'))
    page.keyboard.press('Escape'), gap()
    ok('Esc 關選單', not seen('.pop'))
    do('move'), page.click('.pop button:has-text("F1") >> nth=0'), gap()
    ok('用選單移動', page.inner_text('[data-do=move]').strip() == 'F1')
    page.click('#btn-mask'), gap()
    ok('隱私遮罩', page.evaluate('getComputedStyle(document.querySelector(".secret")).filter') == 'blur(5px)')
    page.click('#btn-mask')

    # 編輯:內容不遺失
    typed = lambda: seen('.edit') and page.input_value('#f-notes') == 'typed'
    edit = lambda: (select('aa'), do('edit'), page.fill('#f-notes', 'typed'), gap())
    edit()
    page.fill('#q', 'bb'), gap(), page.click('#btn-mask'), page.click('#btn-mask'), page.fill('#q', ''), gap()
    ok('編輯中搜尋、按遮罩不清空', typed())
    for name, sel in (('別的項目', '.item[data-id=bb]'), ('資料夾', '[data-folder=f1] [data-do=folder]'), ('+', '#btn-add'), ('產生器', '#btn-gen'), ('返回', '[data-do=cancelEdit]')):
        page.click(sel), answer(page, '放棄這次修改嗎', '')
        ok(f'編輯中點「{name}」會先問', typed())
    page.close()
    page = open_popup(ctx, sw, full=False)
    ok('彈窗關掉再開,草稿還在', typed())
    page.keyboard.press('Escape'), page.wait_for_selector('dialog.ask'), page.keyboard.press('Escape'), gap()
    ok('Esc 只關最上面一層', typed() and not seen('dialog'))
    do('cancelEdit'), answer(page, '放棄這次修改嗎')
    page.close()
    page = open_popup(ctx, sw, full=False)
    ok('放棄後草稿清除', not seen('.edit'))
    select('aa'), do('edit'), select('bb')
    ok('沒改就不問', not seen('dialog') and not seen('.edit'))
    edit(), do('addUrl'), page.locator('.url').last.fill('localhost:8080'), page.focus('#f-name'), page.keyboard.press('Enter'), gap()
    l = store.get('logins')[0]
    ok('Enter 儲存,其他欄位不變', (l['notes'], l['urls'], l['username'], l['email'], l['password'], l['folderId']) == ('typed', ['https://aa.test', 'localhost:8080'], 'user-aa', 'aa@example.com', 'SECRET-aa', 'f1'), l)
    page.click('#btn-add'), page.fill('#f-name', 'new'), do('fillGenerated')
    page.close()
    page = open_popup(ctx, sw, full=False)
    ok('新增到一半也接得上', page.input_value('#f-name') == 'new' and len(page.input_value('#f-password')) == 20)
    page.fill('#f-totp', '不是金鑰'), do('saveEdit')
    ok('金鑰不對不能儲存', '不太對' in page.inner_text('#toast') and seen('.edit'))
    page.fill('#f-totp', ''), do('saveEdit')
    ok('新增成功', len(store.get('logins')) == 4 and not seen('.edit') and page.inner_text('h1') == 'new')

    # 資料夾視窗
    do('newFolder')
    ok('資料夾視窗在畫面內', inside('dialog'))
    page.keyboard.press('Escape'), gap()
    ok('Esc 關資料夾視窗', not seen('dialog'))
    do('newFolder'), page.fill('#folder-name', '新的'), page.click('[data-v=star]'), page.keyboard.press('Tab'), page.focus('#folder-name'), page.keyboard.press('Enter'), gap()
    f = store.get('folders')[-1]
    ok('按 Enter 新增資料夾,視窗關閉', (f['name'], f['icon']) == ('新的', 'star') and not seen('dialog'), f)
    page.hover('[data-folder=f1]'), page.click('[data-folder=f1] [data-do=editFolder]'), page.click('[data-do=remove]'), answer(page, '刪除資料夾「F1」嗎')
    ok('刪除資料夾,項目留下', all(f['id'] != 'f1' for f in store.get('folders')) and len(store.get('logins')) == 4 and all(l.get('folderId') != 'f1' for l in store.get('logins')))

    # 產生器
    page.click('#btn-gen'), gap(), do('genCopy')
    old = page.inner_text('.out')
    ok('產生器複製', clip() == old and len(old) == 20)
    do('genNew')
    ok('換一個', page.inner_text('.out') != old)
    page.uncheck('#gen-symbols'), page.fill('#gen-len', '32'), gap()
    ok('長度與符號', page.inner_text('.out').isalnum() and len(page.inner_text('.out')) == 32)
    page.click('#btn-add'), page.fill('#f-name', 'gen'), do('saveEdit')
    ok('從產生器新增,存完看到新項目', seen('h1') and page.inner_text('h1') == 'gen')
    do('edit'), page.fill('#f-notes', 'keep')
    page.evaluate('() => { const s = chrome.storage.local, old = s.set; s.set = async () => { s.set = old; throw new Error("full"); }; }')
    do('saveEdit')
    ok('寫入失敗會提示,草稿還在', '沒有存成功' in page.inner_text('#toast') and page.evaluate('chrome.storage.session.get("draft").then((r) => r.draft?.item.notes)') == 'keep')
    do('saveEdit')
    ok('可以直接再存一次', not seen('.edit') and [l['notes'] for l in store.get('logins') if l['name'] == 'gen'] == ['keep'])

    # 垃圾桶
    select('aa'), do('delete'), answer(page, '也會一起刪除')
    ok('刪除後進垃圾桶', 'aa' not in store.names() and store.get('passkeys') == [])
    menu(page, '垃圾桶(1)')
    ok('垃圾桶視窗在畫面內', inside('dialog'))
    do('back')
    ok('還原項目與 passkey', 'aa' in store.names() and len(store.get('passkeys')) == 1 and '垃圾桶是空的' in page.inner_text('dialog'))
    page.mouse.click(5, 5), gap()
    ok('點視窗外面會關閉', not seen('dialog'))
    store.set(trash=[{'id': 'o', 't': page.evaluate('Date.now() - 91 * 864e5'), 'name': 'old', 'passkeys': []}]), page.wait_for_timeout(300)
    page.click('#btn-set')
    ok('超過 90 天自動清除', seen('.pop button:has-text("垃圾桶(0)")'))
    page.click('#btn-set'), gap()
    ok('再按一次設定會收起', not seen('.pop'))

    with ctx.expect_page() as opened: page.click('#btn-full')
    ok('展開到分頁', 'full=1' in opened.value.url)

    # 目前網站的帳號置頂;新增時帶入網址
    page = ctx.new_page()
    page.add_init_script('chrome.tabs.query = async () => [{ url: "http://login.bb.test/x" }]')
    page.goto(sw.url.replace('background.js', 'popup.html')), page.wait_for_selector('.here')
    ok('目前網站的帳號置頂', page.locator('.here .item').get_attribute('data-id') == 'bb')
    page.click('#btn-add')
    ok('新增時帶入目前網址', page.locator('.url').input_value() == 'http://login.bb.test')
    ok('沒有程式錯誤', not errors, errors)
