/* Optional notification relay. Only fixed cues are sent to the paired topic. */
(() => {
  'use strict';

  const origin = 'https://ntfy.sh';
  const key = 'forma.wrist.v1.';
  const interval = 20_000;
  const lockDelays = [20, 40, 60];
  const subscribers = new Set();
  let channel;
  let enabled = read('enabled') === 'yes';
  let running = false;
  let timer;
  let generation = 0;
  let activeRequest;
  let lastPulse = -Infinity;
  let lastTest = -Infinity;
  let plan = restorePlan();
  let scheduling;
  let canceling;

  function read(name) {
    try { return localStorage.getItem(key + name); }
    catch { return null; }
  }

  function write(name, value) {
    try {
      if (value === null) localStorage.removeItem(key + name);
      else localStorage.setItem(key + name, value);
    } catch { /* A private browsing session can still pair for this visit. */ }
  }

  function randomHex() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function topic() {
    if (channel) return channel;
    const stored = read('topic');
    if (/^forma-[a-f0-9]{32}$/.test(stored)) channel = stored;
    else {
      channel = 'forma-' + randomHex();
      write('topic', channel);
    }
    return channel;
  }

  function emit(type, message) {
    const event = { type, message };
    for (const listener of subscribers) listener(event);
    return event;
  }

  function subscribe(listener) {
    subscribers.add(listener);
    return () => subscribers.delete(listener);
  }

  function storePlan(value) {
    plan = value;
    write('lock', value ? JSON.stringify(value) : null);
  }

  function restorePlan() {
    try {
      const value = JSON.parse(read('lock'));
      if (value && value.topic === read('topic') && Number.isFinite(value.startedAt) &&
          Number.isFinite(value.endsAt) && Date.now() < value.endsAt &&
          Array.isArray(value.ids) && value.ids.length > 0 && value.ids.length <= 3 &&
          value.ids.every(id => /^s[a-f0-9]{32}$/.test(id))) return value;
    } catch { /* Ignore stale or incomplete local state. */ }
    write('lock', null);
    return null;
  }

  function lockStatus() {
    if (plan && Date.now() >= plan.endsAt && !scheduling && !canceling) storePlan(null);
    if (!plan) return null;
    return { startedAt: plan.startedAt, endsAt: plan.endsAt, status: plan.status };
  }

  async function request(url, options, controller = new AbortController()) {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 9_000);
    try {
      const result = await fetch(url, {
        credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors',
        cache: 'no-store', ...options, signal: controller.signal
      });
      if (result.status === 429) throw new Error('提醒服务已限流，请稍后重试。');
      if (!result.ok) throw new Error('提醒服务暂不可用（' + result.status + '）。');
      // A successful cancel may have an empty body. A publish needs an ntfy receipt.
      if (options.method === 'GET') return;
      const data = await result.json();
      if (data.topic !== topic() || !data.id) throw new Error('提醒服务未确认接收。');
      return data;
    } catch (error) {
      if (timedOut) throw new Error('连接提醒服务超时，请检查网络后重试。');
      if (error instanceof TypeError || error instanceof SyntaxError)
        throw new Error('无法连接提醒服务，请检查网络后重试。');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  function send(body, delay, id, controller) {
    const url = new URL('/' + topic() + (id ? '/' + id : ''), origin);
    url.searchParams.set('title', '热玛吉操作台 · 探头节拍');
    if (delay) url.searchParams.set('delay', delay + 's');
    return request(url, { method: 'POST', body }, controller);
  }

  async function test() {
    if (Date.now() - lastTest < interval) throw new Error('测试已发起，请等 20 秒再试。');
    lastTest = Date.now();
    try {
      await send('探头测试 · 感受到轻触了吗？', 20);
      return emit('scheduled', '已安排测试，请锁定手机，约 20 秒后留意手腕。');
    } catch (error) {
      emit('error', error.message);
      throw error;
    }
  }

  function suspend() {
    generation++;
    clearTimeout(timer);
    if (activeRequest) activeRequest.abort();
    activeRequest = undefined;
  }

  function stop() {
    running = false;
    suspend();
  }

  function queuePulse() {
    clearTimeout(timer);
    if (!running || !enabled || document.hidden || lockStatus()) return;
    const ticket = generation;
    timer = setTimeout(async () => {
      if (generation !== ticket || !running || !enabled || document.hidden) return;
      lastPulse = Date.now();
      const controller = new AbortController();
      activeRequest = controller;
      try {
        await send('治疗脉冲 · 运行中', 0, null, controller);
        if (generation === ticket) emit('sent', '运行提醒已发送。');
      } catch (error) {
        if (generation === ticket) {
          stop();
          emit('error', error.message);
        }
      } finally {
        if (activeRequest === controller) activeRequest = undefined;
        if (generation === ticket) queuePulse();
      }
    }, Math.max(0, interval - (Date.now() - lastPulse)));
  }

  function start() {
    if (running || lockStatus()) return;
    running = true;
    queuePulse();
  }

  async function manualPulse() {
    if (!enabled || document.hidden || lockStatus() || activeRequest || Date.now() - lastPulse < interval) return;
    const ticket = generation;
    const controller = new AbortController();
    activeRequest = controller;
    lastPulse = Date.now();
    try {
      await send('治疗脉冲 · 单发', 0, null, controller);
      if (generation === ticket) emit('sent', '单发提醒已发送。');
    } catch (error) {
      if (generation === ticket) emit('error', error.message);
    } finally {
      if (activeRequest === controller) activeRequest = undefined;
    }
  }

  // Each scheduled tick has a different sequence ID. ntfy explicitly supports
  // GET /topic/sequence/delete as a CORS-simple equivalent of its DELETE endpoint.
  async function removeScheduled(record) {
    const ids = record.ids.slice();
    const results = await Promise.allSettled(ids.map(id =>
      request(new URL('/' + record.topic + '/' + id + '/delete', origin), { method: 'GET' })
    ));
    const remaining = ids.filter((id, i) => results[i].status === 'rejected');
    if (remaining.length && Date.now() < record.endsAt) {
      storePlan({ ...record, ids: remaining, status: 'cancel-pending' });
      throw new Error('未能确认全部取消。请恢复网络再试，剩余提醒可能仍会送达。');
    }
    storePlan(null);
  }

  function cancelLockSession() {
    if (canceling) return canceling;
    const pending = scheduling;
    canceling = (async () => {
      if (pending) {
        try { await pending; }
        catch { /* Scheduling already attempted rollback; retry pending IDs. */ }
      }
      if (lockStatus()) await removeScheduled(plan);
    })().catch(error => {
      emit('error', error.message);
      throw error;
    }).finally(() => { canceling = undefined; });
    return canceling;
  }

  function lockSession() {
    if (scheduling) return scheduling;
    if (!enabled) return Promise.reject(new Error('请先启用探头提醒。'));
    if (canceling || lockStatus()) return Promise.reject(new Error('上次锁屏节拍仍在进行，请先结束。'));
    stop();
    const startedAt = Date.now();
    const record = {
      topic: topic(), startedAt, endsAt: startedAt + 70_000,
      ids: lockDelays.map(() => 's' + randomHex()), status: 'preparing'
    };
    storePlan(record);
    scheduling = (async () => {
      const results = await Promise.allSettled(lockDelays.map((delay, i) =>
        send('治疗脉冲 · ' + (i + 1) + '/3', delay, record.ids[i])
      ));
      const failure = results.find(result => result.status === 'rejected');
      if (failure) {
        await removeScheduled(record);
        throw failure.reason;
      }
      storePlan({ ...record, status: 'active' });
      emit('scheduled', '三次探头节拍已安排，现在可以锁定手机。');
      return lockStatus();
    })().catch(error => {
      emit('error', error.message);
      throw error;
    }).finally(() => { scheduling = undefined; });
    return scheduling;
  }

  function setEnabled(value) {
    enabled = value === true;
    write('enabled', enabled ? 'yes' : null);
    if (!enabled) {
      stop();
      if (lockStatus()) cancelLockSession().catch(() => {});
    } else if (!activeRequest) queuePulse();
    emit(enabled ? 'enabled' : 'disabled', enabled ? '探头提醒已开启。' : '探头提醒已关闭。');
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else if (!activeRequest) queuePulse();
  });
  window.addEventListener('pagehide', stop);
  window.WristLink = Object.freeze({
    topic, isEnabled: () => enabled, setEnabled, subscribe, test, start, stop, manualPulse,
    lockSession, cancelLockSession, lockStatus
  });
})();
