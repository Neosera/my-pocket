"""測試共用的小工具"""


def ok(name, cond, info=''):
    assert cond, (name, info)
    print('  OK', name)


def login(id, host=None, **fields):
    host = host or f'{id}.test'
    return {'id': id, 'name': id, 'urls': [f'https://{host}'], 'username': 'user-' + id, 'email': '', 'password': 'SECRET-' + id, 'totp': '', 'notes': '', 'created': 1, **fields}


def folder(id, name): return {'id': id, 'name': name, 'color': '#89CFF0', 'icon': 'phone'}


class Store:
    """直接讀寫擴充功能的儲存區"""
    def __init__(self, sw): self.sw = sw
    def set(self, **data): self.sw.evaluate('(d) => chrome.storage.local.set(d)', data)
    def get(self, key): return self.sw.evaluate('(k) => chrome.storage.local.get(k).then((r) => r[k] ?? null)', key)
    def patch(self, key, **data): self.set(**{key: {**self.get(key), **data}})
    def clear(self): self.sw.evaluate('() => chrome.storage.local.clear()')
    def names(self): return sorted(l['name'] for l in self.get('logins') or [])


def until(page, cond, ms=10000):
    for _ in range(ms // 100):
        if cond(): return True
        page.wait_for_timeout(100)
    return False


def open_popup(ctx, sw, full=True, size=(800, 600)):
    page = ctx.new_page()
    page.set_viewport_size({'width': size[0], 'height': size[1]})
    page.goto(sw.url.replace('background.js', 'popup.html' + ('?full=1' if full else '')))
    page.wait_for_selector('.folder')
    page.wait_for_timeout(200)
    return page


def menu(page, label):
    page.click('#btn-set')
    page.click(f'.pop button:has-text("{label}")')
    page.wait_for_timeout(200)


def answer(page, title, value='ok'):  # 等確認視窗出現再回答:ok 確定、alt 另一個選項、'' 取消
    page.click(f'dialog.ask:has-text("{title}") button[value="{value}"]')
    page.wait_for_timeout(200)


def type_password(page, *values):
    for i, v in enumerate(values): page.locator('dialog.ask input').nth(i).fill(v)
    page.click('dialog.ask .btn.primary')
    page.wait_for_timeout(200)


def isolated(page, expr):
    """在 My Pocket 內容腳本的環境裡執行"""
    cdp, ids = page.context.new_cdp_session(page), []
    cdp.on('Runtime.executionContextCreated', lambda e: ids.append(e['context']['id']) if e['context']['name'] == 'My Pocket' else None)
    cdp.send('Runtime.enable')
    page.wait_for_timeout(200)
    return cdp.send('Runtime.evaluate', {'expression': expr, 'contextId': ids[0], 'awaitPromise': True, 'returnByValue': True})['result'].get('value')


def call_as_page(page, message):  # 從網頁端呼叫背景,沒有回應時是 'none'
    return isolated(page, 'Promise.race([chrome.runtime.sendMessage(%s).then((x) => x ? JSON.stringify(x) : "none", () => "none"), new Promise((r) => setTimeout(r, 800, "none"))])' % message)


# ---------- 網頁上的 My Pocket 介面在 closed Shadow DOM 裡,只有 CDP 看得到 ----------
def shadow(page):
    """[(標籤, 文字, 節點)],只含畫面上看得到的"""
    cdp, found = page.context.new_cdp_session(page), []
    def walk(n, inside):
        for c in n.get('children', []) + n.get('shadowRoots', []):
            if c['nodeName'] == '#text' and inside and n['nodeName'] != 'STYLE': found.append((n['nodeName'], c['nodeValue'], n['nodeId']))
            walk(c, inside or 'shadowRootType' in c)
    walk(cdp.send('DOM.getDocument', {'depth': -1, 'pierce': True})['root'], False)
    def box(node):
        try: return cdp.send('DOM.getBoxModel', {'nodeId': node})['model']['content']
        except Exception: return None  # 隱藏的元素沒有位置
    return [(tag, text, b) for tag, text, node in found if (b := box(node))]


def texts(page): return ' '.join(t for _, t, _ in shadow(page))


def wait_text(page, text):
    assert until(page, lambda: text in texts(page), 6000), (text, texts(page))


def click_shadow(page, text):
    wait_text(page, text)
    q = next(b for tag, t, b in shadow(page) if tag in ('BUTTON', 'B') and t == text)
    page.mouse.click((q[0] + q[4]) / 2, (q[1] + q[5]) / 2)
    page.wait_for_timeout(300)


def answer_passkey(page, title, button):
    wait_text(page, title)
    page.wait_for_timeout(400)  # 剛出現的 0.3 秒不收點擊
    click_shadow(page, button)
