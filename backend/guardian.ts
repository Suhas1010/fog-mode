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
  if(!next) return 'Open Fog Mode to check updated recovery options.';
  const train=next.number??next.serviceId;
  const station=next.origin??next.stationName;
  const departure=Date.parse(next.departure);
  if(!train||!station||!Number.isFinite(departure)) return 'Open Fog Mode to check updated recovery options.';
  const time=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false,day:'numeric',month:'short'}).format(departure);
  return `Provisional alternative: train ${train} from ${station}, ${time} IST. Confirm running and seat availability.`;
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
    const warning={tight:['connection_tight','Connection becoming tight'],risk:['connection_risk','Connection at risk'],cancelled:['connection_cancelled','Train cancellation confirmed'],departed:['connection_departed','Connection departure confirmed']}[riskLevel];
    alert={type:warning[0],title:warning[1],message:`${riskLevel==='cancelled'?'RailRadar confirms a cancellation.':riskLevel==='departed'?'RailRadar confirms the connecting train has departed. If you have not boarded, check alternatives.':'Your transfer may be difficult.'} ${alternativeMessage(result)}`};
  } else if (riskEpisode&&riskLevel&&earlyKey&&earlyKey!==context.lastEarlyEscapeKey) {
    context.lastEarlyEscapeKey=earlyKey;
    alert={type:'early_escape',title:'Earlier change found',message:`A reachable alternative may be available before the planned interchange. ${alternativeMessage(result)}`};
  } else if((!fresh||result.status==='check_departure')&&['unknown','uncertain','check_departure'].includes(result.status)&&nearTransfer(result,now)&&!context.uncertaintyAlerted) {
    context.uncertaintyAlerted=true;
    alert={type:'connection_uncertain',title:'Connection status uncertain',message:'Recent running information is unavailable close to the transfer. Check station boards and live status before changing trains.'};
  } else if (riskEpisode && recoveryStreak >= 2) {
    riskEpisode=null;
    context.lastRiskLevel=null;
    context.lastEarlyEscapeKey=null;
    alert={type:'recovered',title:'Connection recovered',message:'The original connection has a fresh, improved transfer margin.'};
  } else if(fresh&&distinct&&nearTransfer(result,now)&&context.lastMoreTimeEpisode!==(riskEpisode??'initial')) {
    const previousMargin=old?.conservativeMarginMinutes??old?.marginMinutes;
    const currentMargin=result.conservativeMarginMinutes??result.marginMinutes;
    const departureGain=(Date.parse(result.onwardEstimatedDeparture)-Date.parse(old?.onwardEstimatedDeparture))/MINUTE;
    if(Number.isFinite(previousMargin)&&Number.isFinite(currentMargin)&&departureGain>=10&&currentMargin-previousMargin>=10) {
      context.lastMoreTimeEpisode=riskEpisode??'initial';
      alert={type:'more_time_to_connect',title:'More time to connect',message:`A new onward delay adds about ${Math.floor(currentMargin-previousMargin)} minutes to your estimated transfer margin. Check running updates before boarding.`};
    }
  }
  if (!alert && fresh && nearTransfer(result,now) && result.onwardPlatform && (context.lastPlatform??old?.onwardPlatform) && (context.lastPlatform??old?.onwardPlatform) !== result.onwardPlatform) {
    alert={type:'platform_change',title:'Onward platform changed',message:`Your onward train is reported at platform ${result.onwardPlatform}. Confirm it on the station boards.`};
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
