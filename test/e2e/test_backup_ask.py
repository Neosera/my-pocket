"""Chrome 開啟「下載前詢問」時:說明原因,而且不會每小時一直跳視窗"""
from helpers import Store, login, menu, ok, open_popup, type_password

ASK = True


def run(ctx, sw):
    store = Store(sw)
    store.set(logins=[login('a')])
    page = open_popup(ctx, sw)
    menu(page, '啟用自動備份'), type_password(page, 'test-1234', 'test-1234')
    page.wait_for_selector('.perr:has-text("詢問儲存位置")')
    ok('說明要關閉的 Chrome 設定', True)
    store.set(backup={'salt': 'A' * 22, 'iter': 600000, 'key': 'A' * 43, 'last': 1, 'count': 1, 'hash': 'x'})
    sw.evaluate('() => { self.tries = 0; chrome.downloads.onCreated.addListener(() => { self.tries++; }); }')
    def fire(): sw.evaluate('() => chrome.alarms.create("backup-check", { when: Date.now() })'), page.wait_for_timeout(1500)
    fire()
    ok('記錄錯誤', store.get('backup').get('stop') and store.get('backup').get('err'))
    fire()
    ok('不再自動重試', sw.evaluate('() => self.tries') == 1)
