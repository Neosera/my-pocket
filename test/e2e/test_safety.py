"""資料不遺失、網頁拿不到不該拿的"""
import json
from helpers import Store, answer, call_as_page, click_shadow, folder, isolated, login, ok, open_popup, texts, type_password, wait_text

LOGIN = '<!doctype html><form action="/next"><input id="u" name="username"><input id="p" type="password"><button id="go">登入</button></form>'


def run(ctx, sw):
    store = Store(sw)
    ctx.route('**/*.example/**', lambda r: r.fulfill(body=LOGIN, content_type='text/html; charset=utf-8'))
    store.set(logins=[login('old')], folders=[folder('f', 'F1')])
    full, page = open_popup(ctx, sw), ctx.new_page()

    # 網頁儲存 → 已開啟的分頁跟著更新,之後的修改也不會蓋掉它
    def sign_in(user, password):
        page.fill('#u', user), page.fill('#p', password), page.click('#go')
        page.wait_for_url('**/next*')
        wait_text(page, '要')
    page.goto('https://new.example/login')
    sign_in('neo', 'generated')
    page.goto('https://new.example/again')
    wait_text(page, '收進口袋')
    ok('沒決定就再次跳轉,提示仍在', 'neo' in texts(page))
    ok('提示不含密碼', 'generated' not in call_as_page(page, '{type: "peekPending"}'))
    page.goto('https://other.example/')
    wait_text(page, '收進口袋')
    click_shadow(page, '儲存')
    ok('存到輸入時的網站,不是目前的', store.names() == ['new.example', 'old'], store.names())
    full.wait_for_selector('.item:has-text("new.example")')
    ok('分頁自動更新', True)
    full.click('.item[data-id=old]'), full.click('[data-do=move]'), full.click('.pop button:has-text("F1")')
    full.wait_for_timeout(300)
    ok('分頁修改後新密碼還在', store.names() == ['new.example', 'old'] and store.get('logins')[0]['folderId'] == 'f')
    page.goto('https://new.example/login')
    sign_in('neo', 'wrong')
    ok('密碼不同時詢問更新', '要更新這組密碼嗎' in texts(page))
    click_shadow(page, '忽略')
    page.reload(), page.wait_for_timeout(1000)
    ok('忽略後不再詢問、密碼不變', '更新' not in texts(page) and 'wrong' not in json.dumps(store.get('logins')))

    # 兩個頁面同時寫入 40 筆
    other = open_popup(ctx, sw)
    write = '(k) => { window.done = import("/store.js").then(({ update, newLogin }) => Promise.all([...Array(20).keys()].map((i) => update((d) => { d.logins.push(newLogin({ name: k + i })); })))); }'
    full.evaluate(write, 'a'), other.evaluate(write, 'b')
    full.evaluate('() => window.done.then(() => 1)'), other.evaluate('() => window.done.then(() => 1)')
    ok('同時寫入不遺失', len(store.names()) == 42, len(store.names()))
    other.close()

    # 網頁端的權限
    store.set(logins=[login('bank', 'bank.example')])
    ask = '{type: "fill", id: "bank"}'
    page.goto('https://bank.example/')
    ok('HTTPS 可填入', 'SECRET' in call_as_page(page, ask))
    page.goto('http://bank.example/')
    r = call_as_page(page, ask)
    ok('HTTP 拒絕填入', 'SECRET' not in r and 'HTTP' in r, r)
    page.goto('https://evil.example/')
    ok('別的網站拿不到', 'SECRET' not in call_as_page(page, ask))
    ok('內容腳本不能直接讀儲存區', isolated(page, 'chrome.storage.local.get("logins").then(() => "read", () => "denied")') == 'denied')
    for kind in ('backupSetup', 'cloudGet', 'cloudOff'):
        ok(f'網頁端不能呼叫 {kind}', call_as_page(page, '{type: "%s", password: "attacker-pw", force: true}' % kind) == 'none')

    # 還原與匯入
    full.bring_to_front()  # 背景分頁會被 Chrome 降速
    def choose(task, title, name, text):
        full.goto(full.url.split('?')[0] + '?full=1&do=' + task)
        with full.expect_file_chooser() as f: answer(full, title)
        f.value.set_files({'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()})
        full.wait_for_timeout(400)
    choose('restore', '從備份還原', 'x.json', '{}')
    ok('選錯檔案不會清空', store.names() == ['bank'] and full.locator('dialog').count() == 0)
    choose('csv', '從其他管理器匯入', 'x.csv', 'type,name,url,username,password,vault\nlogin,n1,https://n1.test,u,p,V\nlogin,bank,https://bank.example,user-bank,other,\nnote,memo,,,,\n')
    text = full.inner_text('dialog.ask')
    ok('匯入並列出沒匯入的', store.names() == ['bank', 'n1'] and '密碼不同' in text and '不是登入資料' in text, text)
    answer(full, '匯入了 1 筆')
    choose('restore', '從備份還原', 'b.json', json.dumps({'logins': [login('r1')]}))
    ok('還原前顯示差異', '備份:1 個項目' in full.inner_text('dialog.ask'))
    answer(full, '還原這份備份嗎')
    ok('還原成功', store.names() == ['r1'])
    for how in ('取消', 'Esc'):
        full.click('[data-do=delete]')
        answer(full, '刪除「r1」嗎', '') if how == '取消' else full.keyboard.press('Escape')
        full.wait_for_timeout(200)
        ok(f'刪除可以用{how}反悔', store.names() == ['r1'] and full.locator('dialog').count() == 0)
    full.click('[data-do=delete]'), answer(full, '刪除「r1」嗎')
    ok('確認後刪除', store.names() == [])
