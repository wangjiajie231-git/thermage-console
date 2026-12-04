(() => {
  'use strict';
  const server = 'https://ntfy.sh';
  const key = 'forma.probe.receiver.v1';
  const validTopic = /^forma-[0-9a-f]{32}$/;
  const folder = new URL('./', document.currentScript?.src || document.baseURI);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  if (!saved || !validTopic.test(saved.topic)) saved = null;
  let registrationPromise;
  let busy = null;

  function remember(value) {
    saved = value;
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch { /* The current visit still works without local storage. */ }
  }

  function status() {
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const needsHome = ios && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
    const supported = /https?:/.test(location.protocol) && window.isSecureContext &&
      'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const enabled = !!(supported && Notification.permission === 'granted' && saved);
    return {supported: !!supported, needsHome, enabled, topic: enabled ? saved.topic : null};
  }

  async function connect(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(server + path, {
        ...options, credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', mode: 'cors', signal: controller.signal
      });
      if (!response.ok) throw new Error('通知服务暂不可用（' + response.status + '），请稍后再试。');
      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError' || error instanceof TypeError || error instanceof SyntaxError)
        throw new Error('连接通知服务失败，请检查网络后重试。');
      throw error;
    } finally { clearTimeout(timeout); }
  }

  function getRegistration() {
    if (!registrationPromise) {
      registrationPromise = (async () => {
        const script = new URL('sw.js', folder);
        await navigator.serviceWorker.register(script.href, {scope: folder.href});
        let timeout;
        try {
          const registration = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, reject) => {
              timeout = setTimeout(() => reject(new Error('网页通知未就绪，请重新打开操作台。')), 10_000);
            })
          ]);
          if (!registration.active || registration.active.scriptURL !== script.href)
            throw new Error('当前预览不能接收通知，请在系统浏览器打开独立网页。');
          return registration;
        } finally { clearTimeout(timeout); }
      })().catch(error => { registrationPromise = null; throw error; });
    }
    return registrationPromise;
  }

  function decodePublicKey(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{87}=?$/.test(value))
      throw new Error('通知服务未提供有效公钥，请稍后重试。');
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const decoded = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    if (decoded.length !== 65 || decoded[0] !== 4) throw new Error('通知服务公钥异常。');
    return decoded;
  }

  async function bind(subscription, topic) {
    const {endpoint, keys} = subscription.toJSON();
    if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('浏览器未能建立通知通道。');
    const receipt = await connect('/v1/webpush', {
      method: 'POST',
      // The relay reads JSON from the request body; text/plain is CORS-safelisted.
      body: JSON.stringify({endpoint, auth: keys.auth, p256dh: keys.p256dh, topics: [topic]})
    });
    if (receipt.success !== true) throw new Error('通知服务未确认订阅，请重试。');
    remember({topic, syncedAt: Date.now()});
    return status();
  }

  function enable(topic = window.WristLink.topic()) {
    if (busy) return Promise.reject(new Error('正在更新探头通知，请稍候。'));
    const state = status();
    if (state.needsHome) return Promise.reject(new Error('请用 Safari 分享到主屏幕，再从桌面图标开启通知。'));
    if (!state.supported) return Promise.reject(new Error('请用支持网页通知的手机系统浏览器打开 HTTPS 链接。'));
    if (!validTopic.test(topic)) return Promise.reject(new Error('配对码无效，请重新扫描。'));
    // Keep the permission prompt in the original click handler, before any awaits.
    const permission = Notification.permission === 'default'
      ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    busy = (async () => {
      if (await permission !== 'granted') throw new Error('请在手机系统的通知设置中允许热玛吉操作台发送通知。');
      const registration = await getRegistration();
      let subscription = await registration.pushManager.getSubscription();
      let fresh = false;
      if (!subscription) {
        const config = await connect('/v1/config');
        if (!config.enable_web_push) throw new Error('通知服务暂未开放网页推送。');
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: decodePublicKey(config.web_push_public_key)
        });
        fresh = true;
      }
      try { return await bind(subscription, topic); }
      catch (error) {
        if (fresh) await subscription.unsubscribe().catch(() => {});
        throw error;
      }
    })().finally(() => { busy = null; });
    return busy;
  }

  async function disable() {
    if (busy) throw new Error('正在更新探头通知，请稍候。');
    busy = (async () => {
      if (status().supported) {
        const registration = await navigator.serviceWorker.getRegistration(folder.href);
        const subscription = await registration?.pushManager?.getSubscription();
        if (subscription) {
          const endpoint = subscription.endpoint;
          if (!await subscription.unsubscribe()) throw new Error('关闭通知失败，请稍后重试。');
          // The browser invalidates its endpoint even when the relay is offline.
          connect('/v1/webpush', {method: 'DELETE', body: JSON.stringify({endpoint})}).catch(() => {});
        }
      }
      remember(null);
      return status();
    })().finally(() => { busy = null; });
    return busy;
  }

  async function refresh() {
    const state = status();
    if (!state.enabled || busy) return;
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription();
    if (busy || saved?.topic !== state.topic) return;
    if (!subscription) { remember(null); return; }
    if (Date.now() - (saved.syncedAt || 0) >= 86400000) {
      busy = bind(subscription, state.topic).finally(() => { busy = null; });
      await busy;
    }
  }

  window.DevicePush = Object.freeze({enable, disable, status});
  if (status().supported && !status().needsHome) {
    getRegistration().then(refresh).catch(() => {});
  }
})();
