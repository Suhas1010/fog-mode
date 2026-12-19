import { InputError } from './engine.js';
import { normalizeRailRadarAlternatives, normalizedStationCode, timestamp, validDate, istDate } from './railradar.js';
import { getWeatherContext } from './weather.js';

const MINUTE=60_000;
const priorities=['balanced','earliest','safest','fewer-transfers'];

export function validateGuideRequest(input) {
  const origin=normalizedStationCode(input?.origin), destination=normalizedStationCode(input?.destination);
  if(origin===destination || !validDate(input?.date)) throw new InputError('Select two different stations and a valid date.');
  const priority=input.preferences?.priority??input.priority??'balanced';
  if(!priorities.includes(priority)) throw new InputError('Select a valid travel preference.');
  const maxTransfers=input.preferences?.maxTransfers??1;
  const minimumTransferMinutes=input.preferences?.minimumTransferMinutes??45;
  if(![0,1].includes(maxTransfers) || !Number.isInteger(minimumTransferMinutes) || minimumTransferMinutes<10 || minimumTransferMinutes>180) throw new InputError('Select a valid transfer preference.');
  const rawDeadline=input.arrivalBy??input.arriveBy;
  const arrivalBy=rawDeadline==null || rawDeadline==='' ? null : timestamp(rawDeadline)??timestamp(`${rawDeadline}:00+05:30`);
  if(rawDeadline && !arrivalBy) throw new InputError('Enter a valid arrival deadline.');
  if(input.question!=null && (typeof input.question!=='string' || input.question.length>300)) throw new InputError('Keep the travel question under 300 characters.');
  // The free-text question is never sent to the model or stored. Only infer a supported travel goal.
  const question=typeof input.question==='string'?input.question.toLowerCase():'';
  const intent=/\b(risk|safe|fog|delay|reliable|reliability|miss)\b/.test(question)?'safety':/\b(fast|fastest|earliest|quick|late|deadline)\b/.test(question)?'timing':'general';
  return {origin,destination,date:input.date,byCity:input.byCity===true,priority,maxTransfers,minimumTransferMinutes,arrivalBy,intent};
}

function plannerTimestamp(date,time) {
  return validDate(date) && typeof time==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? `${date}T${time}:00+05:30` : null;
}

function plannerLeg(leg) {
  const departure=plannerTimestamp(leg.from?.date,leg.from?.departure);
  const arrival=plannerTimestamp(leg.to?.date,leg.to?.arrival);
  if(!departure||!arrival||Date.parse(departure)>=Date.parse(arrival)||!leg.train?.number||!leg.from?.code||!leg.to?.code) return null;
  return {number:String(leg.train.number),name:leg.train.name,origin:leg.from.code,originName:leg.from.name,destination:leg.to.code,destinationName:leg.to.name,date:null,scheduledDeparture:departure,scheduledArrival:arrival,departure,arrival,departureProvenance:'scheduled',liveStatus:'scheduled',delayMinutes:null,historicalDelayMinutes:leg.delayKnown===true&&Number.isFinite(leg.expectedDelayMinutes)?leg.expectedDelayMinutes:null,reliability:leg.reliability??'unknown'};
}

export function connectionOptions(envelope, request, now) {
  const plan=envelope?.data?.segments?.[0]?.plan;
  const options=[];
  for(const itinerary of plan?.itineraries??[]) {
    if(itinerary.legs?.length!==2) continue;
    const legs=itinerary.legs.map(plannerLeg);
    if(legs.some(leg=>!leg)) continue;
    const [first,second]=legs;
    if(first.destination!==second.origin || (!request.byCity&&(first.origin!==request.origin||second.destination!==request.destination))) continue;
    if(Date.parse(first.departure)<now) continue;
    const transferMinutes=Math.floor((Date.parse(second.departure)-Date.parse(first.arrival))/MINUTE);
    if(transferMinutes<request.minimumTransferMinutes) continue;
    const delay=first.historicalDelayMinutes;
    const risk=delay===null?'unknown':transferMinutes-delay<request.minimumTransferMinutes?'tight':'buffered';
    const reason=risk==='buffered'?'Scheduled transfer allows the requested buffer after the incoming historical average delay.':risk==='tight'?'Historical incoming delay could consume the requested transfer buffer.':'Historical delay is unavailable, so transfer reliability is unknown.';
    options.push({id:`connection:${first.number}:${first.departure}:${second.number}:${second.departure}`,kind:'connection',legs,arrival:second.arrival,departure:first.departure,transferMinutes,risk,reason});
  }
  return options;
}

function directOptions(envelope,request,now) {
  return normalizeRailRadarAlternatives(envelope,request.date).filter(leg=>Date.parse(leg.departure)>=now && Date.parse(leg.arrival)>Date.parse(leg.departure) && (request.byCity || (leg.origin===request.origin && leg.destination===request.destination))).map(leg=>({id:`direct:${leg.id}:${leg.origin}:${leg.destination}`,kind:'direct',legs:[leg],departure:leg.departure,arrival:leg.arrival,transferMinutes:null,risk:'no-transfer',reason:'Direct train avoids the risk of missing a connecting service. Destination time is scheduled.'}));
}

function scheduledPlannerDirectOptions(envelope,request,now) {
  return (envelope?.data?.segments?.[0]?.plan?.direct??[]).map(plannerLeg).filter(leg=>leg&&Date.parse(leg.departure)>=now&&(request.byCity||(leg.origin===request.origin&&leg.destination===request.destination))).map(leg=>({id:`planner-direct:${leg.number}:${leg.departure}:${leg.origin}:${leg.destination}`,kind:'direct',legs:[leg],departure:leg.departure,arrival:leg.arrival,transferMinutes:null,risk:'no-transfer',reason:'Direct timetable option avoids a connecting service. Train origin date and live status require confirmation.'}));
}

export function rankGuideOptions(options: Array<{id:string,kind:string,legs:any[],departure:string,arrival:string,transferMinutes:number|null,risk:string,reason:string}>,request) {
  const deadline=request.arrivalBy?Date.parse(request.arrivalBy):null;
  const riskScore=option=>option.risk==='no-transfer'?0:option.risk==='buffered'?1:option.risk==='unknown'?2:3;
  const sorted=[...new Map(options.map(option=>[option.id,option])).values()].sort((a,b)=>{
    const deadlinePenalty=option=>deadline!==null&&Date.parse(option.arrival)>deadline?1:0;
    const arrival=Date.parse(a.arrival)-Date.parse(b.arrival);
    const risk=riskScore(a)-riskScore(b);
    return deadlinePenalty(a)-deadlinePenalty(b) || (request.priority==='earliest'||request.intent==='timing'?arrival||risk:risk||arrival);
  });
  return sorted.slice(0,8).map(option=>({...option,meetsScheduledDeadline:deadline===null?null:Date.parse(option.arrival)<=deadline}));
}

// The model may choose a bounded candidate and reason tags, never invent timetable facts.
const guidance={
  transfer:'Choose a comfortable transfer buffer and have a replacement train in mind before leaving the first service.',
  direct:'Prefer the direct service when possible to avoid a missed connection. Check departure updates before leaving.',
  timing:'Plan around the scheduled arrival, leave room for delays, and recheck the running status before travel.',
  status:'Confirm your selected train is running and check the latest station and platform updates before boarding.'
};

const reasons={
  'no-transfer':'Avoids a connecting train.',
  'buffered-transfer':'Scheduled transfer retains the requested buffer after the historical incoming delay.',
  'deadline-met':'Scheduled arrival meets the selected deadline.',
  'earliest-arrival':'Has the earliest scheduled arrival among eligible options.',
  'shortest-duration':'Has the shortest scheduled journey among eligible options.',
  'lower-transfer-risk':'Has the lowest transfer-risk category among eligible options.',
  'provider-departure':'Has a provider-estimated departure time.',
  'verified-timetable':'Uses published railway schedule information.'
};

export function eligibleGuideOptions(options,request) {
  const riskScore=option=>option.risk==='no-transfer'?0:option.risk==='buffered'?1:option.risk==='unknown'?2:3;
  let eligible=options.some(option=>option.meetsScheduledDeadline===true)?options.filter(option=>option.meetsScheduledDeadline===true):options;
  if(request.priority==='safest'||(request.priority==='balanced'&&request.intent==='safety')) {
    const best=Math.min(...eligible.map(riskScore));
    eligible=eligible.filter(option=>riskScore(option)===best);
  } else if(request.priority==='fewer-transfers'&&eligible.some(option=>option.kind==='direct')) {
    eligible=eligible.filter(option=>option.kind==='direct');
  } else if(request.priority==='earliest'||(request.priority==='balanced'&&request.intent==='timing')) {
    const earliest=Math.min(...eligible.map(option=>Date.parse(option.arrival)));
    eligible=eligible.filter(option=>Date.parse(option.arrival)===earliest);
  }
  return eligible.slice(0,4);
}

export async function geminiDecision(config, request, options, fetcher=fetch) {
  if(!config || !options.length || !/^gemini-[a-z0-9.\-]+$/.test(config.model)) return null;
  const eligible=eligibleGuideOptions(options,request);
  if(!eligible.length) return null;
  const earliest=Math.min(...eligible.map(option=>Date.parse(option.arrival)));
  const duration=option=>Math.round((Date.parse(option.arrival)-Date.parse(option.departure))/MINUTE);
  const shortest=Math.min(...eligible.map(duration));
  const risks=['no-transfer','buffered','unknown','tight'];
  const lowestRisk=Math.min(...eligible.map(option=>risks.indexOf(option.risk)));
  const candidates=eligible.map((option,index)=>{
    const tags=['verified-timetable'];
    if(option.kind==='direct') tags.push('no-transfer');
    if(option.risk==='buffered') tags.push('buffered-transfer');
    if(option.meetsScheduledDeadline) tags.push('deadline-met');
    if(Date.parse(option.arrival)===earliest) tags.push('earliest-arrival');
    if(duration(option)===shortest) tags.push('shortest-duration');
    if(risks.indexOf(option.risk)===lowestRisk) tags.push('lower-transfer-risk');
    if(option.legs.some(leg=>leg.departureProvenance==='provider-estimated')) tags.push('provider-departure');
    const delay=option.legs[0]?.historicalDelayMinutes;
    return {alias:String.fromCharCode(65+index),option,tags,features:{kind:option.kind,risk:option.risk,scheduledDeadlineMet:option.meetsScheduledDeadline,arrivalMinutesAfterEarliest:Math.round((Date.parse(option.arrival)-earliest)/MINUTE),durationMinutes:duration(option),transferMinutes:option.transferMinutes,historicalDelayKnown:Number.isFinite(delay),bufferAfterHistoricalDelay:Number.isFinite(delay)&&option.transferMinutes!==null?option.transferMinutes-delay:null}};
  });
  try {
    const prompt={priority:request.priority,intent:request.intent,minimumTransferMinutes:request.minimumTransferMinutes,candidates:candidates.map(candidate=>({id:candidate.alias,...candidate.features,allowedReasonTags:candidate.tags}))};
    const response=await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':config.key},signal:AbortSignal.timeout(5000),body:JSON.stringify({contents:[{parts:[{text:`Select the best candidate for the travel preference using only these abstract facts, balancing early arrival, duration, and transfer risk where applicable. Select relevant allowed reason tags from that candidate, with no invented information. ${JSON.stringify(prompt)}`}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:{type:'object',properties:{candidateId:{type:'string',enum:candidates.map(candidate=>candidate.alias)},reasonTags:{type:'array',items:{type:'string',enum:Object.keys(reasons)},minItems:1,maxItems:3}},required:['candidateId','reasonTags'],additionalProperties:false},maxOutputTokens:180,temperature:0}})});
    if(!response.ok) return null;
    const json=await response.json();
    const parsed=JSON.parse(json.candidates?.[0]?.content?.parts?.find(part=>typeof part.text==='string')?.text??'{}');
    const selected=candidates.find(candidate=>candidate.alias===parsed.candidateId);
    if(!selected||!Array.isArray(parsed.reasonTags)||parsed.reasonTags.length<1||parsed.reasonTags.length>3||parsed.reasonTags.some(tag=>!selected.tags.includes(tag))) return null;
    const reasonTags=[...new Set<string>(parsed.reasonTags)];
    return {recommendedId:selected.option.id,reasonTags,explanation:reasonTags.map(tag=>reasons[tag]).join(' ')};
  } catch { return null; }
}

export async function buildTravelGuide(client, input, config=null, now=Date.now()) {
  const request=validateGuideRequest(input);
  const [direct,planner,weather]=await Promise.allSettled([client.searchJourney(request.origin,request.destination,request.date,request.byCity),request.maxTransfers===1?client.planJourney(request.origin,request.destination,request.date,request.byCity):Promise.resolve(null),getWeatherContext(request.origin,request.destination,request.date)]);
  if(direct.status==='rejected' && (planner.status==='rejected'||!planner.value)) throw direct.reason;
  const directJourneys=direct.status==='fulfilled'?directOptions(direct.value,request,now):[];
  const future=request.date>istDate(new Date(now).toISOString());
  const options=rankGuideOptions([
    ...directJourneys,
    ...(!directJourneys.length&&future&&planner.status==='fulfilled'&&planner.value?scheduledPlannerDirectOptions(planner.value,request,now):[]),
    ...(planner.status==='fulfilled'&&planner.value?connectionOptions(planner.value,request,now):[])
  ],request);
  const decision=await geminiDecision(config,request,options);
  const recommended=options.find(option=>option.id===decision?.recommendedId)??eligibleGuideOptions(options,request)[0]??null;
  const summary= recommended ? `${recommended.kind==='direct'?'A direct train':'A connecting journey'} is recommended for your preferences. ${decision?.explanation??recommended.reason}`:'No suitable upcoming services were returned for this search. Try another date or relax the transfer constraints.';
  const nextActions=[recommended?.kind==='connection'?guidance.transfer:recommended?guidance.direct:guidance.status,'Confirm your train’s actual running status and platform before departure.','Check official booking channels for seat availability.'];
  return {mode:decision?'gemini':'deterministic',...(decision?{model:config.model,reasonTags:decision.reasonTags}:{}),summary,options,recommendedId:recommended?.id??null,nextActions,weather:weather.status==='fulfilled'?weather.value:null,sources:[...(direct.status==='fulfilled'?[{name:'RailRadar date-based live search',url:'https://railradar.in/docs/trains-between-stations',observedAt:timestamp(direct.value.meta?.timestamp)}]:[]),...(planner.status==='fulfilled'&&planner.value?[{name:'RailRadar historical journey planner',url:'https://railradar.in/docs/journey-plan',observedAt:timestamp(planner.value.meta?.timestamp)}]:[])],retrievedAt:new Date(now).toISOString(),notes:['Arrival times are timetabled. Historical average delay is context, not a forecast.','Connection legs use provider boarding dates. Confirm each train origin date before starting a live watch.',...(direct.status==='rejected'?['Live direct search was unavailable.']:[]),...(planner.status==='rejected'?['Connecting-journey search was unavailable.']:[])]};
}
