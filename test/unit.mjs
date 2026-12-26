// 純邏輯測試:node --test test/unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { b64u, fixUrl, genPassword, hostOf, loginsFor, mainId, nameId, rpIdOk, safeOn, sameSite, splitIds, totpCode } from '../lib.js';
import { linkPasskeys, mergeLogins, newLogin, parseBackup, parseLoginsCsv, trashLogin, trashPasskey, untrash } from '../store.js';
import { createPasskey, findPasskeys, signPasskey } from '../passkey.js';
import { newSecret, openSealed, readSealed, sealBackup } from '../backup.js';
import { regDomain } from '../psl.js';

const vault = (d) => ({ logins: [], passkeys: [], folders: [], trash: [], ...d });

test('驗證碼:RFC 6238 官方測試向量', async () => {
  const uri = (alg, secret) => `otpauth://totp/x?secret=${secret}&digits=8&algorithm=${alg}`;
  const sha1 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', sha256 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA';
  for (const [uriText, sec, code] of [
    [uri('SHA1', sha1), 59, '94287082'], [uri('SHA1', sha1), 1111111109, '07081804'], [uri('SHA1', sha1), 20000000000, '65353130'],
    [uri('SHA256', sha256), 59, '46119246'], [uri('SHA256', sha256), 1111111109, '68084774'],
  ]) assert.equal((await totpCode(uriText, sec * 1000)).code, code);
  assert.deepEqual(await totpCode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq', 59000), { code: '287082', period: 30, remaining: 1 });
  await assert.rejects(totpCode('不是金鑰'));
  await assert.rejects(totpCode(''));
});

test('密碼產生', () => {
  for (let i = 0; i < 200; i++) assert.match(genPassword(), /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z0-9]).{20}$/);
  assert.match(genPassword(30, false), /^[a-zA-Z0-9]{30}$/);
});

test('網址補全', () => {
  for (const [a, b] of [['example.com', 'https://example.com/'], ['https://example.com', 'https://example.com/'], [' example.com/login ', 'https://example.com/login'], ['http://old.example', 'http://old.example/'],
    ['https://a.com/x?y=1', 'https://a.com/x?y=1'], ['localhost:8080', 'http://localhost:8080/'], ['192.168.1.1', 'http://192.168.1.1/'],
    ['例子.tw', 'https://例子.tw/'], ['https://', ''], ['', ''], ['不是 網址', '不是 網址'], ['android://x@com.app', 'android://x@com.app']]) assert.equal(fixUrl(a), b, a);
});

test('電郵與用戶名', () => {
  const m = 'a@example.com', n = 'alice', w = 'work@example.com';
  for (const [a, b, username, email] of [[m, '', m, ''], ['', n, n, ''], [m, n, n, m], [n, m, n, m], [m, w, m, w], [n, 'al', n, 'al'], [m, m, m, ''], ['', '', '', '']]) assert.deepEqual(splitIds(a, b), { username, email });
  for (const [username, email, mail, name] of [[m, '', m, m], [n, '', n, n], [n, m, m, n], ['', m, m, m], [m, w, m, m], ['', '', '', '']]) assert.deepEqual([mainId({ username, email }), nameId({ username, email })], [mail, name]);
});

test('網域比對(防釣魚)', () => {
  for (const [a, b] of [['github.com', 'gist.github.com'], ['a.example.edu.tw', 'b.example.edu.tw'], ['a.example.co.uk', 'example.co.uk'], ['alice.github.io', 'alice.github.io'], ['localhost', 'localhost']]) assert.ok(sameSite(a, b), `${a} = ${b}`);
  for (const [a, b] of [['github.com', 'evilgithub.com'], ['github.com', 'github.com.evil.com'], ['a.edu.tw', 'b.edu.tw'], ['a.example.edu.tw', 'edu.tw'], ['a.co.uk', 'b.co.uk'], ['alice.github.io', 'bob.github.io'], ['127.0.0.1', '10.0.0.1'], ['', '']]) assert.ok(!sameSite(a, b), `${a} ≠ ${b}`);
  assert.equal(regDomain('foo.ck'), 'foo.ck');
  assert.equal(regDomain('www.city.kobe.jp'), 'city.kobe.jp');
  assert.equal(hostOf('https://WWW.Example.com/a'), 'example.com');
  const many = newLogin({ urls: ['https://app.example/', 'auth.example.org'] }), exact = newLogin({ urls: ['login.app.example'] });
  assert.deepEqual(loginsFor([many, exact], 'login.app.example'), [exact, many]);
  assert.deepEqual(loginsFor([many], 'auth.example.org'), [many]);
  assert.deepEqual(loginsFor([many], 'evil-example.org'), []);
});

test('HTTP 頁面不填 HTTPS 帳號', () => {
  assert.ok(safeOn({ urls: ['https://bank.example'] }, 'https://bank.example'));
  assert.ok(!safeOn({ urls: ['https://bank.example'] }, 'http://bank.example'));
  assert.ok(!safeOn({ urls: ['bank.example'] }, 'http://bank.example'));
  assert.ok(safeOn({ urls: ['http://old.example'] }, 'http://old.example'));
  assert.ok(safeOn({ urls: ['192.168.1.1'] }, 'http://192.168.1.1'));
});

test('rpId 檢查', () => {
  assert.ok(rpIdOk('example.com', 'login.example.com') && rpIdOk('localhost', 'localhost'));
  for (const [rp, host] of [['com', 'a.com'], ['github.io', 'a.github.io'], ['example.com', 'evilexample.com'], ['a.example.com', 'example.com']]) assert.ok(!rpIdOk(rp, host));
});

test('Passkey:建立與簽章符合 WebAuthn', async () => {
  const list = [], rpId = 'example.com';
  const make = (o) => createPasskey(list, { rpId, rpName: 'Ex', clientDataJSON: '{"type":"webauthn.create"}', user: { id: 'dXNlcg', name: 'alice' }, algs: [-7, -257], exclude: [], ...o });
  const r = await make();
  const ad = b64u.dec(r.authData), rpHash = createHash('sha256').update(rpId).digest();
  assert.deepEqual([...ad.slice(0, 32)], [...rpHash]);
  assert.equal(ad[32], 0x5d);
  assert.equal(ad[54], 32);
  assert.equal(b64u.enc(ad.slice(55, 87)), r.id);
  assert.equal(ad.length, 87 + 77); // COSE 公鑰固定 77 個位元組
  const ao = Buffer.from(b64u.dec(r.attestationObject));
  assert.ok(ao[0] === 0xa3 && ao.includes('none') && ao.includes(Buffer.from(ad)));

  assert.ok((await make({ exclude: [r.id] })).excluded);
  assert.ok((await make({ algs: [-257] })).unsupported);
  assert.equal(list.length, 1);
  await make();
  assert.equal(list.length, 2, '同帳號重建時保留舊的');

  assert.equal(findPasskeys(list, { rpId, allow: [r.id] }).length, 1);
  assert.equal(findPasskeys(list, { rpId: 'other.com', allow: [] }).length, 0);
  const key = createPublicKey({ key: Buffer.from(b64u.dec(r.publicKey)), format: 'der', type: 'spki' });
  for (let i = 1; i <= 20; i++) { // DER 長度會隨機變化,多試幾次
    const s = await signPasskey(list, { rpId, id: r.id, clientDataJSON: '{"type":"webauthn.get"}' });
    const auth = b64u.dec(s.authData);
    assert.deepEqual([...auth], [...rpHash, 0x1d, 0, 0, 0, 0]);
    const signed = Buffer.concat([auth, createHash('sha256').update(b64u.dec(s.clientDataJSON)).digest()]);
    assert.ok(verify('sha256', signed, { key, dsaEncoding: 'der' }, b64u.dec(s.signature)));
    assert.equal(list[0].uses, i);
    assert.equal(s.userHandle, 'dXNlcg');
  }
  await assert.rejects(signPasskey(list, { rpId: 'other.com', id: r.id, clientDataJSON: '{}' }));
});

test('Passkey 歸屬:同帳號合併,不同帳號分開', () => {
  const site = (id, username, o) => newLogin({ id, username, urls: ['https://example.com'], ...o });
  const owner = (logins, userName, loginId) => { const d = vault({ logins, passkeys: [{ id: 'p', rpId: 'example.com', userName, loginId }] }); linkPasskeys(d); return [d.logins.length, d.passkeys[0].loginId]; };
  assert.deepEqual(owner([site('a', 'me@example.com', { password: 'x' })], 'me@example.com'), [1, 'a']);
  assert.deepEqual(owner([site('a', 'me@example.com', { password: 'x' })], 'internal-id'), [1, 'a'], '網站給的是內部代號');
  assert.deepEqual(owner([site('a', 'me@example.com', { password: 'x' }), site('shell', 'internal-id')], 'internal-id', 'shell'), [1, 'a'], '空項目併進正式項目');
  assert.deepEqual(owner([site('a', 'me@example.com', { password: 'x' }), site('b', 'work@example.com')], 'work@example.com', 'b'), [2, 'b']);
  assert.deepEqual(owner([site('a', 'me@example.com', { password: 'x' }), site('b', 'internal-id', { folderId: 'f' })], 'internal-id', 'b'), [2, 'b'], '使用者整理過的不動');
  const [count, id] = owner([site('a', 'me@example.com', { password: 'x' })], 'work@example.com');
  assert.ok(count === 2 && id !== 'a');
});

test('垃圾桶:刪除後可完整還原', () => {
  const d = vault({ logins: [newLogin({ id: 'a', urls: ['a.com'] }), newLogin({ id: 'b', urls: ['b.com'] })], passkeys: [{ id: 'k', rpId: 'a.com', loginId: 'a' }, { id: 'k2', rpId: 'b.com', loginId: 'b' }] });
  const before = structuredClone(d), counts = () => [d.logins.length, d.passkeys.length, d.trash.length];
  trashLogin(d, 'a');
  assert.deepEqual(counts(), [1, 1, 1]);
  trashPasskey(d, 'k2');
  assert.deepEqual(counts(), [1, 0, 2]);
  for (const x of [...d.trash]) untrash(d, x.id);
  const sort = (list) => list.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual({ ...d, logins: sort(d.logins), passkeys: sort(d.passkeys) }, before);
});

test('還原前檢查備份內容', () => {
  for (const bad of ['x', 'null', '{}', '[]', '{"logins":{}}', '{"logins":[{"name":"沒有 id"}]}', '{"logins":[{"id":"a"}]}', '{"logins":[{"id":"\\"><b>"}]}', '{"logins":[],"passkeys":[{"id":"a"}]}', '{"logins":[],"trash":[{"id":"a","passkeys":[],"login":{"id":"<b>","urls":[]}}]}']) assert.throws(() => parseBackup(bad), undefined, bad);
  const d = parseBackup('{"logins":[{"id":"a","urls":["https://a.com"]}],"folders":[{"id":"f","name":"n","color":"\\"><b>","icon":"<"}]}');
  assert.deepEqual([d.logins[0].name, d.logins[0].urls, d.logins[0].password], ['未命名', ['https://a.com'], ''], '補齊缺少的欄位');
  assert.deepEqual([d.folders[0].color, d.folders[0].icon], ['#89CFF0', 'folder']);
});

test('CSV 匯入:各家欄位', () => {
  const one = (head, row) => { const { items, skipped } = parseLoginsCsv(`${head}\n${row}\n`); assert.deepEqual([items.length, skipped], [1, 0]); return items[0]; };
  const same = (item, want) => assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, item[k]])), want);
  same(one('name,url,username,password,note', 'GH,https://github.com/login,alice," p""w, ","a\nb"'), { name: 'GH', urls: ['https://github.com/login'], username: 'alice', password: ' p"w, ', notes: 'a\nb' });
  same(one('type,name,url,autofillUrls,email,username,password,note,totp,createTime,modifyTime,vault', 'login,A,https://a.com,https://b.com,a@example.com,alice,pw,,GEZA,1700000000,1700000100,Work'),
    { urls: ['https://a.com', 'https://b.com'], username: 'alice', email: 'a@example.com', totp: 'GEZA', created: 17e11, modified: 17e11 + 1e5, folder: 'Work' });
  same(one('type,name,url,email,username,password', 'login,A,https://a.com,a@example.com,,pw'), { username: 'a@example.com', email: '' });
  same(one('folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp', 'Work,,login,A,hi,,0,https://a.com,alice,pw,GEZA'), { urls: ['https://a.com'], username: 'alice', password: 'pw', totp: 'GEZA', notes: 'hi', folder: 'Work' });
  same(one('Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes', 'A,https://a.com,alice,pw,otpauth://totp/x?secret=GEZA,false,false,,hi'), { name: 'A', totp: 'otpauth://totp/x?secret=GEZA', notes: 'hi' });
  same(one('url,username,password,totp,extra,name,grouping,fav', 'https://a.com,alice,pw,,hi,A,Work,0'), { name: 'A', notes: 'hi', folder: 'Work' });
  assert.equal(parseLoginsCsv('type,name,username\nlogin,a,u\nnote,n,\nlogin,空的,\n').skipped, 2);
});

test('CSV 匯入:不重複、不覆蓋、建立資料夾', () => {
  const d = vault({ logins: [newLogin({ urls: ['https://a.com'], username: 'Alice', password: 'old' })], folders: [{ id: 'f', name: 'Work' }] });
  const { items } = parseLoginsCsv('url,username,password,vault\nhttps://a.com,alice,old,\nhttps://a.com,alice,new,\nhttps://b.com,u,p,Work\nhttps://c.com,u,p,New\n');
  assert.deepEqual(mergeLogins(d, items), { added: 2, conflicts: 1 });
  assert.equal(d.logins[0].password, 'old');
  assert.deepEqual(d.logins.slice(1).map((l) => d.folders.find((f) => f.id === l.folderId).name), ['Work', 'New']);
  assert.ok(!('folder' in d.logins[1]));
});

test('加密備份:還原、錯誤密碼、一個字元損壞都能辨識', async () => {
  const data = vault({ logins: [{ id: 'a', name: '測試', password: 'SECRET-中文' }] });
  const secret = await newSecret('正確的密碼 1234'), text = await sealBackup(data, secret), box = readSealed(text);
  assert.ok(!text.includes('SECRET') && !text.includes('測試') && !text.includes(secret.key));
  assert.deepEqual(JSON.parse(await openSealed(box, '正確的密碼 1234')), data);
  await assert.rejects(openSealed(box, '錯的密碼 1234'), /密碼不對/);
  const flip = box.data[50] === 'A' ? 'B' : 'A';
  await assert.rejects(openSealed({ ...box, data: box.data.slice(0, 50) + flip + box.data.slice(51) }, '正確的密碼 1234'), /損壞/);
  await assert.rejects(openSealed({ ...box, iter: 1 }, 'x'), /不支援/);
  assert.notEqual(JSON.parse(await sealBackup(data, secret)).iv, box.iv);
  assert.equal(readSealed('{"logins":[]}'), null);
});
