"""網頁表單:自動填入、驗證碼、強密碼、儲存提示"""
from helpers import Store, click_shadow, login, ok, texts, wait_text


def run(ctx, sw):
    store, page = Store(sw), ctx.new_page()
    store.set(logins=[login('a', 'localhost', name='Local', username='bob', email='bob@example.com', totp='GEZDGNBVGY3TQOJQ')])
    value = lambda *ids: [page.input_value('#' + i) for i in ids]
    def visit(name):
        page.goto(f'{ctx.site}/{name}.html')
        page.wait_for_timeout(300)
    def focus(id):
        page.click('#' + id)
        page.wait_for_timeout(300)

    visit('login')
    focus('p')
    wait_text(page, 'Local')
    ok('聚焦就列出帳號', 'bob@example.com' in texts(page))
    page.keyboard.type('x')
    page.wait_for_timeout(200)
    ok('開始打字就收起', 'Local' not in texts(page))
    focus('p')
    click_shadow(page, 'Local')
    ok('填入帳號密碼;要電郵的欄位填電郵', value('u', 'p') == ['bob@example.com', 'SECRET-a'], value('u', 'p'))
    for attrs, want in (('name=username', 'bob'), ('name=username placeholder=Email', 'bob@example.com'), ('name=login', 'bob@example.com'), ('name=x placeholder=用戶名', 'bob'), ('name=username aria-label="Username or email"', 'bob@example.com')):
        visit('login')
        page.evaluate('(h) => { document.querySelector("#u").outerHTML = h; }', f'<input id="u" {attrs}>')
        focus('p')
        click_shadow(page, 'Local')
        ok(f'欄位 {attrs} 填 {want}', value('u') == [want], value('u'))
    focus('o')
    click_shadow(page, 'Local')
    ok('填入驗證碼', len(value('o')[0]) == 6 and value('o')[0].isdigit())

    visit('register')
    focus('p')
    click_shadow(page, '生成強密碼並填入')
    p1, p2 = value('p', 'p2')
    ok('註冊頁產生強密碼', len(p1) == 20 and p1 == p2)
    focus('p2')
    ok('已填過就不再跳', '生成強密碼並填入' not in texts(page))
    page.fill('#u', 'new@example.com')
    page.click('#go')
    page.wait_for_url('**/done.html*')
    wait_text(page, '要把這組帳號收進口袋嗎')
    ok('送出後詢問儲存', 'new@example.com' in texts(page) and p1 not in texts(page))
    click_shadow(page, '儲存')
    saved = store.get('logins')[-1]
    ok('儲存成功', (saved['username'], saved['password'], saved['urls']) == ('new@example.com', p1, [ctx.site + '/']), saved)

    visit('change')
    focus('p')
    click_shadow(page, '生成強密碼並填入')
    old, p1, p2 = value('old', 'p', 'p2')
    ok('修改密碼頁不動目前的密碼', old == '' and len(p1) == 20 and p1 == p2, (old, p1, p2))

    # 沒有帳號欄、網站有兩個帳號:讓使用者選,不能更新錯
    passwords = lambda: {l['username']: l['password'] for l in store.get('logins')}
    before = passwords()
    def submit(pw):
        visit('change')
        for i in ('p', 'p2'): page.fill('#' + i, pw)
        page.click('#go')
        page.wait_for_url('**/done.html*')
    submit('CHANGED-1')
    wait_text(page, '這組密碼是哪個帳號的')
    ok('列出兩個帳號', all(t in texts(page) for t in ('更新 bob@example.com', '更新 new@example.com', '另存新的')), texts(page))
    click_shadow(page, '更新 bob@example.com')
    ok('只更新選的那個', passwords() == {**before, 'bob': 'CHANGED-1'}, passwords())
    submit('CHANGED-2')
    wait_text(page, '另存新的')
    click_shadow(page, '另存新的')
    ok('另存新的,原本的不變', passwords() == {**before, 'bob': 'CHANGED-1', '': 'CHANGED-2'}, passwords())
    submit('CHANGED-2')
    page.wait_for_timeout(1500)
    ok('已存過的密碼不再問', '另存新的' not in texts(page))
