// 在網頁環境(MAIN world)接管 navigator.credentials 的 passkey 呼叫,交給 content.js 處理
(() => {
  const PKC = window.PublicKeyCredential, creds = navigator.credentials;
  if (!creds || !PKC) return;
  const native = { create: creds.create.bind(creds), get: creds.get.bind(creds) };

  // 告訴網站「本機有可用的驗證器」,否則沒設定 Windows Hello 的電腦上,網站不會讓使用者在本機建立。
  // iframe 內不接手,維持瀏覽器原本的回答
  if (window.top === window && window.isSecureContext) {
    PKC.isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
    const caps = PKC.getClientCapabilities?.bind(PKC);
    if (caps) PKC.getClientCapabilities = async () => ({ ...(await caps()), userVerifyingPlatformAuthenticator: true, passkeyPlatformAuthenticator: true });
  }

  const enc = (b) => {
    const u = ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
    return btoa(Array.from(u, (x) => String.fromCharCode(x)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const dec = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer;

  let seq = 0;
  const waiting = new Map();
  window.addEventListener('message', ({ source, data }) => {
    if (source !== window || data?.__pocket !== 'response') return;
    waiting.get(data.rid)?.(data);
    waiting.delete(data.rid);
  });
  const ask = (kind, opts) => new Promise((res) => {
    waiting.set(++seq, res);
    window.postMessage({ __pocket: 'request', rid: seq, kind, opts }, '*');
  });

  // 組成和瀏覽器一樣的 PublicKeyCredential。json 是 toJSON() 裡的 response,methods 是 response 上的方法
  function credential(id, proto, json, buffers, methods = {}) {
    const response = { ...methods };
    for (const k of buffers) response[k] = json[k] ? dec(json[k]) : null;
    const base = { id, type: 'public-key', authenticatorAttachment: 'platform' };
    return Object.setPrototypeOf({
      ...base,
      rawId: dec(id),
      response: Object.setPrototypeOf(response, proto),
      getClientExtensionResults: () => ({}),
      toJSON: () => ({ ...base, rawId: id, response: json, clientExtensionResults: {} }),
    }, PKC.prototype);
  }

  const request = {
    create: (pk) => ({
      rpId: pk.rp?.id, rpName: pk.rp?.name, challenge: enc(pk.challenge),
      user: { id: enc(pk.user.id), name: pk.user.name, displayName: pk.user.displayName },
      algs: (pk.pubKeyCredParams || []).map((p) => p.alg),
      exclude: (pk.excludeCredentials || []).map((c) => enc(c.id)),
      attachment: pk.authenticatorSelection?.authenticatorAttachment,
    }),
    get: (pk) => ({ rpId: pk.rpId, challenge: enc(pk.challenge), allow: (pk.allowCredentials || []).map((c) => enc(c.id)) }),
  };
  const result = {
    create: (r) => credential(r.id, AuthenticatorAttestationResponse.prototype, {
      clientDataJSON: r.clientDataJSON, attestationObject: r.attestationObject, authenticatorData: r.authData,
      publicKey: r.publicKey, publicKeyAlgorithm: -7, transports: ['internal'],
    }, ['clientDataJSON', 'attestationObject'], {
      getTransports: () => ['internal'], getAuthenticatorData: () => dec(r.authData), getPublicKey: () => dec(r.publicKey), getPublicKeyAlgorithm: () => -7,
    }),
    get: (r) => credential(r.id, AuthenticatorAssertionResponse.prototype, {
      clientDataJSON: r.clientDataJSON, authenticatorData: r.authData, signature: r.signature, userHandle: r.userHandle,
    }, ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle']),
  };

  for (const kind of ['create', 'get']) {
    creds[kind] = async (options) => {
      // conditional(自動建議、背景升級)交給瀏覽器
      if (!options?.publicKey || options.mediation === 'conditional') return native[kind](options);
      let opts;
      try { opts = request[kind](options.publicKey); } catch { return native[kind](options); } // 參數不合規,讓瀏覽器回報錯誤
      const r = await ask(kind, opts);
      if (r.fallback) return native[kind](options);
      if (r.excluded) throw new DOMException('此帳號已有 passkey', 'InvalidStateError');
      return result[kind](r);
    };
  }
})();
