import { InputError } from './engine.js';
import { ProviderError, TrainNotRunningError, normalizeStationBoard, validateLiveRequest, normalizeReliability, searchQuery, stationSearchQuery, normalizedStationCode, normalizeStationSearch, normalizeTrainSearch, normalizeRailRadarAlternatives, normalizeDirectTrain, validDate } from './railradar.js';
import { findLiveRescue } from './rescue.js';
import { railRadar, vapid, geminiConfig } from './config.js';
import { buildTravelGuide } from './guide.js';
import { validatePushSubscription } from './guardian.js';
import { normalizeDeviceId } from './notification.js';
import { advanceDemo, checkDueWatches, createDemoWatch, createLiveWatch, retryPendingAlerts, pauseWatch, removeWatch, sendTestPush, setWatchSubscription, visibleWatch } from './watch-store.js';

const response=(statusCode,body)=>({statusCode,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify(body)});

export async function handler(event) {
  const owner=process.env.AWS_SAM_LOCAL==='true' ? 'local-passenger' : event.requestContext?.authorizer?.jwt?.claims?.sub;
  if(!owner) return response(401,{error:'Sign in to use Travel Guardian.'});
  const route=event.rawPath??event.path;
  const method=event.requestContext?.http?.method??event.httpMethod;
  let body: Record<string, unknown> = {};
  if(event.body) {
    try {
      const parsed=JSON.parse(event.body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid object');
      body=parsed;
    } catch { return response(400,{error:'Invalid JSON body.'}); }
  }
  try {
    if(route==='/live/rescue' && method==='POST') return response(200,await findLiveRescue(await railRadar(),body));
    if(route==='/live/guide' && method==='POST') return response(200,await buildTravelGuide(await railRadar(),body,await geminiConfig()));
    if(route==='/live/reliability' && method==='POST') {
      const request=validateLiveRequest(body);
      return response(200,normalizeReliability(await (await railRadar()).reliability(request), request));
    }
    if(route==='/live/stations' && method==='POST') {
      const q=stationSearchQuery(body.q);
      return response(200,{stations:normalizeStationSearch(await (await railRadar()).searchStations(q))});
    }
    if(route==='/live/trains' && method==='POST') {
      const q=searchQuery(body.q);
      return response(200,{trains:normalizeTrainSearch(await (await railRadar()).searchTrains(q))});
    }
    if(route==='/live/search' && method==='POST') {
      const origin=normalizedStationCode(body.origin), destination=normalizedStationCode(body.destination);
      if(origin===destination) throw new InputError('Select two different stations.');
      if(!validDate(body.date)) throw new InputError('Select a valid travel date.');
      const byCity=body.byCity===true;
      const result=await (await railRadar()).searchJourney(origin,destination,body.date,byCity);
      const trains=normalizeRailRadarAlternatives(result,body.date,true).filter(train=>byCity || (train.origin===origin && train.destination===destination)).sort((a,b)=>Date.parse(a.scheduledDeparture)-Date.parse(b.scheduledDeparture));
      return response(200,{trains});
    }
    if(route==='/live/train' && method==='POST') {
      if(typeof body.number!=='string' || !/^\d{5,6}$/.test(body.number) || !validDate(body.date)) throw new InputError('Select a valid train number and origin date.');
      const origin=body.origin?normalizedStationCode(body.origin):undefined, destination=body.destination?normalizedStationCode(body.destination):undefined;
      try {
        return response(200,normalizeDirectTrain(await (await railRadar()).liveTrain(body.number,body.date),body.number,body.date,origin,destination));
      } catch (error) {
        if(error instanceof TrainNotRunningError) return response(200,{number:body.number,name:body.number,date:body.date,origin:origin??null,destination:destination??null,source:'RailRadar',status:'not-running',cancelled:false,trackingMode:'none',observedAt:null,retrievedAt:null,stops:[],originStop:null,destinationStop:null,routeVerified:false,nextDates:error.nextDates});
        throw error;
      }
    }
    if(route==='/live/board' && method==='POST') {
      if(typeof body.station!=='string'||!/^[A-Z0-9]{2,10}$/.test(body.station)) throw new InputError('Enter a valid station code.');
      return response(200,{trains:normalizeStationBoard(await (await railRadar()).stationBoard(body.station))});
    }
    const deviceId=route?.startsWith('/watch')?normalizeDeviceId(method==='GET'?event.queryStringParameters?.deviceId:body.deviceId):undefined;
    if(route==='/watch' && method==='GET') return response(200,{watch:visibleWatch(await retryPendingAlerts(owner),deviceId),vapidPublicKey:(await vapid()).publicKey});
    if(route==='/watch' && method==='POST') return response(200,{watch:visibleWatch(await createLiveWatch(owner,body),deviceId)});
    if(route==='/watch' && method==='DELETE') { await removeWatch(owner); return response(200,{watch:null}); }
    if(route==='/watch/pause' && method==='POST') return response(200,{watch:visibleWatch(await pauseWatch(owner,body.paused===true),deviceId)});
    if(route==='/watch/demo' && method==='POST') return response(200,{watch:visibleWatch(await createDemoWatch(owner,body),deviceId)});
    if(route==='/watch/demo/advance' && method==='POST') return response(200,{watch:visibleWatch(await advanceDemo(owner,body.scenario),deviceId)});
    if(route==='/watch/push' && method==='POST') {
      if(body.subscription!==null && !validatePushSubscription(body.subscription)) throw new InputError('This device supplied an unsupported push subscription.');
      return response(200,{watch:visibleWatch(await setWatchSubscription(owner,body.subscription,deviceId),deviceId)});
    }
    if(route==='/watch/push/test' && method==='POST') {
      const {watch,alertId}=await sendTestPush(owner,deviceId);
      const status=watch?.alerts?.find(item=>item.id===alertId)?.deliveryStatus??'pending';
      return response(200,{queued:status!=='pending',deliveryStatus:status,watch:visibleWatch(watch,deviceId)});
    }
    return response(404,{error:'Unknown Travel Guardian route.'});
  } catch(error) {
    if(error instanceof InputError) return response(400,{error:error.message});
    if(error instanceof ProviderError) return response(error.statusCode,{error:error.message});
    if(error.name==='ConditionalCheckFailedException') return response(409,{error:'Your watch changed. Refresh and try again.'});
    console.error('Guardian request failed',error.name);
    return response(503,{error:'Travel Guardian is temporarily unavailable.'});
  }
}

export async function monitor() {
  await checkDueWatches();
}
