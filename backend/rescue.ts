import { evaluate, InputError } from './engine.js';
import { addDays, istDate, normalizeRailRadarAlternatives, normalizeRailRadarRun, validateLiveRequest } from './railradar.js';
import { assessConnectionFog } from './fog-risk.js';

const MINUTE = 60_000;

function isFresh(report, now) {
  const age = Date.parse(now) - Date.parse(report.observedAt);
  return Number.isFinite(age) && age >= 0 && age <= 15 * MINUTE;
}

export function rankRescueOptions({options, arrivals, transferMinutes, now, originalId, originalDestinationArrival, interchange}) {
  const nowMs = Date.parse(now);
  const unique = new Map();
  for (const option of options) {
    const arrival = arrivals.get(option.origin);
    if (!arrival || option.id === originalId || option.origin === option.destination) continue;
    const ready = Math.max(Date.parse(arrival.arrival), nowMs) + transferMinutes * MINUTE;
    const departure = Date.parse(option.departure);
    const destinationArrival=Date.parse(option.arrival);
    if (![ready,departure,destinationArrival].every(Number.isFinite) || ready > departure || destinationArrival <= departure) continue;
    const marginMinutes = Math.floor((departure - ready) / MINUTE);
    const savedMinutes = originalDestinationArrival ? Math.round((Date.parse(originalDestinationArrival) - Date.parse(option.arrival)) / MINUTE) : null;
    const candidate = {...option, stationName:arrival.name, incomingEta:arrival.arrival, platform:arrival.platform ?? null,
      readyAt:new Date(ready).toISOString(), marginMinutes, savedMinutes, earlyEscape:option.origin !== interchange,
      provisional:!arrival.fresh || !option.departureEstimated };
    unique.set(`${option.id}:${option.origin}`, candidate);
  }
  return [...unique.values()].sort((a,b)=>Date.parse(a.arrival)-Date.parse(b.arrival) || b.marginMinutes-a.marginMinutes);
}

export async function findLiveRescue(client, input, observedNow: string|number = new Date().toISOString(), previousResult=null, fogAssessor=assessConnectionFog) {
  const now=typeof observedNow==='number'?new Date(observedNow).toISOString():observedNow;
  const request = validateLiveRequest(input);
  const [incomingResponse, onwardResponse] = await Promise.all([
    client.liveTrain(request.incomingNumber, request.incomingDate),
    client.liveTrain(request.onwardNumber, request.onwardDate)
  ]);
  const incoming = normalizeRailRadarRun(incomingResponse, request.incomingNumber, request.incomingDate);
  const onward = normalizeRailRadarRun(onwardResponse, request.onwardNumber, request.onwardDate);
  const change = incoming.stops.find(stop=>stop.code === request.interchange);
  const departure = onward.stops.find(stop=>stop.code === request.interchange);
  const destination = onward.stops.find(stop=>stop.code === request.destination && departure && stop.sequence > departure.sequence);
  if (!change?.scheduledArrival || !departure?.scheduledDeparture || !destination?.scheduledArrival) {
    if(incoming.cancelled||onward.cancelled) {
      const previous=previousResult?.incomingId===incoming.id&&previousResult?.onwardId===onward.id?previousResult:null;
      const onwardScheduled=departure?.scheduledDeparture??previous?.onwardScheduledDeparture??null;
      return {...previous,request,status:'cancelled',confirmedCancellation:true,confirmedDeparture:false,source:'RailRadar',simulated:false,clock:now,incomingId:incoming.id,onwardId:onward.id,incomingName:incoming.name,onwardName:onward.name,incomingFresh:false,onwardFresh:false,incomingEta:null,incomingEstimatedArrival:null,onwardEstimatedDeparture:null,onwardDeparture:onwardScheduled,departureEstimated:false,arrivalProvenance:'unknown',departureProvenance:'unknown',earliestPlatformArrival:null,marginMinutes:null,rawMarginMinutes:null,conservativeMarginMinutes:null,fogRisk:null,observedAt:incoming.observedAt,onwardObservedAt:onward.observedAt,reportAgeMinutes:null,onwardReportAgeMinutes:null,alternatives:[],backup:null,warnings:['Provider confirms cancellation. Full journey route details are unavailable.'],incomingScheduledArrival:change?.scheduledArrival??previous?.incomingScheduledArrival??null,onwardScheduledDeparture:onwardScheduled,originalDestinationArrival:destination?.scheduledArrival??previous?.originalDestinationArrival??null,transferMinutes:request.transferMinutes,safetyBufferMinutes:request.safetyBufferMinutes,requiredTransferMinutes:request.transferMinutes+request.safetyBufferMinutes};
    }
    throw new InputError('The selected trains do not connect at that station and continue to that destination.');
  }

  const fixture = {
    simulated:false, source:'RailRadar',
    services:[
      {id:incoming.id,kind:'incoming',origin:incoming.stops[0]?.code,destination:request.interchange,scheduledArrival:change.scheduledArrival,cancelled:change.cancelled},
      {id:onward.id,kind:'onward',origin:request.interchange,destination:request.destination,scheduledDeparture:departure.scheduledDeparture,scheduledArrival:destination.scheduledArrival,cancelled:departure.cancelled,departed:departure.departed}
    ],
    reportsByScenario:{live:[
      {serviceId:incoming.id,observedAt:incoming.observedAt,estimatedArrival:change.arrival,cancelled:change.cancelled},
      {serviceId:onward.id,observedAt:onward.observedAt,estimatedDeparture:departure.departure,cancelled:departure.cancelled,departed:departure.departed}
    ]},
    clockByScenario:{live:now}
  };
  const decision = evaluate(fixture,{incomingId:incoming.id,onwardId:onward.id,transferMinutes:request.transferMinutes,safetyBufferMinutes:request.safetyBufferMinutes,scenario:'live'});
  const fogPromise=fogAssessor(incoming,onward,request,now).catch(()=>null);
  const arrivals = new Map();
  if (!change.cancelled && change.arrival && Date.parse(change.arrival) <= Date.parse(now) + 24*60*MINUTE) {
    arrivals.set(change.code,{...change,fresh:isFresh(change,now)});
  }
  // Examine only halts that the passenger has not passed, before the planned interchange.
  const earlier = incoming.stops.filter(stop=>stop.sequence < change.sequence && (incoming.currentSequence===null || stop.sequence>incoming.currentSequence) && stop.status === 'upcoming' && !stop.cancelled && stop.arrival && Date.parse(stop.arrival) > Date.parse(now) && isFresh(stop,now)).slice(0,2);
  if (['at_risk','tight','uncertain','departed','cancelled','check_departure'].includes(decision.status)) {
    for (const stop of earlier) arrivals.set(stop.code,{...stop,fresh:true});
  }
  const alternatives=[];
  const warnings=[];
  if (decision.status !== 'spare') {
    for (const [station, arrival] of arrivals) {
      if (station === request.destination || client.remaining === 0) continue;
      const date = istDate(new Date(Math.max(Date.parse(arrival.arrival),Date.parse(now))).toISOString());
      const ready = Math.max(Date.parse(arrival.arrival),Date.parse(now))+decision.requiredTransferMinutes*MINUTE;
      try {
        const response=await client.alternatives(station,request.destination,date);
        const options=normalizeRailRadarAlternatives(response,date).filter(option=>option.origin===station && option.destination===request.destination);
        alternatives.push(...options);
        if (!options.some(option=>Date.parse(option.departure)>=ready) && client.remaining !== 0) {
          const tomorrow=addDays(date,1);
          const later=await client.alternatives(station,request.destination,tomorrow);
          alternatives.push(...normalizeRailRadarAlternatives(later,tomorrow).filter(option=>option.origin===station && option.destination===request.destination));
        }
      } catch(error) {
        warnings.push(`${station}: ${error.message}`);
      }
    }
  }
  const options=rankRescueOptions({options:alternatives,arrivals,transferMinutes:decision.requiredTransferMinutes,now,originalId:onward.id,originalDestinationArrival:destination.arrival??destination.scheduledArrival,interchange:request.interchange});
  const stayAtInterchange=options.find(option=>!option.earlyEscape);
  for (const option of options) {
    option.savesOverWaitMinutes = option.earlyEscape && stayAtInterchange
      ? Math.round((Date.parse(stayAtInterchange.arrival)-Date.parse(option.arrival))/MINUTE)
      : null;
  }
  return {...decision, request, incomingName:incoming.name, onwardName:onward.name, interchangeName:change.name,
    destinationName:destination.name, incomingPlatform:change.platform, onwardPlatform:departure.platform,
    incomingScheduledArrival:change.scheduledArrival, onwardScheduledDeparture:departure.scheduledDeparture,
    arrivalProvenance:change.provenance, departureProvenance:departure.provenance, originalDestinationArrival:destination.arrival??destination.scheduledArrival,
    retrievedAt:incoming.retrievedAt, alternatives:options.slice(0,8), warnings, providerRemaining:client.remaining,fogRisk:await fogPromise};
}
