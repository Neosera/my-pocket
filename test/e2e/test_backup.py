"""自動備份:真的寫到磁碟、取代同一個檔案、排程、保護機制"""
import json
from helpers import Store, login, menu, ok, open_popup, type_password, until

PW, H = '備份密碼 test-1234', 3600000


def run(ctx, sw):
    store, folder = Store(sw), ctx.downloads / 'My Pocket'
    path = folder / 'My Pocket 備份.json'
    text = lambda: path.read_text('utf-8')
    only_one = lambda: [f.name for f in folder.glob('*')] == [path.name]
    state = lambda: store.get('backup')
    badge = lambda: sw.evaluate('() => chrome.action.getBadgeText({})')
    soon = lambda: sw.evaluate('() => chrome.alarms.get("backup-soon").then((a) => a.scheduledTime - Date.now())')
    put = lambda *ids: store.set(logins=[login(i) for i in ids])
    age = lambda hours: store.patch('backup', last=state()['last'] - hours * H)
    def fire(changes=True):  # 觸發排程。狀態是最後才寫入的,所以等狀態改變(檔案此時已換好)
        before = state()
        sw.evaluate('() => chrome.alarms.create("backup-check", { when: Date.now() })')
        return until(page, lambda: state() != before, 20000 if changes else 800)
    ten = [f's{i}' for i in range(10)]
    put(*ten)
    page = open_popup(ctx, sw)

    ok('未啟用時有紅點', page.locator('#btn-set .dot').count() == 1)
    menu(page, '啟用自動備份')
    type_password(page, 'short', 'short')
    ok('密碼太短會擋', '8 個字' in page.inner_text('.perr'))
    type_password(page, PW, PW + 'x')
    ok('兩次不同會擋', '不一樣' in page.inner_text('.perr'))
    type_password(page, PW, PW)
    page.wait_for_selector('dialog', state='detached')
    ok('只產生一個檔案', only_one())
    ok('檔案內沒有明文', 'SECRET' not in text() and 's1.test' not in text() and PW not in text())
    ok('紅點消失', page.locator('#btn-set .dot').count() == 0)

    first = text()
    put(*ten, 'new1'), page.wait_for_timeout(300)
    ok('資料變動後排定備份', soon() < 61000)
    ok('一小時內不重複存', not fire(False) and text() == first)
    ok('改排到滿一小時', soon() > 3000000)
    age(1), fire()
    ok('滿一小時就更新同一個檔案', text() != first and only_one() and state()['count'] == 11, state())
    age(2)
    ok('沒有變動就不存', not fire(False))
    sw.evaluate('() => chrome.storage.local.get("logins").then(({ logins }) => { logins[0].lastFill = 1; return chrome.storage.local.set({ logins }); })')
    ok('只是填入過不算變動', not fire(False))
    path.write_text('壞掉了', 'utf-8')
    age(24), fire()
    ok('檔案損壞,隔天自動補回', json.loads(text())['app'] == 'My Pocket' and only_one())

    put(*ten, 'new2'), age(1)
    old = text()
    with open(path, 'rb'):  # 模擬雲端同步佔用檔案(只有 Windows 會擋寫入)
        sw.evaluate('() => chrome.alarms.create("backup-check", { when: Date.now() })')
        page.wait_for_timeout(1500)
    ok('檔案被佔用,結束後自動重試', until(page, lambda: text() != old and not state().get('err') and only_one()), state())
    page.wait_for_timeout(300)
    ok('下載紀錄只留一筆', sw.evaluate('() => chrome.downloads.search({}).then((l) => l.length)') == 1)

    good = text()
    put('s1'), age(1), fire()
    ok('大量減少時不覆蓋', text() == good and state()['hold'] == {'from': 11, 'to': 1}, state())
    ok('圖示出現提醒', badge() == '!')
    page.wait_for_timeout(300)
    menu(page, '需要處理')
    page.click('[data-do=now]')
    ok('確認後才覆蓋並解除提醒', until(page, lambda: text() != good and badge() == '' and 'hold' not in state()))
    page.click('[data-do=password]')
    old = state()['salt']
    type_password(page, PW + '2', PW + '2')
    ok('變更密碼', until(page, lambda: state()['salt'] != old) and only_one())
