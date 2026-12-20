import { randomUUID } from 'node:crypto';
import { InputError } from './engine.js';

const MINUTE = 60_000;
const freshAge=age=>typeof age==='number'&&age>=0&&age<=15;
function usableObservation(result) {
  return result?.simulated ? freshAge(result.reportAgeMinutes) : (result?.incomingFresh??freshAge(result?.reportAgeMinutes))&&(result?.onwardFresh??freshAge(result?.onwardReportAgeMinutes));
}

function observationKey(result) {
  if(result?.observedAt||result?.onwardObservedAt) return `${result.observedAt??''}|${result.onwardObservedAt??''}`;
  return result?.simulated&&result.clock?result.clock:null;
}

function nearTransfer(result,now) {
  const clock=Date.parse(result?.simulated&&result.clock?result.clock:now);
  const candidates=[result?.incomingEta,result?.incomingScheduledArrival,result?.onwardDeparture,result?.onwardScheduledDeparture].map(Date.parse).filter(Number.isFinite);
  return candidates.some(time=>time-clock<=45*MINUTE&&time-clock>=-30*MINUTE);
}

function bestAlternative(result) {
  return result?.alternatives?.[0] ?? result?.backup ?? null;
}

function alternativeMessage(result) {
  const next=bestAlternative(result);
  if(!next) return 'No reachable backup is verified yet.';
  const train=next.number??next.serviceId;
  const station=next.origin??next.stationName;
  const departure=Date.parse(next.departure);
  if(!train||!station||!Number.isFinite(departure)) return 'No reachable backup is verified yet.';
  const time=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false,day:'numeric',month:'short'}).format(departure);
  return `Provisional alternative: train ${train} from ${station}, ${time} IST. Ticket availability unknown.`;
}

const alertTime=value=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)):null;
const trainNumber=(result,leg)=>result?.request?.[`${leg}Number`]??result?.[`${leg}Id`]?.split('@')[0]??(leg==='incoming'?'First train':'Next train');

export function testJourneyAlert(result, now=Date.now()) {
  if(result.simulated || ['departed','cancelled'].includes(result.status)) return journeyAlertText(result,'test');
  const recent=(observedAt,previouslyFresh)=>previouslyFresh===true && freshAge((now-Date.parse(observedAt))/MINUTE);
  const incomingFresh=recent(result.observedAt,result.incomingFresh);
  const onwardFresh=recent(result.onwardObservedAt,result.onwardFresh);
  if(incomingFresh && onwardFresh) return journeyAlertText(result,'test');
  return journeyAlertText({...result,status:'uncertain',incomingFresh,onwardFresh,alternatives:[],backup:null},'test');
}

export function journeyAlertText(result, type:string) {
  const first=trainNumber(result,'incoming'), next=trainNumber(result,'onward');
  const station=result?.interchangeName??result?.request?.interchange??bestAlternative(result)?.origin??'interchange';
  const incoming=alertTime(result?.incomingEstimatedArrival??result?.incomingEta);
  const onward=alertTime(result?.onwardEstimatedDeparture??result?.onwardDeparture??result?.onwardScheduledDeparture);
  const required=result?.requiredTransferMinutes??(Number.isFinite(result?.transferMinutes)?result.transferMinutes+(result.safetyBufferMinutes??0):null);
  const margin=result?.conservativeMarginMinutes??result?.marginMinutes;
  const marginText=Number.isFinite(margin)?`${margin<0?Math.ceil(-margin):Math.floor(margin)} min ${margin<0?'short':'spare'}`:null;
  const timings=`${station}: ${first} ${incoming?`ETA ${incoming}${result?.incomingFresh===false?' (last estimate)':''}`:'arrival unknown'}; ${next} ${onward?`${result?.onwardFresh===false?'last known ':''}${result?.onwardEstimatedDeparture?'dep estimate':result?.onwardScheduledDeparture?'scheduled dep':'dep'} ${onward}`:'departure unknown'} IST.${required!=null?` Transfer needs ${required} min.`:''}`;
  if(type==='connection_uncertain'||['unknown','uncertain','check_departure'].includes(result?.status)) {
    const missing=[result?.incomingFresh===false?first:null,result?.onwardFresh===false?next:null].filter(Boolean).join(' and ');
    return {title:`${next}: timing unconfirmed`,message:`${timings} ${missing?`Live update unavailable for ${missing}. `:''}Do not rely on extra delay time. ${alternativeMessage(result)}`};
  }
  if(type==='connection_cancelled'||result?.status==='cancelled') return {title:`${station}: train cancelled`,message:`${first} → ${next}: provider confirms a cancellation. ${alternativeMessage(result)}`};
  if(type==='connection_departed'||result?.status==='departed') return {title:`${next} has departed`,message:`${station}: ${next} reported departed. If you have not boarded, ${alternativeMessage(result)}`};
  if(type==='early_escape') return {title:`Earlier change for ${next}`,message:`${timings} ${alternativeMessage(result)}`};
  if(type==='platform_change') return {title:`${next} platform ${result?.onwardPlatform}`,message:`${station}: onward platform changed to ${result?.onwardPlatform}. ${timings}`};
  if(type==='recovered'||type==='more_time_to_connect') return {title:marginText?`${next}: ${marginText}`:'More time to connect',message:`${timings} ${marginText?`Estimated margin: ${marginText}. `:''}Both timings are current; proceed toward your platform.`};
  return {title:marginText?`${next}: ${marginText}`:`${next}: connection ${result?.status==='spare'?'reachable':'at risk'}`,message:`${timings} ${marginText?`Margin: ${marginText}. `:''}${result?.status==='spare'?'Continue to your planned platform.':alternativeMessage(result)}`};
}

export function detectWatchTransition(watch, result, now = new Date().toISOString()) {
  const old=watch.result;
  const fresh=usableObservation(result);
  let riskEpisode=watch.riskEpisode ?? null;
  const context={lastObservationKey:null,lastRecoveryKey:null,tightStreak:0,uncertaintyAlerted:false,lastRiskLevel:null,lastEarlyEscapeKey:null,lastPlatform:null,lastMoreTimeEpisode:null,...watch.transitionContext};
  const key=observationKey(result);
  const distinct=Boolean(key&&key!==context.lastObservationKey);
  if(fresh&&distinct) context.lastObservationKey=key;
  if(result.status==='tight'&&fresh&&distinct) context.tightStreak++;
  else if(result.status!=='tight'||!fresh) context.tightStreak=0;
  const terminalCancelled=result.status==='cancelled'&&(result.confirmedCancellation===true||result.simulated===true);
  const terminalDeparted=result.status==='departed'&&(result.confirmedDeparture===true||result.simulated===true);
  const riskLevel=terminalCancelled?'cancelled':terminalDeparted?'departed':fresh&&result.status==='at_risk'?'risk':fresh&&result.status==='tight'&&(nearTransfer(result,now)||context.tightStreak>=2)?'tight':null;
  const recovery=fresh && result.status==='spare';
  let recoveryStreak=watch.recoveryStreak??0;
  if(recovery&&distinct&&key!==context.lastRecoveryKey) {
    recoveryStreak++;
    context.lastRecoveryKey=key;
  } else if(!recovery) { recoveryStreak=0; context.lastRecoveryKey=null; }
  if(fresh&&result.status!=='check_departure') context.uncertaintyAlerted=false;
  let alert=null;
  const best=bestAlternative(result);
  const earlyKey=best?.earlyEscape?`${best.id??best.number}:${best.origin}`:null;
  const levels={tight:1,risk:2,departed:3,cancelled:4};
  const previousLevel=context.lastRiskLevel??(riskEpisode?'risk':null);
  if (riskLevel&&(!riskEpisode||levels[riskLevel]>levels[previousLevel])) {
    riskEpisode=riskEpisode??randomUUID();
    context.lastRiskLevel=riskLevel;
    context.lastEarlyEscapeKey=earlyKey;
    const type={tight:'connection_tight',risk:'connection_risk',cancelled:'connection_cancelled',departed:'connection_departed'}[riskLevel];
    alert={type,...journeyAlertText(result,type)};
  } else if (riskEpisode&&riskLevel&&earlyKey&&earlyKey!==context.lastEarlyEscapeKey) {
    context.lastEarlyEscapeKey=earlyKey;
    alert={type:'early_escape',...journeyAlertText(result,'early_escape')};
  } else if((!fresh||result.status==='check_departure')&&['unknown','uncertain','check_departure'].includes(result.status)&&nearTransfer(result,now)&&!context.uncertaintyAlerted) {
    context.uncertaintyAlerted=true;
    alert={type:'connection_uncertain',...journeyAlertText(result,'connection_uncertain')};
  } else if (riskEpisode && recoveryStreak >= 2) {
    riskEpisode=null;
    context.lastRiskLevel=null;
    context.lastEarlyEscapeKey=null;
    alert={type:'recovered',...journeyAlertText(result,'recovered')};
  } else if(fresh&&distinct&&nearTransfer(result,now)&&context.lastMoreTimeEpisode!==(riskEpisode??'initial')) {
    const previousMargin=old?.conservativeMarginMinutes??old?.marginMinutes;
    const currentMargin=result.conservativeMarginMinutes??result.marginMinutes;
    const departureGain=(Date.parse(result.onwardEstimatedDeparture)-Date.parse(old?.onwardEstimatedDeparture))/MINUTE;
    if(Number.isFinite(previousMargin)&&Number.isFinite(currentMargin)&&departureGain>=10&&currentMargin-previousMargin>=10) {
      context.lastMoreTimeEpisode=riskEpisode??'initial';
      alert={type:'more_time_to_connect',...journeyAlertText(result,'more_time_to_connect'),message:`Onward delay adds ${Math.floor(currentMargin-previousMargin)} minutes. ${journeyAlertText(result,'more_time_to_connect').message}`};
    }
  }
  if (!alert && fresh && nearTransfer(result,now) && result.onwardPlatform && (context.lastPlatform??old?.onwardPlatform) && (context.lastPlatform??old?.onwardPlatform) !== result.onwardPlatform) {
    alert={type:'platform_change',...journeyAlertText(result,'platform_change')};
  }
  if(fresh&&result.onwardPlatform) context.lastPlatform=result.onwardPlatform;
  if (alert) alert={...alert,id:randomUUID(),createdAt:now,deliveryStatus:'pending',simulated:Boolean(result.simulated)};
  return {riskEpisode,recoveryStreak,transitionContext:context,alert};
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
