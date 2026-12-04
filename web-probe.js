/* Foreground haptic receiver. ntfy streams new events only, without a replay cursor. */
(() => {
  'use strict';

  const relay = 'https://ntfy.sh/';
  const validTopic = /^forma-[0-9a-f]{32}$/;
  const maxAgeSeconds = 15;
  let active = null;

  function supported() {
    return typeof navigator.vibrate === 'function' && typeof window.EventSource === 'function';
  }

  function vibrate(pattern) {
    if (document.hidden || typeof navigator.vibrate !== 'function') return false;
    try { return navigator.vibrate(pattern) === true; }
    catch { return false; }
  }

  function localTest() {
    return vibrate([65, 90, 65]);
  }

  function stopListening() {
    if (!active) return;
    const session = active;
    active = null;
    session.source.close();
    try { navigator.vibrate(0); } catch { /* The browser may already be suspended. */ }
    session.report({type: 'stopped', message: '探头接收已停止。'});
  }

  function cue(body) {
    switch (body) {
      case '探头测试 · 感受到轻触了吗？': return 'test';
      case '治疗脉冲 · 运行中': return 'running';
      case '治疗脉冲 · 单发': return 'single';
      case '治疗脉冲 · 1/3':
      case '治疗脉冲 · 2/3':
      case '治疗脉冲 · 3/3': return 'scheduled';
      default: return '';
    }
  }

  function decode(data) {
    if (typeof data !== 'string' || data.length > 8192) return null;
    try { return JSON.parse(data); }
    catch { return null; }
  }

  function startListening(topic, onState) {
    stopListening();
    const report = typeof onState === 'function' ? onState : () => {};
    if (!validTopic.test(topic) || document.hidden || !supported()) {
      const message = !validTopic.test(topic) ? '请使用控制台生成的配对码。' :
        document.hidden ? '请在前台开启探头接收。' : '此浏览器不支持触感接收，可使用手表通知。';
      report({type: 'unavailable', message});
      return false;
    }

    let source;
    try { source = new EventSource(relay + topic + '/sse'); }
    catch {
      report({type: 'error', message: '无法连接提醒服务，请检查网络。'});
      return false;
    }

    const session = {source, report};
    active = session;
    const seen = new Set();
    let serverClock = null;
    let state = 'connecting';
    let lastHaptic = -Infinity;
    report({type: state, message: '正在连接探头频道…'});

    source.onopen = event => {
      if (active !== session) return;
      // ntfy sends a second, named "open" event carrying the server's clock.
      const metadata = decode(event.data);
      if (metadata?.event === 'open' && metadata.topic === topic && Number.isSafeInteger(metadata.time)) {
        serverClock = {seconds: metadata.time, local: performance.now()};
      }
      if (state !== 'listening') {
        state = 'listening';
        report({type: state, message: '正在接收，请保持此页面亮屏。'});
      }
    };

    source.onmessage = event => {
      if (active !== session || document.hidden) return;
      const data = decode(event.data);
      if (!data || data.event !== 'message' || data.topic !== topic ||
          data.title !== '热玛吉操作台 · 探头节拍' ||
          typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(data.id) ||
          !Number.isSafeInteger(data.time) || seen.has(data.id)) return;
      const kind = cue(data.message);
      if (!kind) return;
      const now = performance.now();
      const serverNow = serverClock ? serverClock.seconds + (now - serverClock.local) / 1000 : Date.now() / 1000;
      if (serverNow - data.time > maxAgeSeconds || data.time - serverNow > 3) return;
      seen.add(data.id);
      if (seen.size > 64) seen.delete(seen.values().next().value);
      if (now - lastHaptic < 300) return;
      lastHaptic = now;
      // Finite pulse envelopes avoid stray ongoing vibrations when the sender pauses.
      const pattern = kind === 'test' ? [65, 90, 65] :
        kind === 'running' ? [85, 110, 85, 110, 85] : [110];
      const accepted = vibrate(pattern);
      report({type: 'pulse', kind, accepted, message: accepted ? '已接收探头节拍。' : '已接收节拍，浏览器未允许震动。'});
    };

    source.onerror = () => {
      if (active !== session) return;
      if (source.readyState === EventSource.CLOSED) {
        stopListening();
        report({type: 'error', message: '连接已关闭，请重试。'});
      } else if (state !== 'reconnecting') {
        state = 'reconnecting';
        report({type: state, message: '连接中断，正在重连…'});
      }
    };
    return true;
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) stopListening(); });
  window.addEventListener('pagehide', stopListening);
  window.ProbeWeb = Object.freeze({
    supported, localTest, startListening, stopListening,
    isListening: () => active !== null
  });
})();
