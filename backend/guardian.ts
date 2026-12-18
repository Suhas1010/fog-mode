import { randomUUID } from 'node:crypto';
import { InputError } from './engine.js';

const MINUTE = 60_000;
const warningStatuses=new Set(['at_risk','departed','cancelled']);

function usableObservation(result) {
  return typeof result?.reportAgeMinutes === 'number' && result.reportAgeMinutes >= 0 && result.reportAgeMinutes <= 15;
}

function bestAlternative(result) {
  return result?.alternatives?.[0] ?? result?.backup ?? null;
}

export function detectWatchTransition(watch, result, now = new Date().toISOString()) {
  const old=watch.result;
  const fresh=usableObservation(result);
  const risk=fresh && warningStatuses.has(result.status);
  const recovery=fresh && result.status === 'spare';
  const recoveryStreak=recovery ? (watch.recoveryStreak ?? 0)+1 : 0;
  let riskEpisode=watch.riskEpisode ?? null;
  let alert=null;

  if (risk && !riskEpisode) {
    riskEpisode=randomUUID();
    alert={type:'connection_risk',title:'Connection at risk',message:'A protected journey may miss its connection. Open Fog Mode for the recovery plan.'};
  } else if (risk && riskEpisode) {
    const previous=bestAlternative(old), best=bestAlternative(result);
    if (best?.earlyEscape && !previous?.earlyEscape) alert={type:'early_escape',title:'Earlier change found',message:'A reachable alternative may be available before your planned interchange. Check Fog Mode before changing trains.'};
  } else if (riskEpisode && recoveryStreak >= 2) {
    riskEpisode=null;
    alert={type:'recovered',title:'Connection recovered',message:'The original connection has a fresh, improved transfer margin.'};
  } else if (fresh && old?.onwardPlatform && result.onwardPlatform && old.onwardPlatform !== result.onwardPlatform) {
    alert={type:'platform_change',title:'Onward platform changed',message:'Check your updated transfer instructions and the station boards.'};
  }
  if (alert) alert={...alert,id:randomUUID(),createdAt:now,deliveryStatus:'pending',simulated:Boolean(result.simulated)};
  return {riskEpisode,recoveryStreak,alert};
}

export function watchTiming(result, now = Date.now()) {
  const arrival=Date.parse(result.incomingScheduledArrival ?? result.incomingEta);
  const end=Date.parse(result.originalDestinationArrival ?? result.onwardDeparture);
  if (!Number.isFinite(end) || end < now) throw new InputError('This journey has already ended. Select a future train service.');
  const start=Number.isFinite(arrival) ? arrival-2*60*MINUTE : now;
  return {nextCheckAt:Math.ceil(Math.max(now+10*MINUTE,start)/1000),expiresAt:Math.ceil(Math.min(end+2*60*MINUTE,now+7*24*60*MINUTE)/1000)};
}

export function validatePushSubscription(subscription) {
  let endpoint;
  try { endpoint=new URL(subscription?.endpoint); } catch { return false; }
  const host=endpoint.hostname.toLowerCase();
  const allowed=host==='fcm.googleapis.com' || host.endsWith('.push.services.mozilla.com') || host==='updates.push.services.mozilla.com' || host.endsWith('.push.apple.com') || host==='web.push.apple.com' || host.endsWith('.notify.windows.com') || host.endsWith('.wns.windows.com');
  return endpoint.protocol==='https:' && !endpoint.username && !endpoint.password && !endpoint.port && allowed && endpoint.href.length < 2048 && /^[A-Za-z0-9_-]{43,100}$/.test(subscription.keys?.p256dh??'') && /^[A-Za-z0-9_-]{16,64}$/.test(subscription.keys?.auth??'');
}
