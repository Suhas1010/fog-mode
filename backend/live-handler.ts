import { InputError } from './engine.js';
import { ProviderError, normalizeStationBoard, validateLiveRequest, normalizeReliability } from './railradar.js';
import { findLiveRescue } from './rescue.js';
import { railRadar, vapid } from './config.js';
import { validatePushSubscription } from './guardian.js';
import { advanceDemo, checkDueWatches, createDemoWatch, createLiveWatch, getWatch, pauseWatch, removeWatch, sendTestPush, setWatchSubscription, visibleWatch } from './watch-store.js';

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
    if(route==='/live/reliability' && method==='POST') {
      const request=validateLiveRequest(body);
      return response(200,normalizeReliability(await (await railRadar()).reliability(request), request));
    }
    if(route==='/live/board' && method==='POST') {
      if(typeof body.station!=='string'||!/^[A-Z0-9]{2,10}$/.test(body.station)) throw new InputError('Enter a valid station code.');
      return response(200,{trains:normalizeStationBoard(await (await railRadar()).stationBoard(body.station))});
    }
    if(route==='/watch' && method==='GET') return response(200,{watch:visibleWatch(await getWatch(owner)),vapidPublicKey:(await vapid()).publicKey});
    if(route==='/watch' && method==='POST') return response(200,{watch:visibleWatch(await createLiveWatch(owner,body))});
    if(route==='/watch' && method==='DELETE') { await removeWatch(owner); return response(200,{watch:null}); }
    if(route==='/watch/pause' && method==='POST') return response(200,{watch:visibleWatch(await pauseWatch(owner,body.paused===true))});
    if(route==='/watch/demo' && method==='POST') return response(200,{watch:visibleWatch(await createDemoWatch(owner,body))});
    if(route==='/watch/demo/advance' && method==='POST') return response(200,{watch:visibleWatch(await advanceDemo(owner,body.scenario))});
    if(route==='/watch/push' && method==='POST') {
      if(body.subscription!==null && !validatePushSubscription(body.subscription)) throw new InputError('This device supplied an unsupported push subscription.');
      return response(200,{watch:visibleWatch(await setWatchSubscription(owner,body.subscription))});
    }
    if(route==='/watch/push/test' && method==='POST') {await sendTestPush(owner);return response(200,{sent:true});}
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
