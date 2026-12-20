/// <reference lib="webworker" />
import {alertPreview} from './alertPreview';
declare const self: ServiceWorkerGlobalScope;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  const data = event.data?.json() ?? {};
  const title = data.title ?? 'Fog Mode';
  const body = data.body ?? 'Your protected journey has an update.';
  const url = new URL('/?watch=1', self.location.origin);
  if (data.tag) url.searchParams.set('alert', data.tag);
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body: alertPreview(title,body), tag: data.tag ?? 'fog-mode', icon: '/icon-192.png', badge: '/icon-192.png',
      data: {url: url.href}
    }),
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(windows => {
      const active = windows.find(client => client.visibilityState === 'visible' && client.focused);
      active?.postMessage({type: 'journey-alert', title, body});
    })
  ]));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    if(event.notification.data?.sample===true) {
      const sampleUrl=new URL('/?demo=tour',self.location.origin);
      const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
      const openSample=windows.find(client=>client.url===sampleUrl.href);
      if(openSample) await openSample.focus();
      else await self.clients.openWindow(sampleUrl.href);
      return;
    }
    const url = new URL('/?watch=1', self.location.origin);
    if (event.notification.tag) url.searchParams.set('alert', event.notification.tag);
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.navigate(url.href);
      await existing.focus();
    } else await self.clients.openWindow(url.href);
  })());
});
