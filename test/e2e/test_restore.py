"""重裝之後:不會蓋掉舊備份,並能用密碼還原"""
from helpers import Store, answer, login, menu, ok, open_popup, type_password, until

PW = '備份密碼 test-1234'


def run(ctx, sw):
    store, path = Store(sw), ctx.downloads / 'My Pocket' / 'My Pocket 備份.json'
    ten = [f's{i}' for i in range(10)]
    enable = lambda pw: (menu(page, '啟用自動備份'), type_password(page, pw, pw))
    store.set(logins=[login(i) for i in ten])
    page = open_popup(ctx, sw)
    enable(PW)
    assert until(page, path.exists) and until(page, lambda: store.get('backup'))
    keep = path.read_bytes()
    page.close()

    store.clear()
    page = open_popup(ctx, sw)
    enable('another-pass')
    answer(page, '已經有一份備份', ''), answer(page, '要取代那份備份嗎', '')
    enable('another-pass')
    with page.expect_file_chooser() as chooser: answer(page, '已經有一份備份'), answer(page, '從備份還原')
    ok('重裝後不會蓋掉舊備份,可直接去還原', path.read_bytes() == keep and len(list(path.parent.iterdir())) == 1 and store.get('backup') is None)
    chooser.value.set_files(path)
    type_password(page, 'wrong-password')
    ok('密碼錯誤會提示', until(page, lambda: '密碼不對' in page.inner_text('.perr')))
    type_password(page, PW)
    answer(page, '還原這份備份嗎')
    ok('用密碼還原成功', store.names() == ten, store.names())
    answer(page, '繼續自動備份嗎')
    ok('沿用密碼繼續備份', until(page, lambda: (store.get('backup') or {}).get('count') == 10) and path.read_bytes() != keep)

    # 小彈窗一跳出選檔視窗就會被 Chrome 關掉,所以開分頁接著做
    for title in ('從備份還原', '從其他管理器匯入'):
        small = open_popup(ctx, sw, full=False)
        with ctx.expect_page() as opened: menu(small, title)
        big = opened.value
        with big.expect_file_chooser(): answer(big, title)
        ok(f'小彈窗「{title}」會接著選檔案', 'do=' not in big.url, big.url)
