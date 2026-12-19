import { randomUUID } from 'node:crypto';
import { GetCommand, DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { db, railRadar } from './config.js';
import { evaluate, InputError } from './engine.js';
import { findLiveRescue } from './rescue.js';
import { detectWatchTransition, watchTiming, journeyAlertText } from './guardian.js';
import { getWatch, saveWatch, retryPendingAlerts, suppressObsoleteAlerts, registeredSubscriptions, changeDeviceSubscription, normalizeDeviceId } from './notification.js';
export { getWatch, retryPendingAlerts } from './notification.js';

const table=()=>process.env.WATCH_TABLE_NAME;

export function visibleWatch(watch, deviceId=normalizeDeviceId(undefined)) {
  if (!watch) return null;
  const {ownerId,subscription,subscriptions,revision,alerts,...publicWatch}=watch;
  const devices=registeredSubscriptions(watch);
  const visibleAlerts=(alerts??[]).filter(alert=>alert.type!=='test'||(alert.targetDeviceId??normalizeDeviceId(undefined))===deviceId).map(alert=>{
    const {targetDeviceId,deviceDeliveries,...publicAlert}=alert;
    return {...publicAlert,...(deviceDeliveries?.find(item=>item.deviceId===deviceId)?{deviceDeliveryStatus:deviceDeliveries.find(item=>item.deviceId===deviceId).status}:{})};
  });
  return {...publicWatch,alerts:visibleAlerts,notificationsEnabled:devices.some(device=>device.deviceId===deviceId),registeredDeviceCount:devices.length};
}

export async function createLiveWatch(ownerId, request) {
  const previous=await getWatch(ownerId);
  const result=await findLiveRescue(await railRadar(),request);
  const timing=watchTiming(result);
  if(timing.nextCheckAt<=Math.ceil(Date.now()/1000)+600) timing.nextCheckAt=nextWatchCheck(result);
  const watch: Record<string, any>={ownerId,mode:'live',request:result.request,result,activeKey:'active',...timing,revision:randomUUID(),createdAt:new Date().toISOString(),riskEpisode:null,recoveryStreak:0,subscriptions:registeredSubscriptions(previous),alerts:[]};
  const transition=detectWatchTransition(watch,result);
  Object.assign(watch,{riskEpisode:transition.riskEpisode,recoveryStreak:transition.recoveryStreak,transitionContext:transition.transitionContext});
  if (transition.alert) watch.alerts=[transition.alert];
  await saveWatch(watch,previous?.revision);
  if(transition.alert&&registeredSubscriptions(watch).length) return retryPendingAlerts(ownerId);
  return getWatch(ownerId);
}

async function demoResult(request) {
  const fixture=(await db.send(new GetCommand({TableName:process.env.TABLE_NAME,Key:{id:'WINTER_DEMO'}}))).Item;
  if (!fixture) throw new Error('Replay timetable is unavailable.');
  return evaluate(fixture,request);
}

export async function createDemoWatch(ownerId, request) {
  const previous=await getWatch(ownerId);
  const input={incomingId:request.incomingId,onwardId:request.onwardId,transferMinutes:request.transferMinutes,safetyBufferMinutes:request.safetyBufferMinutes??0,scenario:'on_time'};
  const result=await demoResult(input);
  const watch={ownerId,mode:'demo',request:input,result,activeKey:'paused',nextCheckAt:0,expiresAt:Math.ceil(Date.now()/1000)+86400,revision:randomUUID(),createdAt:new Date().toISOString(),riskEpisode:null,recoveryStreak:0,subscriptions:registeredSubscriptions(previous),alerts:[]};
  await saveWatch(watch,previous?.revision);
  return watch;
}

async function applyObservation(watch,result,lastError=null) {
  const transition=detectWatchTransition(watch,result);
  const next={...watch,result,riskEpisode:transition.riskEpisode,recoveryStreak:transition.recoveryStreak,transitionContext:transition.transitionContext,revision:randomUUID(),lastError};
  if (transition.alert) next.alerts=[transition.alert,...(watch.alerts??[])].slice(0,20);
  await saveWatch(next,watch.revision);
  return retryPendingAlerts(watch.ownerId);
}

export async function advanceDemo(ownerId, scenario) {
  const watch=await getWatch(ownerId);
  if(watch?.mode!=='demo') throw new InputError('Create a private demo watch first.');
  return applyObservation(watch,await demoResult({...watch.request,scenario}));
}

export async function setWatchSubscription(ownerId, subscription, deviceId=normalizeDeviceId(undefined)) {
  for(let attempt=0;attempt<5;attempt++) {
    const watch=await getWatch(ownerId);
    if (!watch) throw new InputError('Save a journey before enabling mobile notifications.');
    const next=changeDeviceSubscription(watch,deviceId,subscription);
    if(next===watch) return subscription?retryPendingAlerts(ownerId):watch;
    try {
      await saveWatch({...next,revision:randomUUID()},watch.revision);
      return subscription?retryPendingAlerts(ownerId):getWatch(ownerId);
    } catch(error) { if(error.name!=='ConditionalCheckFailedException') throw error; }
  }
  throw new InputError('Your watch changed. Refresh and retry the device registration.');
}

export async function pauseWatch(ownerId, paused) {
  const watch=await getWatch(ownerId);
  if(!watch || watch.mode!=='live') throw new InputError('A live watch is required.');
  const next={...watch,activeKey:paused?'paused':'active',nextCheckAt:Math.ceil(Date.now()/1000)+60,revision:randomUUID()};
  const updated=suppressObsoleteAlerts(next)??next;
  await saveWatch(updated,watch.revision);
  return updated;
}

export async function removeWatch(ownerId) {
  await db.send(new DeleteCommand({TableName:table(),Key:{ownerId}}));
}

export async function sendTestPush(ownerId,deviceId=normalizeDeviceId(undefined)) {
  const alertId=randomUUID();
  for(let attempt=0;attempt<5;attempt++) {
    const watch=await getWatch(ownerId);
    if(!registeredSubscriptions(watch).some(device=>device.deviceId===deviceId)) throw new InputError('Enable notifications on this device first.');
    const preview=journeyAlertText(watch.result,'test');
    const alert={id:alertId,type:'test',targetDeviceId:deviceId,title:`Test · ${preview.title}`,message:preview.message,simulated:Boolean(watch.result?.simulated),createdAt:new Date().toISOString(),deliveryStatus:'pending'};
    try {
      await saveWatch({...watch,alerts:[alert,...(watch.alerts??[])].slice(0,20),revision:randomUUID()},watch.revision);
      return {watch:await retryPendingAlerts(ownerId),alertId:alert.id};
    } catch(error) { if(error.name!=='ConditionalCheckFailedException') throw error; }
  }
  throw new InputError('Your watch changed. Refresh and retry the test notification.');
}

export function nextWatchCheck(result, now=Date.now(), unavailable=false) {
  const transferTimes=[result?.incomingEta,result?.incomingScheduledArrival,result?.onwardDeparture,result?.onwardScheduledDeparture].map(Date.parse).filter(Number.isFinite);
  const distance=Math.min(...transferTimes.map(time=>Math.abs(time-now)))/60_000;
  const remaining=result?.providerRemaining;
  const quotaLow=Number.isFinite(remaining)&&remaining<=50;
  const nearRisk=distance<=45 && ['tight','at_risk','uncertain','check_departure'].includes(result?.status);
  const interval=unavailable||quotaLow?15:nearRisk&&remaining>50?5:distance<=120?10:15;
  return Math.ceil(now/1000)+interval*60;
}

async function applyMonitorObservation(claimed,result,lastError=null) {
  for(let attempt=0;attempt<5;attempt++) {
    const latest=await getWatch(claimed.ownerId);
    if(latest?.activeKey!=='active' || latest.nextCheckAt!==claimed.nextCheckAt || latest.createdAt!==claimed.createdAt) return;
    try { await applyObservation({...latest,nextCheckAt:nextWatchCheck(result,Date.now(),Boolean(lastError))},result,lastError); return; }
    catch(error) { if(error.name!=='ConditionalCheckFailedException') throw error; }
  }
}

export async function checkDueWatches() {
  const now=Math.ceil(Date.now()/1000);
  const due=await db.send(new QueryCommand({TableName:table(),IndexName:'DueIndex',KeyConditionExpression:'activeKey = :active AND nextCheckAt <= :now',ExpressionAttributeValues:{':active':'active',':now':now},Limit:5}));
  for(const entry of due.Items??[]) {
    const watch=await retryPendingAlerts(entry.ownerId);
    if(!watch || watch.activeKey!=='active' || watch.nextCheckAt>now) continue;
    if(watch.expiresAt<=now) {await pauseWatch(watch.ownerId,true);continue;}
    const claimed: Record<string, any>={...watch,nextCheckAt:now+600,revision:randomUUID()};
    try { await saveWatch(claimed,watch.revision); } catch(error) { if(error.name==='ConditionalCheckFailedException') continue; throw error; }
    let result;
    let lastError=null;
    try { result=await findLiveRescue(await railRadar(),claimed.request,Date.now(),claimed.result); }
    catch(error) {
      console.error('Watch check failed',error.name);
      lastError='Live update unavailable. Showing the last known schedule.';
      const previous=claimed.result;
      const terminal=previous?.confirmedCancellation || previous?.confirmedDeparture || ['cancelled','departed'].includes(previous?.status);
      result={...previous,...(terminal?{}:{status:'uncertain',marginMinutes:null,conservativeMarginMinutes:null,alternatives:[]}),incomingFresh:false,onwardFresh:false,reportAgeMinutes:null,onwardReportAgeMinutes:null,clock:new Date().toISOString()};
    }
    await applyMonitorObservation(claimed,result,lastError);
  }
}
