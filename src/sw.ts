/// <reference lib="webworker" />
export {};
declare const self: ServiceWorkerGlobalScope;

self.addEventListener('install', event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push', event=>{
  const data=event.data?.json()??{};
  event.waitUntil(self.registration.showNotification(data.title??'Fog Mode',{
    body:data.body??'Your protected journey has an update.',
    icon:'/icon-192.png',badge:'/icon-192.png',tag:data.tag??'fog-mode',data:{url:'/?watch=1'}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const url=new URL('/?watch=1',self.location.origin).href;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).origin===self.location.origin);
    if(existing){await existing.navigate(url);await existing.focus();}
    else await self.clients.openWindow(url);
  })());
});
