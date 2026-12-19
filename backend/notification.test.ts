import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimAlert, eligibleForQueue, registeredSubscriptions, changeDeviceSubscription, alertTargets, reconcileAlert, normalizeDeviceId } from './notification.js';
import { visibleWatch } from './watch-store.js';

const now='2026-12-18T12:00:00.000Z';
const timestamp=Date.parse(now);
const alert={id:'alert',deliveryStatus:'pending'};
const watch={ownerId:'passenger',subscription:{endpoint:'https://example.invalid'},expiresAt:timestamp/1000+60,alerts:[alert]};
const desktop='00000000-0000-4000-8000-000000000001';
const mobile='00000000-0000-4000-8000-000000000002';
const desktopSubscription={endpoint:'https://example.invalid/desktop',keys:{p256dh:'desktop-key',auth:'desktop-auth'}};
const mobileSubscription={endpoint:'https://example.invalid/mobile',keys:{p256dh:'mobile-key',auth:'mobile-auth'}};

test('legacy endpoint migrates to a device ID and keeps another registration; disabling one preserves the other',()=>{
  const previous={...watch,subscription:desktopSubscription};
  assert.equal(registeredSubscriptions(previous)[0].deviceId,'legacy');
  const migrated=changeDeviceSubscription(previous,desktop,desktopSubscription);
  assert.equal(migrated.subscription,undefined);
  assert.deepEqual(registeredSubscriptions(migrated).map(device=>device.deviceId),[desktop]);
  const both=changeDeviceSubscription(migrated,mobile,mobileSubscription);
  assert.deepEqual(registeredSubscriptions(both).map(device=>device.deviceId),[desktop,mobile]);
  assert.equal(changeDeviceSubscription(both,mobile,mobileSubscription),both);
  assert.deepEqual(registeredSubscriptions(changeDeviceSubscription(both,desktop,null)).map(device=>device.deviceId),[mobile]);
  assert.equal(changeDeviceSubscription(both,'legacy',null),both);
  assert.throws(()=>changeDeviceSubscription(both,'legacy',mobileSubscription));
});

test('device cap limits registrations and valid IDs exclude user-controlled names',()=>{
  let current={...watch,subscription:undefined};
  for(let i=1;i<=5;i++) current=changeDeviceSubscription(current,`00000000-0000-4000-8000-00000000000${i}`,{endpoint:`https://example.invalid/${i}`});
  assert.equal(registeredSubscriptions(current).length,5);
  assert.throws(()=>changeDeviceSubscription(current,'00000000-0000-4000-8000-000000000006',{endpoint:'https://example.invalid/6'}));
  assert.equal(normalizeDeviceId(desktop),desktop);
  assert.throws(()=>normalizeDeviceId('__proto__'));
});

test('routine claim fans out once but a test targets its own device only',()=>{
  const both=changeDeviceSubscription(changeDeviceSubscription({...watch,subscription:undefined},desktop,desktopSubscription),mobile,mobileSubscription);
  const claimed=claimAlert(both,alert.id,now);
  assert.deepEqual(claimed.alerts[0].deviceDeliveries,[{deviceId:desktop,status:'sending'},{deviceId:mobile,status:'sending'}]);
  assert.equal(claimAlert(claimed,alert.id,now),null);
  const targeted={...alert,type:'test',targetDeviceId:mobile};
  const testWatch={...both,alerts:[targeted]};
  assert.deepEqual(alertTargets(testWatch,targeted).map(device=>device.deviceId),[mobile]);
  assert.deepEqual(claimAlert(testWatch,alert.id,now).alerts[0].deviceDeliveries,[{deviceId:mobile,status:'sending'}]);
});

test('partial outcome removes only the expired matching subscription and hides registrations from public status',()=>{
  const both=changeDeviceSubscription(changeDeviceSubscription({...watch,subscription:undefined},desktop,desktopSubscription),mobile,mobileSubscription);
  const claimed=claimAlert(both,alert.id,now);
  const targets=alertTargets(claimed,alert);
  const outcomes=[{deviceId:desktop,status:'sent'},{deviceId:mobile,status:'subscription_expired'}];
  const updated=reconcileAlert(claimed,alert.id,targets,outcomes);
  assert.equal(updated.alerts[0].deliveryStatus,'partial');
  assert.deepEqual(registeredSubscriptions(updated).map(device=>device.deviceId),[desktop]);
  const rotated=changeDeviceSubscription(claimed,mobile,{...mobileSubscription,keys:{...mobileSubscription.keys,auth:'new-key'}});
  assert.equal(registeredSubscriptions(reconcileAlert(rotated,alert.id,targets,outcomes)).length,2);
  const visible=visibleWatch(updated,desktop);
  assert.equal(visible.notificationsEnabled,true);
  assert.equal(visible.registeredDeviceCount,1);
  assert.equal(visible.alerts[0].deviceDeliveryStatus,'sent');
  assert.doesNotMatch(JSON.stringify(visible),/example\.invalid|desktop-key|mobile-key|00000000-0000/);
  assert.equal(visibleWatch(updated,mobile).notificationsEnabled,false);
});

test('an SNS relay can claim a pending alert once and duplicate messages cannot claim it again',()=>{
  const claimed=claimAlert(watch,alert.id,now);
  assert.equal(claimed.alerts[0].deliveryStatus,'sending');
  assert.equal(claimed.alerts[0].attemptedAt,now);
  assert.equal(claimAlert(claimed,alert.id,now),null);
  assert.equal(watch.alerts[0].deliveryStatus,'pending');
});

test('queued alerts may be published again after five minutes but attempted deliveries are never eligible',()=>{
  assert.equal(eligibleForQueue(alert,timestamp),true);
  assert.equal(eligibleForQueue({...alert,deliveryStatus:'queued',queuedAt:new Date(timestamp-60_000).toISOString()},timestamp),false);
  assert.equal(eligibleForQueue({...alert,deliveryStatus:'queued',queuedAt:new Date(timestamp-300_000).toISOString()},timestamp),true);
  for(const status of ['sending','sent','delivery_unknown','subscription_expired']) assert.equal(eligibleForQueue({...alert,deliveryStatus:status},timestamp),false);
});

test('an expired, disconnected or replaced watch does not deliver an old notification',()=>{
  assert.equal(claimAlert({...watch,expiresAt:timestamp/1000},alert.id,now),null);
  assert.equal(claimAlert({...watch,subscription:null},alert.id,now),null);
  assert.equal(claimAlert({...watch,alerts:[]},alert.id,now),null);
});

test('paused or superseded live risk alerts cannot be claimed, but a private test alert can',()=>{
  const risk={...alert,type:'connection_risk'};
  const paused={...watch,mode:'live',activeKey:'paused',alerts:[risk],result:{status:'at_risk'}};
  assert.equal(claimAlert(paused,risk.id,now),null);
  assert.equal(claimAlert({...paused,alerts:[{...risk,type:'test'}]},risk.id,now).alerts[0].deliveryStatus,'sending');
  const recovered={id:'new',type:'recovered',deliveryStatus:'queued'};
  const active={...paused,activeKey:'active',alerts:[recovered,risk],result:{status:'spare'}};
  assert.equal(claimAlert(active,risk.id,now),null);
  assert.equal(claimAlert(active,recovered.id,now).alerts[0].deliveryStatus,'sending');
});

test('the adaptive monitor reserves frequent checks for near-risk journeys with remaining provider quota',async()=>{
  const { nextWatchCheck }=await import('./watch-store.js');
  const near={status:'at_risk',incomingScheduledArrival:new Date(timestamp+30*60_000).toISOString(),providerRemaining:51};
  assert.equal(nextWatchCheck(near,timestamp),timestamp/1000+300);
  assert.equal(nextWatchCheck({...near,providerRemaining:50},timestamp),timestamp/1000+900);
  assert.equal(nextWatchCheck({...near,providerRemaining:null},timestamp),timestamp/1000+600);
  assert.equal(nextWatchCheck({...near,status:'spare'},timestamp),timestamp/1000+600);
  assert.equal(nextWatchCheck(near,timestamp,true),timestamp/1000+900);
});
