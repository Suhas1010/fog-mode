import { InputError } from './engine.js';

const API_ROOT = 'https://api.railradar.in/v1';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export class ProviderError extends Error {
  readonly statusCode: number;
  constructor(message, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class TrainNotRunningError extends InputError {
  constructor(readonly nextDates: string[]) {
    super('This train does not run on the selected origin date.');
  }
}

export function timestamp(value: unknown): string | null {
  return typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
}

export function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function addDays(date, count) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);
}

export function istDate(value) {
  return new Date(Date.parse(value) + 330 * MINUTE).toISOString().slice(0, 10);
}

function scheduledTime(date, time) {
  return validDate(date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') ? `${date}T${time}:00+05:30` : null;
}

export function validateLiveRequest(input) {
  const train = value => typeof value === 'string' && /^\d{5,6}$/.test(value);
  const station = value => typeof value === 'string' && /^[A-Z0-9]{2,10}$/.test(value);
  if (!train(input?.incomingNumber) || !train(input?.onwardNumber) || input.incomingNumber === input.onwardNumber) throw new InputError('Enter two different train numbers.');
  if (!validDate(input.incomingDate) || !validDate(input.onwardDate)) throw new InputError('Enter valid train origin dates.');
  if (!station(input.interchange) || !station(input.destination) || input.interchange === input.destination) throw new InputError('Enter different interchange and destination station codes.');
  if (!Number.isInteger(input.transferMinutes) || input.transferMinutes < 1 || input.transferMinutes > 60) throw new InputError('Walking time must be a whole number from 1 to 60.');
  const safetyBufferMinutes=input.safetyBufferMinutes??0;
  if(!Number.isInteger(safetyBufferMinutes)||safetyBufferMinutes<0||safetyBufferMinutes>60) throw new InputError('Safety buffer must be a whole number from 0 to 60.');
  return {
    incomingNumber:input.incomingNumber, incomingDate:input.incomingDate,
    onwardNumber:input.onwardNumber, onwardDate:input.onwardDate,
    interchange:input.interchange, destination:input.destination,
    transferMinutes:input.transferMinutes,safetyBufferMinutes
  };
}

export function createRailRadarClient(apiKey, {fetcher = fetch, cacheMs = 120_000} = {}) {
  if (!apiKey) throw new ProviderError('RailRadar access is not configured.');
  const cache = new Map();
  let remaining = null;
  let blockedUntil = 0;

  async function get(path, body?: object) {
    const key = body ? `${path}:${JSON.stringify(body)}` : path;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.retrievedAt < cacheMs) return cached.envelope;
    if (Date.now() < blockedUntil) throw new ProviderError('RailRadar is temporarily rate-limited. Try again later.', 429);
    let response;
    try {
      response = await fetcher(`${API_ROOT}${path}`, {headers:{Authorization:`Bearer ${apiKey}`,...(body ? {'Content-Type':'application/json'} : {})}, ...(body ? {method:'POST',body:JSON.stringify(body)} : {}), signal:AbortSignal.timeout(12_000)});
    } catch {
      throw new ProviderError('RailRadar is temporarily unreachable.');
    }
    const value = response.headers.get('X-RateLimit-Remaining-Month');
    if (value !== null && Number.isInteger(Number(value))) remaining = Number(value);
    if (response.status === 429) {
      blockedUntil = Date.now() + Math.max(60, Number(response.headers.get('Retry-After')) || 60) * 1000;
      throw new ProviderError('RailRadar request limit reached. Please try again later.', 429);
    }
    if (!response.ok) {
      if (response.status === 422) {
        const error = await response.json().catch(()=>null);
        if (error?.error?.code==='TRAIN_NOT_RUNNING') {
          const candidates=error.error.details?.candidates;
          const nextDates=Array.isArray(candidates)?candidates.map(item=>item.journeyDate).filter(validDate).slice(0,5):[];
          throw new TrainNotRunningError(nextDates);
        }
      }
      if ([400,404,422].includes(response.status)) throw new InputError('RailRadar could not find that train, station or travel date.');
      throw new ProviderError('RailRadar could not return the requested information.');
    }
    const envelope = await response.json();
    if (!envelope.success || !envelope.data) throw new ProviderError('RailRadar returned an incomplete response.');
    cache.set(key, {retrievedAt:Date.now(), envelope});
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return envelope;
  }

  return {
    liveTrain:(number, date) => get(`/trains/${encodeURIComponent(number)}/live?date=${date}&haltsOnly=true&includeCoordinates=true`),
    alternatives:(from, to, date) => get(`/trains/between/${encodeURIComponent(from)}/${encodeURIComponent(to)}?date=${date}&live=true`),
    searchStations:(query:string) => get(`/lookup/search/stations?q=${encodeURIComponent(query)}&limit=30`),
    searchTrains:(query:string) => get(`/lookup/search/trains?q=${encodeURIComponent(query)}&limit=12`),
    searchJourney:(from:string,to:string,date:string,byCity:boolean,live=date<=istDate(new Date().toISOString())) => get(`/trains/between/${encodeURIComponent(from)}/${encodeURIComponent(to)}?date=${date}&live=${live}&byCity=${byCity}`),
    planJourney:(from:string,to:string,date:string,byCity:boolean) => get('/journeys/plan',{stops:[{station:from},{station:to}],date,byCity,maxTransfers:1}),
    stationBoard:(station: string) => get(`/stations/${encodeURIComponent(station)}/live?hours=4`),
    reliability:request => get('/journeys/overlay',{pairs:[{train:request.incomingNumber,station:request.interchange},{train:request.onwardNumber,station:request.interchange}]}),
    get remaining() { return remaining; }
  };
}

export function searchQuery(value:unknown):string {
  if(typeof value!=='string' || value.trim().length<2 || value.trim().length>100) throw new InputError('Enter at least two characters to search.');
  return value.trim().replace(/\s+/g,' ').toLowerCase();
}

export function stationSearchQuery(value:unknown):string {
  const query=searchQuery(value);
  if (['bangalore','bangaluru','bengalore'].includes(query)) return 'bengaluru';
  if (['gulbarga','kalburgi'].includes(query)) return 'kalaburagi';
  return query;
}

export function normalizedStationCode(value:unknown):string {
  if(typeof value!=='string' || !/^[a-z0-9]{1,10}$/i.test(value.trim())) throw new InputError('Select a valid railway station.');
  return value.trim().toUpperCase();
}

export function normalizeStationSearch(envelope) {
  if(!Array.isArray(envelope.data)) throw new ProviderError('RailRadar returned an incomplete station search.');
  return envelope.data.filter(station=>station.isActive!==false && typeof station.code==='string' && typeof station.name==='string').map(station=>({code:station.code,name:station.name,city:station.city??null}));
}

export function normalizeTrainSearch(envelope) {
  if(!Array.isArray(envelope.data)) throw new ProviderError('RailRadar returned an incomplete train search.');
  return envelope.data.filter(train=>typeof train.number==='string' && typeof train.name==='string').map(train=>({number:train.number,name:train.name,source:train.source??null,sourceName:train.sourceName??null,destination:train.dest??null,destinationName:train.destName??train.destination??null,runDays:Array.isArray(train.runDays)?train.runDays:[]}));
}

export function normalizeDirectTrain(envelope, number:string,date:string,origin?:string,destination?:string) {
  const run=normalizeRailRadarRun(envelope,number,date);
  const originStop=origin ? run.stops.find(stop=>stop.code===origin) : run.stops[0];
  const destinationStop=destination ? run.stops.find(stop=>stop.code===destination && (!originStop || stop.sequence>originStop.sequence)) : run.stops.at(-1);
  if ((run.cancelled || ['not-running','not_running','not running'].includes(run.status)) && (!originStop || !destinationStop || originStop.sequence>=destinationStop.sequence)) {
    return {...run,source:'RailRadar',origin:origin??null,destination:destination??null,originStop:null,destinationStop:null,routeVerified:false};
  }
  if (!run.stops.length) throw new ProviderError('RailRadar has no route details for this train instance.');
  if(!originStop || !destinationStop || originStop.sequence>=destinationStop.sequence) throw new InputError('The chosen train does not serve those stations in that order.');
  return {...run,source:'RailRadar',origin:originStop.code,destination:destinationStop.code,originStop,destinationStop,routeVerified:true};
}

export function normalizeReliability(envelope, request) {
  const delays=Array.isArray(envelope.data?.delays) ? envelope.data.delays : [];
  const historical=(trainNumber, field) => {
    const row=delays.find(item=>String(item.train)===trainNumber && item.station===request.interchange);
    const sampleCount=Number.isInteger(row?.samples) && row.samples>0 ? row.samples : null;
    return {trainNumber,station:request.interchange,sampleCount,[field==='arrivalDelayMinutes'?'averageArrivalDelayMinutes':'averageDepartureDelayMinutes']:sampleCount && Number.isFinite(row[field]) ? row[field] : null};
  };
  return {incoming:historical(request.incomingNumber,'arrivalDelayMinutes'),onward:historical(request.onwardNumber,'departureDelayMinutes'),source:'RailRadar',note:'Historical averages at the interchange. They are not a connection probability or a forecast for your train.'};
}

export function normalizeStationBoard(envelope) {
  return (envelope.data.trains??[]).filter(item=>item.stop?.isHalt && validDate(item.live?.startDate) && !['cancelled','departed'].includes(item.live.type)).slice(0,30).map(item=>({
    number:String(item.train.number),name:item.train.name,date:item.live.startDate,status:item.live.type,
    arrival:timestamp(item.live.expectedArrivalTime),departure:timestamp(item.live.expectedDepartureTime),platform:item.stop.platform??null
  }));
}

export function normalizeRailRadarRun(envelope, expectedNumber, expectedDate) {
  const data = envelope.data;
  if (String(data.trainNumber) !== expectedNumber || data.startDate !== expectedDate || !Array.isArray(data.route)) throw new ProviderError('RailRadar returned a different or incomplete service instance.');
  const observedAt = timestamp(data.lastUpdatedAt);
  const status=typeof data.status==='string'?data.status.toLowerCase():'unknown';
  const cancelled = status === 'cancelled' || Boolean(data.exceptions?.some(item => ['cancelled','cancellation'].includes(String(item.type).toLowerCase())));
  const stops = data.route.filter(stop => stop.isHalt === true && Number.isInteger(stop.sequence)).map(stop => ({
    code:stop.stationCode, name:stop.stationName, sequence:stop.sequence,
    status:stop.status,
    scheduledArrival:timestamp(stop.scheduledArrival), scheduledDeparture:timestamp(stop.scheduledDeparture),
    // RailRadar uses actualArrival/actualDeparture for both observed and predicted times.
    arrival: ['observed','predicted'].includes(stop.provenance) ? timestamp(stop.actualArrival) : null,
    departure: ['observed','predicted'].includes(stop.provenance) ? timestamp(stop.actualDeparture) : null,
    provenance:stop.provenance ?? 'unknown', platform:stop.platform ?? null,
    lat:Number.isFinite(stop.lat??stop.latitude)?(stop.lat??stop.latitude):null,
    lng:Number.isFinite(stop.lng??stop.longitude)?(stop.lng??stop.longitude):null,
    observedAt, cancelled:cancelled || stop.status === 'cancelled', departed:stop.status === 'departed'
  })).sort((a,b)=>a.sequence-b.sequence);
  return {
    number:expectedNumber, date:expectedDate, name:data.trainName ?? expectedNumber,
    id:`${expectedNumber}@${expectedDate}`, observedAt,
    retrievedAt:timestamp(envelope.meta?.timestamp), trackingMode:data.trackingMode ?? 'unknown',
    status,cancelled, currentSequence:data.currentLocation?.sequence ?? null, stops
  };
}

export function normalizeRailRadarAlternatives(envelope, date, includeInactive=false) {
  return (envelope.data.trains ?? []).flatMap(item => {
    const from = item.from, to = item.to, live = item.live ?? {};
    if (!from || !to || !item.train?.number || from.sequence >= to.sequence || !Number.isInteger(from.day) || !Number.isInteger(to.day) || (!includeInactive && ['cancelled','departed','not-running'].includes(live.type))) return [];
    const departure = scheduledTime(date, from.departure);
    const arrival = scheduledTime(addDays(date, to.day - from.day), to.arrival);
    if (!departure || !arrival || Date.parse(arrival) <= Date.parse(departure)) return [];
    const startDate = validDate(live.startDate) ? live.startDate : addDays(date, 1 - from.day);
    const providerDeparture = timestamp(live.expectedDepartureTime);
    const delayDerived = !providerDeparture && Number.isFinite(live.delayMinutes) && live.delayMinutes>=0 && live.type==='upcoming'
      ? new Date(Date.parse(departure)+live.delayMinutes*MINUTE).toISOString() : null;
    return [{
      id:`${item.train.number}@${startDate}`, number:String(item.train.number), name:item.train.name,
      origin:from.code, originName:from.name??from.code, destination:to.code, destinationName:to.name??to.code, departure:providerDeparture ?? delayDerived ?? departure,
      scheduledDeparture:departure, scheduledArrival:arrival, arrival, date:startDate, departureEstimated:Boolean(providerDeparture), departureProvenance:providerDeparture?'provider-estimated':delayDerived?'delay-derived':'scheduled',
      delayMinutes:Number.isFinite(live.delayMinutes)?live.delayMinutes:null,
      seatAvailability:'unknown', liveStatus:live.type ?? 'scheduled'
    }];
  });
}
