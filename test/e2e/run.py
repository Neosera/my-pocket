"""瀏覽器測試:在暫存的 Chromium 設定檔裡載入擴充功能,不碰你自己的 Chrome。
python test/e2e/run.py            全部
python test/e2e/run.py popup backup  只跑這幾個(檔名去掉 test_)"""
import concurrent.futures, functools, http.server, importlib, json, os, pathlib, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
EXT = HERE.parent.parent


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


def run_one(name):
    test = importlib.import_module('test_' + name)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=HERE / 'site'))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, sync_playwright() as p:
        profile, downloads = pathlib.Path(tmp, 'Default'), pathlib.Path(tmp, 'dl')
        profile.mkdir(), downloads.mkdir()
        # ASK:模擬使用者開啟「下載前詢問儲存位置」
        prefs = {'download': {'default_directory': str(downloads), 'prompt_for_download': getattr(test, 'ASK', False)}}
        (profile / 'Preferences').write_text(json.dumps(prefs), 'utf-8')
        ctx = p.chromium.launch_persistent_context(tmp, channel='chromium', headless=True, args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'])
        ctx.new_cdp_session(ctx.pages[0]).send('Browser.setDownloadBehavior', {'behavior': 'default'})  # 不讓 Playwright 攔截下載
        ctx.set_default_timeout(8000)
        ctx.downloads, ctx.site = downloads, f'http://localhost:{server.server_port}'
        test.run(ctx, ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker'))
        ctx.close()


def spawn(name):
    r = subprocess.run([sys.executable, __file__, '--one', name], capture_output=True, encoding='utf-8', env={**os.environ, 'PYTHONUTF8': '1'})
    print(f"{'✓' if r.returncode == 0 else '✗'} {name}\n{r.stdout}{r.stderr if r.returncode else ''}", flush=True)
    return r.returncode


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if sys.argv[1:2] == ['--one']:
        run_one(sys.argv[2])
    else:
        names = sys.argv[1:] or sorted(f.stem[5:] for f in HERE.glob('test_*.py'))
        with concurrent.futures.ThreadPoolExecutor(min(8, os.cpu_count())) as pool:
            sys.exit(any(list(pool.map(spawn, names))))
