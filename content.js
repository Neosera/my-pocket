// 內容腳本:passkey 視窗、自動填充、註冊強密碼、驗證碼、儲存提示
(() => {
  const isTop = window.top === window;
  const send = async (m) => {
    const x = await chrome.runtime.sendMessage(m);
    if (!x?.ok) throw new Error(x?.error || '沒有回應');
    return x.r;
  };
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); n.className = cls; n.append(...kids); return n; };

  // ================= 介面(closed Shadow DOM,網頁腳本碰不到) =================
  const CSS = `
    *{box-sizing:border-box;font-family:system-ui,'Noto Sans TC','Microsoft JhengHei',sans-serif}
    #btn,#menu,#bar{position:fixed;display:none;color:#383234;background:#FFFDFB;border:1px solid #EFEAE6}
    #btn{width:24px;height:24px;border-radius:12px;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px #38323422;transition:transform .12s}
    #btn:hover{transform:scale(1.12);border-color:#F2A7BE}#btn svg{width:16px;height:16px}
    #menu,#bar{border-radius:16px;box-shadow:0 12px 32px #38323426;font-size:13.5px;line-height:1.5}
    #menu{min-width:260px;max-width:360px;padding:6px}
    #bar{top:14px;right:14px;min-width:260px;max-width:380px;max-height:calc(100vh - 28px);overflow:auto;padding:12px 14px}
    .item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;cursor:pointer}
    .item:hover{background:#F6F2EF}.item.off{color:#8C8285;cursor:default;background:none}
    .av{width:32px;height:32px;border-radius:10px;background:#FDEEF3;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none;text-transform:uppercase}
    .tx{min-width:0;word-break:break-word}.tx b,.tx small{display:block}.tx small{color:#8C8285;font-size:11.5px}
    .head{display:flex;align-items:center;gap:8px;font-size:14px}.head svg{flex:none}
    .line{margin-top:6px;padding:6px 10px;background:#F6F2EF;border-radius:10px;font-size:12px;word-break:break-all}
    .acts{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:12px}
    button{cursor:pointer;outline:none;color:#383234}button:focus-visible{box-shadow:0 0 0 2px #89CFF0}
    .acts button{max-width:100%;word-break:break-word;border:0;border-radius:10px;padding:7px 16px;font-size:13px;font-weight:700;background:#F6F2EF}
    .acts .ok{background:#F2A7BE}.acts .ok:hover{background:#ec94b0}
    dialog{width:340px;max-width:calc(100vw - 32px);padding:18px;border:1px solid #EFEAE6;border-radius:20px;background:#FFFDFB;color:#383234;box-shadow:0 16px 48px #38323440;font-size:13.5px;line-height:1.5}
    dialog::backdrop{background:#38323455}dialog .head{font-size:16px}
    .site{margin:4px 0 12px;color:#8C8285;font-size:12.5px;word-break:break-all}
    .key{display:flex;align-items:center;gap:10px;width:100%;margin-top:6px;padding:10px;border:1px solid #F8D5E0;border-radius:12px;background:#FDEEF3;font-size:13.5px;text-align:left}
    .key .av{background:#fff}button.key:hover{background:#fbdfe8}
    .warn{margin-top:10px;padding:8px 10px;border-radius:10px;background:#FDF4DC;color:#7a5b12;font-size:12.5px}`;
  const LOGO = '<svg width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="8" r="5.6" fill="#F2A7BE"/><circle cx="7.8" cy="15" r="5.6" fill="#89CFF0" fill-opacity=".92"/><circle cx="16.2" cy="15" r="5.6" fill="#7ED4AD" fill-opacity=".88"/></svg>';
  const head = (title) => { const n = el('div', 'head'); n.innerHTML = LOGO; n.append(el('b', '', title)); return n; };
  const label = (title, sub) => { const n = el('div', 'tx', el('b', '', title)); if (sub) n.append(el('small', '', sub)); return n; };
  const avatar = (text) => el('div', 'av', [...text][0] || '?');

  let host, root, btn, menu, bar;
  function ensureUi() {
    if (host?.isConnected) return;
    host = el('div', '');
    host.style.cssText = 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;';
    host.addEventListener('mousedown', (e) => e.preventDefault()); // 不搶走輸入框焦點
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${CSS}</style><div id="btn">${LOGO}</div><div id="menu"></div><div id="bar"></div>`;
    [btn, menu, bar] = ['btn', 'menu', 'bar'].map((id) => root.getElementById(id));
    btn.addEventListener('click', () => openMenu());
    document.documentElement.append(host);
  }

  // 右上角的提示。buttons:[文字, class, 按下後做什麼]
  let barTimer;
  function showBar(title, lines = [], buttons = [], ms = 3500) {
    ensureUi();
    const row = el('div', 'acts', ...buttons.map(([text, cls, fn]) => {
      const b = el('button', cls, text);
      b.addEventListener('click', () => { bar.style.display = 'none'; fn(); });
      return b;
    }));
    bar.replaceChildren(head(title), ...lines.map((t) => el('div', 'line', t)), ...(buttons.length ? [row] : []));
    bar.style.display = 'block';
    clearTimeout(barTimer);
    barTimer = setTimeout(() => { bar.style.display = 'none'; }, ms);
  }

  // Passkey 視窗,回傳選到的 value;選「改用其他方式」或按 Esc 則是 null。
  // 用 showModal 顯示在最上層,網頁的元素蓋不住;只認真人點擊,網頁腳本不能代按
  let closeDialog;
  function pkDialog({ title, site, items, ok, warn }) {
    closeDialog?.(); // 同時只會有一個視窗;舊的請求視同改用其他方式
    ensureUi();
    return new Promise((res) => {
      const shownAt = Date.now(), many = items.length > 1;
      const done = (v) => { closeDialog = null; dlg.remove(); res(v); };
      closeDialog = () => done(null);
      const pick = (n, v) => { n.addEventListener('click', (e) => { if (e.isTrusted && Date.now() - shownAt > 300) done(v); }); return n; }; // 剛跳出的瞬間不收點擊,避免連點時誤按
      const rows = items.map((it) => {
        const row = el(many ? 'button' : 'div', 'key', avatar(it.label), label(it.label, it.sub));
        return many ? pick(row, it.value) : row;
      });
      const acts = el('div', 'acts', pick(el('button', '', '改用其他方式'), null));
      if (!many) { const b = pick(el('button', 'ok', ok), items[0].value); b.autofocus = true; acts.append(b); }
      const dlg = el('dialog', '', head(title), el('div', 'site', site), ...rows, ...(warn ? [el('div', 'warn', warn)] : []), acts);
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
      for (const t of ['keydown', 'keyup', 'keypress']) dlg.addEventListener(t, (e) => e.stopPropagation());
      root.append(dlg);
      dlg.showModal();
    });
  }

  // ================= Passkey(請求來自 passkey-inject.js) =================
  // 沒有接手時說明原因,不要默默交給瀏覽器
  const pkNote = (why) => {
    console.info('[My Pocket] passkey 改用瀏覽器內建:', why);
    showBar('這次沒有使用 My Pocket 的 passkey', [why], [], 12000);
  };
  const decline = (why) => { if (why) pkNote(why); return { fallback: true }; };
  if (isTop) chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'pkNote') pkNote(`登入框在內嵌頁面(${m.host})裡,My Pocket 目前不支援`); });

  async function handlePasskey(kind, opts) {
    if (!isTop) { send({ type: 'pkNote' }).catch(() => {}); return decline(); }
    const here = location.hostname, rpId = opts.rpId || here;
    if (location.protocol !== 'https:' && here !== 'localhost') return decline();
    // 可能是網站跨網域共用 passkey;交給瀏覽器自己驗證是否允許
    if (here !== rpId && !here.endsWith('.' + rpId)) return decline(`網站要求的是「${rpId}」的 passkey,和目前網域不同`);

    if (kind === 'create') {
      const go = await pkDialog({
        title: '把 passkey 收進口袋嗎?', site: rpId, items: [{ label: opts.user.name || opts.user.displayName || rpId, value: true }], ok: '儲存',
        warn: opts.attachment === 'cross-platform' && '網站這次要的是「其他設備」。想用手機掃碼,請選「改用其他方式」。',
      });
      if (!go) return decline();
      const r = await send({ ...opts, type: 'pkCreate', rpId });
      if (r.unsupported) return decline('網站不接受 My Pocket 使用的演算法(ES256)');
      if (r.excluded) pkNote('這個帳號在 My Pocket 已經有 passkey,網站不允許重複建立');
      return r;
    }
    const { list, total } = await send({ type: 'pkFind', rpId, allow: opts.allow });
    if (!list.length) {
      return decline(total
        ? `My Pocket 有 ${total} 把「${rpId}」的 passkey,但都不在網站這次接受的 ${opts.allow.length} 把之中。可能是網站沒有登記成功、已被刪除,或屬於另一個帳號`
        : `My Pocket 裡沒有「${rpId}」的 passkey`);
    }
    const id = await pkDialog({
      title: list.length > 1 ? '要用哪把 passkey 登入?' : '用 passkey 登入嗎?', site: rpId, ok: '登入',
      items: list.map((p) => ({ label: p.userName || rpId, sub: new Date(p.created).toLocaleDateString('zh-TW') + ' 建立', value: p.id })),
    });
    return id ? send({ type: 'pkSign', rpId, id, challenge: opts.challenge }) : decline();
  }

  window.addEventListener('message', async ({ source, data }) => {
    if (source !== window || data?.__pocket !== 'request') return;
    const r = await handlePasskey(data.kind, data.opts).catch((e) => decline(
      /context invalidated|sendMessage/i.test(e.message) ? '擴充功能剛更新過,請重新整理這個網頁再試一次' : '發生錯誤:' + e.message));
    window.postMessage({ ...r, __pocket: 'response', rid: data.rid }, '*');
  });

  // ================= 欄位判斷 =================
  const isVisible = (i) => {
    const r = i.getBoundingClientRect(), s = getComputedStyle(i);
    return r.width > 8 && r.height > 8 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const hint = (i) => [i.name, i.id, i.placeholder, i.getAttribute('aria-label')].join(' ');
  const isOtp = (i) => ['text', 'tel', 'number'].includes(i.type) &&
    (i.autocomplete === 'one-time-code' || /otp|totp|2fa|mfa|verif|one.?time|驗證碼|验证码|security.?code/i.test(hint(i)));
  const isUser = (i) => ['text', 'email', 'tel'].includes(i.type) && !isOtp(i) &&
    (i.type === 'email' || /username|email/.test(i.autocomplete) || /user|login|account|mail|phone|帳號|账号|用戶|用户|使用者|電郵|邮箱|郵箱|信箱|手機/i.test(hint(i)));
  const inputs = (scope, ok) => [...scope.querySelectorAll('input')].filter((i) => ok(i) && !i.disabled && isVisible(i));
  const passwords = (scope) => inputs(scope, (i) => i.type === 'password');
  const isRegister = (scope) => { const p = passwords(scope); return p.length >= 2 || p.some((i) => i.autocomplete === 'new-password'); };
  // 「修改密碼」頁的目前密碼欄不能填入新產生的密碼
  const newPasswords = (scope) => passwords(scope).filter((p, i, all) => !(p.autocomplete === 'current-password' || (all.length >= 3 && i === 0) ||
    (p.autocomplete !== 'new-password' && /current|existing|(^|[^a-z])old|目前|現在|舊|旧|原密|原始|当前/i.test(hint(p)))));

  function modeOf(i) {
    if (!(i instanceof HTMLInputElement) || i.disabled || i.readOnly || !isVisible(i)) return null;
    if (isOtp(i)) return 'otp';
    const scope = i.form || document;
    if (i.type === 'password') return isRegister(scope) && newPasswords(scope).includes(i) ? 'register' : 'login';
    return isUser(i) ? (isRegister(scope) ? 'register' : 'login') : null;
  }
  // 密碼欄前面最近的帳號欄
  function userField(scope, pw) {
    const users = inputs(scope, isUser);
    return users.findLast((u) => pw && u.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING) || users[0];
  }

  // ================= 填入 =================
  let quietUntil = 0; // 自己填值時會聚焦輸入框,不要再自動彈出選單
  const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; // 繞過 React 等框架改寫過的 value
  function setVal(i, v) {
    quietUntil = Date.now() + 250;
    i.focus();
    setNative.call(i, v);
    for (const t of ['input', 'change']) i.dispatchEvent(new Event(t, { bubbles: true }));
  }
  // 欄位是不是只要用戶名;沒寫清楚就當作要電郵
  function wantsName(i) {
    const text = [hint(i), ...[...(i.labels || [])].map((n) => n.textContent)].join(' ');
    return i.type !== 'email' && !/mail|電郵|邮箱|郵箱|郵件|邮件|信箱/i.test(text + i.autocomplete) && /user.?(name|id)|nick.?name|用戶名|用户名|使用者/i.test(text);
  }
  function fillLogin(scope, { mail, name, password }) {
    const [pw] = passwords(scope), user = userField(scope, pw);
    if (user) {
      const v = wantsName(user) ? name : mail;
      if (v) setVal(user, v);
    }
    if (pw && password) setVal(pw, password);
  }

  // ================= 輸入框旁的按鈕與選單 =================
  let cur = null; // 目前的輸入框 { input, mode }
  let autoShown = null; // 選單是自動彈出的那個輸入框
  const hideMenu = () => { if (menu) menu.style.display = 'none'; };
  const hideAll = () => { if (btn) btn.style.display = 'none'; hideMenu(); };
  function placeBtn() {
    const r = cur.input.getBoundingClientRect();
    Object.assign(btn.style, { left: Math.max(0, r.right - 28) + 'px', top: r.top + (r.height - 24) / 2 + 'px', display: 'flex' });
  }
  function menuItem(title, sub, run, icon) {
    const n = el('div', run ? 'item' : 'item off', icon ? el('div', 'av', icon) : avatar(run ? title : '!'), label(title, sub));
    if (run) n.addEventListener('click', () => { hideMenu(); run().catch((e) => showBar('My Pocket:' + e.message)); });
    return n;
  }
  async function menuItems(input, mode, auto) {
    const scope = input.form || document;
    if (mode === 'register') {
      // 自動彈出時,新密碼欄都還空著才問
      if (auto && !(input.type === 'password' && newPasswords(scope).every((p) => !p.value))) return [];
      return [menuItem('生成強密碼並填入', '會填入新密碼欄,送出後詢問是否儲存', async () => {
        const pw = await send({ type: 'gen' });
        for (const p of newPasswords(scope)) setVal(p, pw);
        showBar('已填入強密碼,送出表單後會詢問是否儲存');
      }, '⚡')];
    }
    let { list, blocked } = await send({ type: 'listForHost' });
    const otp = mode === 'otp';
    if (otp) list = list.filter((l) => l.hasTotp);
    if (list.length || auto) {
      return list.map((l) => menuItem(l.name, l.user, async () => {
        if (otp) setVal(input, await send({ type: 'totp', id: l.id }));
        else fillLogin(scope, await send({ type: 'fill', id: l.id }));
      }));
    }
    return [blocked ? menuItem('這個頁面沒有加密(HTTP)', '為了安全,不填入 HTTPS 網站的帳號')
      : menuItem(otp ? '沒有此網站的驗證碼' : '沒有此網站的帳號', '點瀏覽器右上角的 My Pocket 圖示新增')];
  }
  async function openMenu(auto = false) {
    if (!cur) return;
    const { input, mode } = cur;
    const items = await menuItems(input, mode, auto).catch((e) => (auto ? [] : [menuItem('讀取失敗', e.message)]));
    if (!items.length || cur?.input !== input || (auto && document.activeElement !== input)) return; // 沒有可填的就不打擾
    if (auto) autoShown = input;
    menu.replaceChildren(...items);
    const r = input.getBoundingClientRect();
    Object.assign(menu.style, { left: Math.max(4, Math.min(r.left, innerWidth - 330)) + 'px', top: r.bottom + 4 + 'px', display: 'block' });
  }

  document.addEventListener('focusin', (e) => {
    const mode = modeOf(e.target);
    if (!mode) return;
    ensureUi();
    cur = { input: e.target, mode };
    hideMenu();
    placeBtn();
    if (Date.now() > quietUntil) openMenu(true);
  }, true);
  document.addEventListener('mousedown', (e) => {
    if (!host || e.composedPath().includes(host)) return;
    if (e.target === cur?.input) hideMenu(); // 點的還是同一個輸入框:只收起選單
    else hideAll();
  }, true);
  // 已聚焦的輸入框再點一次就重新彈出;開始打字就收起
  document.addEventListener('click', (e) => { if (cur && e.target === cur.input && menu.style.display !== 'block' && Date.now() > quietUntil) openMenu(true); }, true);
  document.addEventListener('input', (e) => { if (e.isTrusted && e.target === autoShown) hideMenu(); }, true);
  window.addEventListener('scroll', () => { if (btn?.style.display === 'flex') { placeBtn(); hideMenu(); } }, true);
  window.addEventListener('resize', hideAll);

  // ================= 登入後詢問儲存 =================
  async function checkPending() {
    if (!isTop) return;
    const p = await send({ type: 'peekPending' }).catch(() => null); // 擴充功能剛更新過就沒有回應,不打擾
    if (!p || p.mode === 'none') return;
    const drop = ['忽略', '', () => send({ type: 'dropPending', id: p.id }).catch(() => {})];
    const save = (to, done = '已收進口袋 ✨') => send({ type: 'savePending', id: p.id, to }).then(() => showBar(done), (e) => showBar('沒有存成功:' + e.message));
    if (p.mode === 'ask') {
      return showBar('這組密碼是哪個帳號的?', ['沒有抓到帳號,請選一個', `網站:${p.site}`], [
        ...p.choices.map((c) => [`更新 ${c.label}`, 'ok', () => save(c.id)]),
        ['另存新的', '', () => save(undefined, '已另存,請到 My Pocket 補上帳號')], drop,
      ], 30000);
    }
    const upd = p.mode === 'update';
    showBar(upd ? '要更新這組密碼嗎?' : '要把這組帳號收進口袋嗎?', [p.username && `帳號:${p.username}`, `網站:${p.site}`].filter(Boolean), [
      drop, [upd ? '更新' : '儲存', 'ok', () => save()],
    ], 20000);
  }
  function capture(scope) {
    const pws = passwords(scope).filter((p) => p.value);
    const user = pws.length ? userField(scope, pws[0]) : inputs(scope, isUser).find((i) => i.value); // 帳號、密碼分兩步輸入的網站,這一步只有帳號
    const username = user?.value || '', password = pws.at(-1)?.value || '';
    if (!username && !password) return;
    send({ type: 'pending', username, password }).then(() => password && setTimeout(checkPending, 2000), () => {});
  }
  document.addEventListener('submit', (e) => capture(e.target), true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideMenu();
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) capture(e.target.form || document);
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button,input[type=submit],input[type=button],[role=button]');
    if (!b) return;
    const text = b.innerText || b.value || b.getAttribute('aria-label') || '';
    if (b.type === 'submit' || /登入|登录|log.?in|sign.?in|注册|註冊|sign.?up|register|create|continue|next|下一步|繼續|继续|提交/i.test(text)) capture(b.form || document);
  }, true);
  // 登入後通常會跳到下一頁,在那裡詢問
  const start = () => setTimeout(checkPending, 600);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
