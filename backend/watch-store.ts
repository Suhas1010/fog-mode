import { randomUUID } from 'node:crypto';
import * as webpush from 'web-push';
import { GetCommand, PutCommand, DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { db, railRadar, vapid } from './config.js';
import { evaluate, InputError } from './engine.js';
import { findLiveRescue } from './rescue.js';
import { detectWatchTransition, watchTiming } from './guardian.js';

const table=()=>process.env.WATCH_TABLE_NAME;
export async function getWatch(ownerId) {
  return (await db.send(new GetCommand({TableName:table(),Key:{ownerId},ConsistentRead:true}))).Item ?? null;
}

export function visibleWatch(watch) {
  if (!watch) return null;
  const {ownerId,subscription,revision,...publicWatch}=watch;
  return {...publicWatch, notificationsEnabled:Boolean(subscription)};
}

async function saveWatch(watch, previousRevision) {
  const condition=previousRevision === undefined ? 'attribute_not_exists(ownerId)' : 'revision = :previous';
  await db.send(new PutCommand({TableName:table(),Item:watch,ConditionExpression:condition,
    ...(previousRevision===undefined?{}:{ExpressionAttributeValues:{':previous':previousRevision}})}));
}

export async function createLiveWatch(ownerId, request) {
  const previous=await getWatch(ownerId);
  const result=await findLiveRescue(await railRadar(),request);
  const timing=watchTiming(result);
  const watch={ownerId,mode:'live',request:result.request,result,activeKey:'active',...timing,revision:randomUUID(),createdAt:new Date().toISOString(),riskEpisode:null,recoveryStreak:0,subscription:previous?.subscription,alerts:[]};
  const transition=detectWatchTransition(watch,result);
  watch.riskEpisode=transition.riskEpisode;
  watch.recoveryStreak=transition.recoveryStreak;
  if (transition.alert) watch.alerts=[transition.alert];
  await saveWatch(watch,previous?.revision);
  if(transition.alert&&watch.subscription) await deliverPending(ownerId,transition.alert.id);
  return getWatch(ownerId);
}

async function demoResult(request) {
  const fixture=(await db.send(new GetCommand({TableName:process.env.TABLE_NAME,Key:{id:'WINTER_DEMO'}}))).Item;
  if (!fixture) throw new Error('Replay timetable is unavailable.');
  return evaluate(fixture,request);
}

export async function createDemoWatch(ownerId, request) {
  const previous=await getWatch(ownerId);
  const input={incomingId:request.incomingId,onwardId:request.onwardId,transferMinutes:request.transferMinutes,scenario:'on_time'};
  const result=await demoResult(input);
  const watch={ownerId,mode:'demo',request:input,result,activeKey:'paused',nextCheckAt:0,expiresAt:Math.ceil(Date.now()/1000)+86400,revision:randomUUID(),createdAt:new Date().toISOString(),riskEpisode:null,recoveryStreak:0,subscription:previous?.subscription,alerts:[]};
  await saveWatch(watch,previous?.revision);
  return watch;
}

async function applyObservation(watch,result) {
  const transition=detectWatchTransition(watch,result);
  const next={...watch,result,riskEpisode:transition.riskEpisode,recoveryStreak:transition.recoveryStreak,revision:randomUUID(),lastError:null};
  if (transition.alert) next.alerts=[transition.alert,...(watch.alerts??[])].slice(0,20);
  await saveWatch(next,watch.revision);
  const pending=next.alerts?.find(item=>item.deliveryStatus==='pending');
  if(pending&&next.subscription) await deliverPending(next.ownerId,pending.id);
  return getWatch(next.ownerId);
}

export async function advanceDemo(ownerId, scenario) {
  const watch=await getWatch(ownerId);
  if(watch?.mode!=='demo') throw new InputError('Create a private demo watch first.');
  return applyObservation(watch,await demoResult({...watch.request,scenario}));
}

export async function setWatchSubscription(ownerId, subscription) {
  const watch=await getWatch(ownerId);
  if (!watch) throw new InputError('Save a journey before enabling mobile notifications.');
  await saveWatch({...watch,subscription,revision:randomUUID()},watch.revision);
  if (subscription) {
    const pending=watch.alerts?.find(item=>item.deliveryStatus==='pending');
    if (pending) await deliverPending(ownerId,pending.id);
  }
  return getWatch(ownerId);
}

export async function pauseWatch(ownerId, paused) {
  const watch=await getWatch(ownerId);
  if(!watch || watch.mode!=='live') throw new InputError('A live watch is required.');
  const next={...watch,activeKey:paused?'paused':'active',nextCheckAt:Math.ceil(Date.now()/1000)+60,revision:randomUUID()};
  await saveWatch(next,watch.revision);
  return next;
}

export async function removeWatch(ownerId) {
  await db.send(new DeleteCommand({TableName:table(),Key:{ownerId}}));
}

async function sendPush(subscription, alert) {
  const config=await vapid();
  webpush.setVapidDetails(config.subject,config.publicKey,config.privateKey);
  await webpush.sendNotification(subscription,JSON.stringify({title:alert.simulated?`Demo · ${alert.title}`:alert.title,body:alert.message,tag:alert.id,url:'/?watch=1'}),{TTL:3600,timeout:8000});
}

export async function sendTestPush(ownerId) {
  const watch=await getWatch(ownerId);
  if (!watch?.subscription) throw new InputError('Enable notifications on this device first.');
  await sendPush(watch.subscription,{id:'fog-mode-test',title:'Fog Mode is connected',message:'Travel Guardian notifications are ready.',simulated:false});
}

async function deliverPending(ownerId, alertId) {
  const watch=await getWatch(ownerId);
  const alert=watch?.alerts?.find(item=>item.id===alertId);
  if (!watch?.subscription || alert?.deliveryStatus!=='pending') return;
  const claimed: Record<string, any>={...watch,revision:randomUUID(),alerts:watch.alerts.map(item=>item.id===alertId?{...item,deliveryStatus:'sending'}:item)};
  try { await saveWatch(claimed,watch.revision); } catch(error) { if(error.name==='ConditionalCheckFailedException') return; throw error; }
  let outcome='sent';
  try { await sendPush(claimed.subscription,alert); }
  catch(error) { outcome=[404,410].includes(error.statusCode)?'subscription_expired':'delivery_unknown'; console.error('Web push delivery failed',error.statusCode??error.name); }
  // A concurrent watch update retains the claimed event; never send it again merely because recording delivery fails.
  const latest=await getWatch(ownerId);
  if(!latest?.alerts?.some(item=>item.id===alertId)) return;
  const updated: Record<string, any>={...latest,revision:randomUUID(),alerts:latest.alerts.map(item=>item.id===alertId?{...item,deliveryStatus:outcome,attemptedAt:new Date().toISOString()}:item)};
  if(outcome==='subscription_expired' && latest.subscription?.endpoint===claimed.subscription?.endpoint) delete updated.subscription;
  try { await saveWatch(updated,latest.revision); } catch(error) { console.error('Could not reconcile push status',error.name); }
}

export async function checkDueWatches() {
  const now=Math.ceil(Date.now()/1000);
  const due=await db.send(new QueryCommand({TableName:table(),IndexName:'DueIndex',KeyConditionExpression:'activeKey = :active AND nextCheckAt <= :now',ExpressionAttributeValues:{':active':'active',':now':now},Limit:5}));
  for(const entry of due.Items??[]) {
    const watch=await getWatch(entry.ownerId);
    if(!watch || watch.activeKey!=='active' || watch.nextCheckAt>now) continue;
    if(watch.expiresAt<=now) {await pauseWatch(watch.ownerId,true);continue;}
    const claimed: Record<string, any>={...watch,nextCheckAt:now+600,revision:randomUUID()};
    try { await saveWatch(claimed,watch.revision); } catch(error) { if(error.name==='ConditionalCheckFailedException') continue; throw error; }
    try {
      const result=await findLiveRescue(await railRadar(),claimed.request);
      await applyObservation(claimed,result);
    } catch(error) {
      console.error('Watch check failed',error.name);
      try { await saveWatch({...claimed,lastError:'Live update unavailable. Showing the last known result.',revision:randomUUID()},claimed.revision); } catch {}
    }
  }
}
