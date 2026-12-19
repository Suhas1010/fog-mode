import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimAlert, eligibleForQueue } from './notification.js';

const now='2026-12-18T12:00:00.000Z';
const timestamp=Date.parse(now);
const alert={id:'alert',deliveryStatus:'pending'};
const watch={ownerId:'passenger',subscription:{endpoint:'https://example.invalid'},expiresAt:timestamp/1000+60,alerts:[alert]};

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
