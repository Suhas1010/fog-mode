import { randomUUID } from 'node:crypto';
import * as webpush from 'web-push';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { db, vapid } from './config.js';
import { InputError } from './engine.js';

const topic=()=>process.env.ALERT_TOPIC_ARN;
const table=()=>process.env.WATCH_TABLE_NAME;
const sns=new SNSClient({});
const local=process.env.AWS_SAM_LOCAL==='true';
const retryAfter=5*60_000;
const riskAlerts=new Set(['connection_tight','connection_risk','connection_cancelled','connection_departed','early_escape','connection_uncertain','recovered','more_time_to_connect']);
const legacyDevice='legacy';
const maxDevices=5;

export function normalizeDeviceId(value:unknown) {
  if(value===undefined||value===null) return legacyDevice;
  if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new InputError('Invalid device identifier.');
  return value.toLowerCase();
}

type DeviceRegistration={deviceId:string,subscription:any};
export function registeredSubscriptions(watch):DeviceRegistration[] {
  if(!watch) return [];
  const devices:DeviceRegistration[]=Array.isArray(watch.subscriptions)?watch.subscriptions.filter(item=>item?.deviceId&&item.subscription?.endpoint):[];
  if(watch.subscription?.endpoint&&!devices.some(item=>item.subscription.endpoint===watch.subscription.endpoint||item.deviceId===legacyDevice)) devices.push({deviceId:legacyDevice,subscription:watch.subscription});
  return devices.slice(0,maxDevices);
}

function sameSubscription(a,b) {
  return a?.endpoint===b?.endpoint&&a?.keys?.auth===b?.keys?.auth&&a?.keys?.p256dh===b?.keys?.p256dh;
}

export function changeDeviceSubscription(watch,deviceId:string,subscription:any) {
  const devices=registeredSubscriptions(watch);
  const existing=devices.find(device=>device.deviceId===deviceId);
  if(subscription&&deviceId===legacyDevice&&devices.some(device=>device.deviceId!==legacyDevice&&device.subscription.endpoint===subscription.endpoint)) throw new InputError('Refresh Fog Mode to register this device.');
  if(!watch.subscription&&((subscription&&existing&&sameSubscription(existing.subscription,subscription))||(!subscription&&!existing))) return watch;
  const remaining=devices.filter(device=>device.deviceId!==deviceId&&(!subscription||device.subscription.endpoint!==subscription.endpoint));
  if(subscription) {
    if(remaining.length>=maxDevices) throw new InputError(`This journey already has ${maxDevices} registered devices. Disable an old device first.`);
    remaining.push({deviceId,subscription});
  }
  const {subscription:legacy,...rest}=watch;
  return {...rest,subscriptions:remaining};
}

export function alertTargets(watch,alert):DeviceRegistration[] {
  const devices=registeredSubscriptions(watch);
  // Older queued test records predate device targeting and may only address the migrated legacy slot.
  return alert.type==='test' ? devices.filter(device=>device.deviceId===(alert.targetDeviceId??legacyDevice)) : devices;
}

export async function getWatch(ownerId) {
  return (await db.send(new GetCommand({TableName:table(),Key:{ownerId},ConsistentRead:true}))).Item??null;
}

export async function saveWatch(watch, previousRevision) {
  const condition=previousRevision===undefined?'attribute_not_exists(ownerId)':'revision = :previous';
  await db.send(new PutCommand({TableName:table(),Item:watch,ConditionExpression:condition,
    ...(previousRevision===undefined?{}:{ExpressionAttributeValues:{':previous':previousRevision}})}));
}

async function mutateWatch(ownerId, change) {
  for(let attempt=0;attempt<5;attempt++) {
    const current=await getWatch(ownerId);
    if(!current) return null;
    const next=change(current);
    if(!next) return null;
    next.revision=randomUUID();
    try { await saveWatch(next,current.revision); return next; }
    catch(error) { if(error.name!=='ConditionalCheckFailedException') throw error; }
  }
  throw new Error('Concurrent watch modification');
}

export function eligibleForQueue(alert, now=Date.now()) {
  return alert.deliveryStatus==='pending' || (alert.deliveryStatus==='queued' && (!alert.queuedAt || now-Date.parse(alert.queuedAt)>=retryAfter));
}

function staleClaim(item, now=Date.now()) {
  return item.deliveryStatus==='sending' && now-Date.parse(item.attemptedAt??item.createdAt)>=2*60_000;
}

export function actionableAlert(watch, alert) {
  if(alert.type==='test') return true;
  if(watch.mode==='live' && watch.activeKey!=='active') return false;
  const index=watch.alerts.findIndex(item=>item.id===alert.id);
  const newer=watch.alerts.slice(0,index);
  if(riskAlerts.has(alert.type) && newer.some(item=>riskAlerts.has(item.type))) return false;
  if(alert.type==='platform_change' && newer.some(item=>item.type==='platform_change')) return false;
  const status=watch.result?.status;
  if(!status) return true;
  const relevant={connection_tight:['tight'],connection_risk:['at_risk','tight'],connection_cancelled:['cancelled'],connection_departed:['departed'],early_escape:['at_risk','tight','departed','cancelled'],connection_uncertain:['unknown','uncertain','check_departure'],recovered:['spare']};
  return !relevant[alert.type] || relevant[alert.type].includes(status);
}

export function suppressObsoleteAlerts(watch) {
  const alerts=watch.alerts??[];
  const changed=alerts.some(item=>['pending','queued'].includes(item.deliveryStatus)&&!actionableAlert(watch,item));
  return changed?{...watch,alerts:alerts.map(item=>['pending','queued'].includes(item.deliveryStatus)&&!actionableAlert(watch,item)?{...item,deliveryStatus:'suppressed'}:item)}:null;
}

export function claimAlert(watch, alertId, now=new Date().toISOString()) {
  if(watch.expiresAt<=Math.floor(Date.parse(now)/1000)) return null;
  const alert=watch.alerts?.find(item=>item.id===alertId);
  if(!alert || !['pending','queued'].includes(alert.deliveryStatus) || !actionableAlert(watch,alert)) return null;
  const targets=alertTargets(watch,alert);
  if(!targets.length) return null;
  return {...watch,alerts:watch.alerts.map(item=>item.id===alertId?{...item,deliveryStatus:'sending',attemptedAt:now,deviceDeliveries:targets.map(device=>({deviceId:device.deviceId,status:'sending'}))}:item)};
}

export function aggregateDelivery(outcomes:Array<{status:string}>) {
  if(outcomes.every(item=>item.status==='sent')) return 'sent';
  if(outcomes.some(item=>item.status==='sent')) return 'partial';
  if(outcomes.every(item=>item.status==='subscription_expired')) return 'subscription_expired';
  if(outcomes.every(item=>item.status==='suppressed')) return 'suppressed';
  return 'delivery_unknown';
}

export function reconcileAlert(watch,alertId,claimedDevices:DeviceRegistration[],outcomes:Array<{deviceId:string,status:string}>) {
  if(!watch.alerts?.some(item=>item.id===alertId&&item.deliveryStatus==='sending')) return null;
  const expired=outcomes.filter(item=>item.status==='subscription_expired');
  const subscriptions=registeredSubscriptions(watch).filter(device=>!expired.some(item=>item.deviceId===device.deviceId&&sameSubscription(device.subscription,claimedDevices.find(claim=>claim.deviceId===item.deviceId)?.subscription)));
  const {subscription:legacy,...rest}=watch;
  return {...rest,subscriptions,alerts:watch.alerts.map(item=>item.id===alertId?{...item,deliveryStatus:aggregateDelivery(outcomes),deviceDeliveries:outcomes}:item)};
}

async function sendPush(subscription,alert) {
  const config=await vapid();
  await webpush.sendNotification(subscription,JSON.stringify({title:alert.simulated?`Demo · ${alert.title}`:alert.title,body:alert.message,tag:alert.id,url:'/?watch=1'}),{
    TTL:3600,timeout:8000,vapidDetails:{subject:config.subject,publicKey:config.publicKey,privateKey:config.privateKey}
  });
}

export async function deliverAlert(ownerId,alertId) {
  await mutateWatch(ownerId,suppressObsoleteAlerts);
  const claimed=await mutateWatch(ownerId,watch=>claimAlert(watch,alertId));
  if(!claimed) return;
  const alert=claimed.alerts.find(item=>item.id===alertId);
  const targets=alertTargets(claimed,alert);
  const outcomes=await Promise.all(targets.map(async device=>{
    let status='sent';
    try {
      const current=await getWatch(ownerId);
      const registered=registeredSubscriptions(current).find(item=>item.deviceId===device.deviceId);
      const currentAlert=current?.alerts?.find(item=>item.id===alertId&&item.deliveryStatus==='sending');
      if(!currentAlert||!actionableAlert(current,currentAlert)||!sameSubscription(registered?.subscription,device.subscription)) status='suppressed';
      else await sendPush(device.subscription,alert);
    } catch(error) { status=[404,410].includes(error.statusCode)?'subscription_expired':'delivery_unknown'; }
    return {deviceId:device.deviceId,status};
  }));
  // A claimed alert may have reached the device. Never retry its push if acknowledgement or reconciliation fails.
  try {
    await mutateWatch(ownerId,latest=>reconcileAlert(latest,alertId,targets,outcomes));
  } catch { console.error('Could not reconcile notification outcome'); }
}

export async function retryPendingAlerts(ownerId) {
  await mutateWatch(ownerId,suppressObsoleteAlerts);
  let watch=await getWatch(ownerId);
  if(!registeredSubscriptions(watch).length || watch.expiresAt<=Math.floor(Date.now()/1000)) return watch;
  if(watch.alerts?.some(item=>staleClaim(item))) {
    await mutateWatch(ownerId,current=>({...current,alerts:current.alerts.map(item=>staleClaim(item)?{...item,deliveryStatus:'delivery_unknown',deviceDeliveries:item.deviceDeliveries?.map(device=>({...device,status:'delivery_unknown'}))}:item)}));
    watch=await getWatch(ownerId);
  }
  for(const alert of (watch?.alerts??[]).filter(item=>eligibleForQueue(item)&&alertTargets(watch,item).length).slice(0,3)) {
    try {
      if(local) { await deliverAlert(ownerId,alert.id); continue; }
      if(!topic()) throw new Error('Notification topic missing');
      await sns.send(new PublishCommand({TopicArn:topic(),Message:JSON.stringify({ownerId,alertId:alert.id})}),{abortSignal:AbortSignal.timeout(3000)});
      await mutateWatch(ownerId,current=>{
        const latest=current.alerts?.find(item=>item.id===alert.id);
        if(!latest || !eligibleForQueue(latest)) return null;
        return {...current,alerts:current.alerts.map(item=>item.id===alert.id?{...item,deliveryStatus:'queued',queuedAt:new Date().toISOString()}:item)};
      });
    } catch { console.error('Alert queue unavailable; pending delivery will be retried'); }
  }
  return getWatch(ownerId);
}

export async function handler(event) {
  for(const record of event.Records??[]) {
    let message;
    try { message=JSON.parse(record.Sns?.Message??''); } catch { continue; }
    if(record.Sns?.TopicArn!==topic() || typeof message.ownerId!=='string' || !/^[\w-]{1,128}$/.test(message.ownerId) || typeof message.alertId!=='string' || !/^[0-9a-f-]{36}$/i.test(message.alertId)) continue;
    await deliverAlert(message.ownerId,message.alertId);
  }
}
