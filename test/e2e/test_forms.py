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
    ok('聚焦就列出帳號', 'bob' in texts(page))
    page.keyboard.type('x')
    page.wait_for_timeout(200)
    ok('開始打字就收起', 'Local' not in texts(page))
    focus('p')
    click_shadow(page, 'Local')
    ok('填入帳號密碼;要電郵的欄位填電郵', value('u', 'p') == ['bob@example.com', 'SECRET-a'], value('u', 'p'))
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
    ok('儲存成功', (saved['username'], saved['password'], saved['urls']) == ('new@example.com', p1, [ctx.site]), saved)

    visit('change')
    focus('p')
    click_shadow(page, '生成強密碼並填入')
    old, p1, p2 = value('old', 'p', 'p2')
    ok('修改密碼頁不動目前的密碼', old == '' and len(p1) == 20 and p1 == p2, (old, p1, p2))
