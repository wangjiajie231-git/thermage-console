'use strict';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function handlePush(event) {
  let payload;
  try { payload = event.data?.json(); } catch {}
  if (!payload) return;
  const scope = self.registration.scope;
  const options = {icon: new URL('probe-192.png', scope).href};
  if (payload.event === 'subscription_expiring') {
    return self.registration.showNotification('探头通知', {
      ...options, body: '打开热玛吉操作台，以继续接收节拍。', tag: 'probe-renew'
    });
  }
  const cue = payload.message;
  if (payload.event !== 'message' || !cue || !/^forma-[0-9a-f]{32}$/.test(cue.topic)) return;
  const tag = 'probe-' + (cue.sequence_id || cue.id);
  if (cue.event === 'message_delete' || cue.event === 'message_clear') {
    const notifications = await self.registration.getNotifications({tag});
    for (const notification of notifications) notification.close();
    return;
  }
  if (cue.event !== 'message') return;
  let body = '模拟脉冲';
  const ordinal = /(?:^|\s)([1-3]\/3)$/.exec(cue.message || '');
  if (ordinal) body += ' · ' + ordinal[1];
  if (/测试/.test(cue.message || '')) body = '探头测试 · 感受到轻触了吗？';
  return self.registration.showNotification('热玛吉操作台 · 探头', {
    ...options, body, tag, vibrate: [150, 70, 150]
  });
}

self.addEventListener('push', event => event.waitUntil(handlePush(event)));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const existing = windows.find(client => new URL(client.url).href.startsWith(scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(scope);
  })());
});
