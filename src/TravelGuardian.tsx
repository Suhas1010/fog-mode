import {alertPreview} from './alertPreview';
import {sampleJourney,sampleResult,type SampleUpdate} from './sampleJourney';
import JourneyAlert, {type AlertDetail} from './JourneyAlert';
import {useEffect,useState} from 'react';
import {guardianRequest} from './api';
import GuidePlanner,{type RouteSelection,type ProtectedSelection} from './GuidePlanner';
import DirectPlanner,{StationInput,TrainInput} from './JourneyPlanner';
import {authAvailable,finishSignIn,isSignedIn,signIn,signOut} from './auth';

type InstallPrompt = Event & {prompt():Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
type Reliability={incoming:{trainNumber:string;station:string;averageArrivalDelayMinutes:number|null;sampleCount:number|null};onward:{trainNumber:string;station:string;averageDepartureDelayMinutes:number|null;sampleCount:number|null};source:string;note:string};
type Journey={incomingNumber:string;incomingDate:string;onwardNumber:string;onwardDate:string;interchange:string;destination:string;transferMinutes:number;safetyBufferMinutes?:number};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const initial=():Journey=>({incomingNumber:'',incomingDate:today(),onwardNumber:'',onwardDate:today(),interchange:'',destination:'',transferMinutes:10,safetyBufferMinutes:5});
const time=(value:string|null|undefined)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Unknown';
const difference=(later:string|null|undefined,earlier:string|null|undefined)=>later&&earlier&&Number.isFinite(Date.parse(later))&&Number.isFinite(Date.parse(earlier))?Math.floor((Date.parse(later)-Date.parse(earlier))/60000):null;
const deltaText=(minutes:number|null)=>minutes==null?'Unavailable':minutes===0?'On schedule':minutes>0?minutes+' min later than scheduled':Math.abs(minutes)+' min earlier than scheduled';
const deliveryText=(status:string)=>({pending:'Waiting to send',queued:'Queued for delivery',sending:'Sending',sent:'Accepted by push service',subscription_expired:'Not delivered · reconnect device',delivery_unknown:'Delivery could not be confirmed',failed:'Not delivered'}[status]??status.replaceAll('_',' '));
const statusText=(status:string)=>({spare:'Connection reachable',tight:'Tight connection',at_risk:'Connection at risk',uncertain:'Connection uncertain',departed:'Connection departed',cancelled:'Service cancelled',check_departure:'Check departure',unknown:'Awaiting reliable train update'}[status]??status);

const deviceStorageKey='fog-mode-device-id-v1';
function getDeviceId(){
  const create=()=>crypto.randomUUID();
  try{
    const stored=localStorage.getItem(deviceStorageKey);
    if(stored&&/^[a-f0-9-]{36}$/i.test(stored))return stored;
    const id=create();localStorage.setItem(deviceStorageKey,id);return id;
  }catch{return create();}
}
function urlBase64(value:string) {
  const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));
  return Uint8Array.from(binary,character=>character.charCodeAt(0));
}

async function enableDevice(key:string) {
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)) throw new Error('Install Fog Mode on your mobile home screen and use a browser that supports push.');
  if(!key) throw new Error('Notification service is not available yet. Try again later.');
  if(Notification.permission==='denied')throw new Error('Notifications are blocked on this device. On Android, allow notifications in Settings → Apps → Chrome → Notifications, then open Chrome site settings and allow notifications for Fog Mode.');
  const permission=await Notification.requestPermission();
  if(permission!=='granted') throw new Error('Allow notifications when prompted on this device, then try again.');
  const registration=await navigator.serviceWorker.getRegistration('/');
  if(!registration?.active) throw new Error('Reload Fog Mode or reopen it from your home screen, then enable notifications again.');
  const subscription=await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64(key).buffer as ArrayBuffer});
  return subscription.toJSON();
}

export default function TravelGuardian({sample=false}:{sample?:boolean}) {
  const [deviceId]=useState(getDeviceId);
  const [plannerMode,setPlannerMode]=useState<'guide'|'direct'|'connection'>('connection');
  const [directRoute,setDirectRoute]=useState<RouteSelection>();
  const [signedIn,setSignedIn]=useState(isSignedIn);
  const [journey,setJourney]=useState<Journey>(()=>sample?{...sampleJourney}:initial());
  const [walkPreset,setWalkPreset]=useState('normal');
  const [walkMinutes,setWalkMinutes]=useState(10);
  const [safetyBuffer,setSafetyBuffer]=useState(sample?2:5);
  const [result,setResult]=useState<any>(null);
  const [watch,setWatch]=useState<any>(null);
  const [publicKey,setPublicKey]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [sort,setSort]=useState('fastest');
  const [board,setBoard]=useState<any[]>([]);
  const [history,setHistory]=useState<Reliability|null>(null);
  const [installPrompt,setInstallPrompt]=useState<InstallPrompt|null>(null);
  const [installed,setInstalled]=useState(()=>window.matchMedia('(display-mode: standalone)').matches);
  useEffect(()=>{
    const capture=(event:Event)=>{event.preventDefault();setInstallPrompt(event as InstallPrompt);};
    const complete=()=>{setInstalled(true);setInstallPrompt(null);};
    window.addEventListener('beforeinstallprompt',capture);
    window.addEventListener('appinstalled',complete);
    return ()=>{window.removeEventListener('beforeinstallprompt',capture);window.removeEventListener('appinstalled',complete);};
  },[]);

  async function refreshWatch(restore = false) {
    const data=await guardianRequest('/watch?deviceId='+encodeURIComponent(deviceId));
    if(restore&&data.watch&&'Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator){
      try{
        const registration=await navigator.serviceWorker.getRegistration('/');
        const subscription=await registration?.pushManager?.getSubscription();
        if(subscription){
          const updated=await guardianRequest('/watch/push','POST',{deviceId,subscription:subscription.toJSON()});
          data.watch=updated.watch;
        }
      }catch{/* A failed migration leaves the explicit enable button available. */}
    }
    setWatch(data.watch); setPublicKey(data.vapidPublicKey);
    if(data.watch?.mode==='live') {
      if(restore) {setJourney(data.watch.request);setResult(data.watch.result);setWalkPreset('custom');setWalkMinutes(data.watch.request.transferMinutes);setSafetyBuffer(data.watch.request.safetyBufferMinutes??0);}
      else setResult(current=>current&&JSON.stringify(current.request)===JSON.stringify(data.watch.request)?data.watch.result:current);
    }
  }

  useEffect(()=>{finishSignIn().then(setSignedIn).catch(err=>setError(err.message));},[]);
  useEffect(()=>{
    if(sample||!signedIn)return;
    refreshWatch(true).catch(err=>setError(err.message));
    const timer=setInterval(()=>{if(!document.hidden) refreshWatch().catch(()=>{});},60_000);
    return ()=>clearInterval(timer);
  },[signedIn]);

  const [detail,setDetail]=useState<AlertDetail|null>(null);
  useEffect(()=>{
    if(sample||!signedIn || !('serviceWorker' in navigator)) return;
    function showPush(event:MessageEvent) {
      const data=event.data;
      if(data?.type==='journey-alert' && typeof data.title==='string' && typeof data.body==='string')
        setDetail({title:data.title,body:data.body});
    }
    navigator.serviceWorker.addEventListener('message',showPush);
    return ()=>navigator.serviceWorker.removeEventListener('message',showPush);
  },[signedIn]);

  useEffect(()=>{
    const query=new URLSearchParams(location.search);
    if(query.get('watch')!=='1' || !signedIn || !watch) return;
    const selected=watch.alerts?.find(item=>item.id===query.get('alert'));
    if(selected) setDetail({title:(selected.simulated?'Demo · ':'')+selected.title,body:selected.message,summary:selected.summary});
    else document.getElementById('mobile-alerts')?.scrollIntoView({block:'start'});
    window.history.replaceState(null,'','/');
  },[signedIn,watch]);

  const [sampleNotifications,setSampleNotifications]=useState<ServiceWorkerRegistration|null>(null);
  async function startSampleWatch() {
    let registration:ServiceWorkerRegistration|null=null;
    if('Notification' in window && 'serviceWorker' in navigator) {
      try {
        const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
        if(permission==='granted') registration=await navigator.serviceWorker.getRegistration('/')??null;
      } catch { /* The in-app alert is available with any permission setting. */ }
    }
    setSampleNotifications(registration);
    setWatch({mode:'sample',request:result.request,result,alerts:[]});
    setMessage(registration?'Keep the demo open. Your first phone notification is due in 8 seconds.':'Your first in-app alert is due in 8 seconds. Allow device notifications in site settings for a phone notification too.');
  }
  const [sampleUpdate,setSampleUpdate]=useState<SampleUpdate>('on_time');
  useEffect(()=>{
    if(!sample || !watch || detail || sampleUpdate==='recovery') return;
    const timer=window.setTimeout(()=>{
      const next=sampleUpdate==='on_time'?'fog':'recovery';
      const observation=sampleResult(watch.request,next);
      const title='Kanpur Central · '+Math.abs(observation.marginMinutes)+' min '+(observation.marginMinutes<0?'short':'to spare');
      const backup=observation.alternatives[0];
      const body='FM101 from Lucknow arrives at Kanpur Central at '+time(observation.incomingEta)+
        '. FM202 to New Delhi leaves at '+time(observation.onwardDeparture)+
        ' IST. Your transfer needs '+observation.requiredTransferMinutes+' minutes.'+
        (backup?' Backup: '+backup.number+' leaves Kanpur Central for New Delhi at '+time(backup.departure)+' IST. Ticket availability unknown.':'');
      const shortTime=(value:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
      const summary=backup?'Possible backup: '+backup.number+' to New Delhi at '+shortTime(backup.departure)+'.':
        observation.marginMinutes<0?'Check other trains to New Delhi.':'Continue to FM202 for New Delhi.';
      const alert={id:next,title,message:body,summary,createdAt:observation.clock,deliveryStatus:'shown',simulated:true};
      setSampleUpdate(next);
      setResult(observation);
      setWatch({...watch,result:observation,alerts:[alert,...watch.alerts]});
      setDetail({title:'Demo · '+title,body,summary});
      if(sampleNotifications) {
        void sampleNotifications.showNotification('Demo · '+title,{
          body:summary,icon:'/icon-192.png',badge:'/icon-192.png',tag:'sample-'+next,data:{sample:true}
        }).catch(()=>setMessage('The in-app alert is ready. Check notification permissions on this device.'));
      }
    },8000);
    return ()=>window.clearTimeout(timer);
  },[sample,watch,detail,sampleUpdate,sampleNotifications]);

  function update<K extends keyof Journey>(key:K,value:Journey[K]) {setJourney(old=>({...old,[key]:value}));}
  function setTransfer(walk:number,safety:number){setWalkMinutes(walk);setSafetyBuffer(safety);setJourney(previous=>({...previous,transferMinutes:walk,safetyBufferMinutes:safety}));}
  async function action(work:()=>Promise<void>) {
    setError('');setMessage('');setBusy(true);
    try {await work();} catch(err){setError(err instanceof Error?err.message:'Something went wrong.');} finally{setBusy(false);}
  }

  const incomingDelay=difference(result?.incomingEstimatedArrival??result?.incomingEta,result?.incomingScheduledArrival);
  const onwardDelay=difference(result?.onwardEstimatedDeparture,result?.onwardScheduledDeparture);
  const windowMinutes=difference(result?.conservativeDeparture??result?.onwardDeparture,result?.incomingEta);
  const margin=result?.conservativeMarginMinutes===undefined?result?.marginMinutes:result.conservativeMarginMinutes;
  const options=(result?.alternatives??[]).slice().sort((a,b)=>sort==='safest'?b.marginMinutes-a.marginMinutes||Date.parse(a.arrival)-Date.parse(b.arrival):Date.parse(a.arrival)-Date.parse(b.arrival));
  const recommendedEscape=(result?.alternatives??[]).find(option=>option.earlyEscape);
  const historyMean=history?.incoming.averageArrivalDelayMinutes;
  const departureMean=history?.onward.averageDepartureDelayMinutes;
  const historicalMargin=historyMean!=null&&departureMean!=null&&result?.incomingScheduledArrival&&result?.onwardScheduledDeparture?Math.floor((Date.parse(result.onwardScheduledDeparture)-Date.parse(result.incomingScheduledArrival))/60000)+departureMean-historyMean-result.request.transferMinutes-(result.request.safetyBufferMinutes??0):null;
  function startPlanning(){
    if(!signedIn){action(signIn);return;}
    setPlannerMode('connection');
    document.getElementById('journey-planner')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  return <>{(sample||signedIn)&&detail&&<JourneyAlert detail={detail} onDismiss={()=>setDetail(null)}/>}<header className="guardian-header"><div className="brand"><div className="logo" aria-hidden="true">≋</div><div>fog<span>mode.</span><small>INDIAN RAIL TRAVEL</small></div></div><nav className="mode-nav">{!sample&&signedIn&&!import.meta.env.DEV&&<button onClick={signOut}>Sign out</button>}</nav></header>
    <main className="guardian-home">
    <section className="connection-intro">
      <div><h1>Will I catch my next train?</h1><p>Enter your two trains. Fog Mode checks their latest times, calculates how long you have to change, and finds another train if you're at risk of missing your connection.</p></div>
      <div className="tour-entry"><a href={sample?"/":"/?demo=tour"}>{sample?"Exit sample journey":"Try a sample journey"}</a>{!sample&&!signedIn&&<button className="primary-action" disabled={!authAvailable||busy} onClick={startPlanning}>Sign in to check my connection <span aria-hidden="true">→</span></button>}</div>
    </section>
    {error&&<div className="error" role="alert">{error}</div>}{message&&<div className="card success-message" role="status">{message}</div>}
    {!sample&&!signedIn?<><section className="card first-steps"><h2>How it works</h2><ol><li>Choose the first train and the train you are changing to.</li><li>Check your transfer time using the latest running information.</li><li>Turn on mobile alerts to be notified when the connection is at risk.</li></ol><p className="muted">Sign in to check live services and save your private journey.</p></section><section className="card welcome-install"><div className="phone-symbol" aria-hidden="true"><i/></div><div><h2>Get alerts on your phone</h2><p>On Android, open this page in Chrome, tap the three-dot menu and choose Add to Home screen or Install app. Open Fog Mode, sign in, then enable notifications on a protected journey.</p><p className="muted">iPhone: in Safari, tap Share, then Add to Home Screen.</p></div>{installPrompt&&<button className="primary-action" onClick={()=>action(async()=>{await installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null);})}>Install Fog Mode</button>}</section>{!authAvailable&&<p className="muted">Live access requires a configured AWS backend.</p>}</>:<>
    <section id="journey-planner" className="journey-section">
      <nav className="simple-planner-nav" aria-label="Journey tools">{plannerMode==="connection"&&<a className="alert-shortcut" href="#mobile-alerts">My phone alerts ↓</a>}
        {sample?<span>Sample journey · Simulated train updates</span>:plannerMode==='connection'?<details className="find-help"><summary>Need help finding trains?</summary><div><button onClick={()=>setPlannerMode('direct')}>Search direct trains</button><button onClick={()=>setPlannerMode('guide')}>Ask AI Travel Guide</button></div></details>:<><button onClick={()=>setPlannerMode('connection')}>← Back to connection check</button><button className={plannerMode==='direct'?'selected':''} onClick={()=>setPlannerMode('direct')}>Search trains</button><button className={plannerMode==='guide'?'selected':''} onClick={()=>setPlannerMode('guide')}>AI Travel Guide</button></>}
      </nav>
    {plannerMode==='guide'?<GuidePlanner onFindTrains={route=>{setDirectRoute(route);setPlannerMode('direct');}} onProtect={selection=>{if(selection){setJourney({...selection,safetyBufferMinutes:5});setWalkPreset('custom');setWalkMinutes(selection.transferMinutes);setSafetyBuffer(5);setResult(null);setHistory(null);}setPlannerMode('connection');}}/>:plannerMode==='direct'?<DirectPlanner initialRoute={directRoute}/>: <div className="guardian-layout"><section className="card"><h2>Enter your trains</h2><p className="muted">{sample?'Lucknow → Kanpur Central → New Delhi. Check the prefilled connection, then save it to see the alerts.':'Choose train names and where you change. Use the date each train starts from its first station.'}</p>
      <form onSubmit={event=>{event.preventDefault();action(async()=>{if(!journey.incomingNumber||!journey.onwardNumber||!journey.interchange||!journey.destination)throw new Error('Choose both trains and both stations before checking your connection.');setHistory(null);setResult(sample?sampleResult({...journey,safetyBufferMinutes:journey.safetyBufferMinutes??0},'on_time'):await guardianRequest('/live/rescue','POST',journey));if(sample){setSampleUpdate('on_time');setWatch(null);}requestAnimationFrame(()=>document.getElementById('connection-decision')?.focus());});}}>
        <fieldset disabled={sample} className="journey-route-fields"><div className="connection-fields"><TrainInput id="incoming-number" title="First train" value={journey.incomingNumber} onChange={number=>update('incomingNumber',number)}/><div><label htmlFor="incoming-date">First train start date</label><input type="date" id="incoming-date" required value={journey.incomingDate} onChange={e=>update('incomingDate',e.target.value)}/></div></div>
        <div className="connection-fields"><TrainInput id="onward-number" title="Next train" value={journey.onwardNumber} onChange={number=>update('onwardNumber',number)}/><div><label htmlFor="onward-date">Next train start date</label><input type="date" id="onward-date" required value={journey.onwardDate} onChange={e=>update('onwardDate',e.target.value)}/></div></div>
        <div className="connection-fields"><StationInput id="transfer-station" title="Change trains at" value={journey.interchange?{code:journey.interchange,name:sample?'Kanpur Central':journey.interchange}:null} onChange={station=>update('interchange',station?.code??'')}/><StationInput id="destination" title="Final destination" value={journey.destination?{code:journey.destination,name:sample?'New Delhi':journey.destination}:null} onChange={station=>update('destination',station?.code??'')}/></div>
        </fieldset><details className="transfer-profile"><summary>Walking time and extra safety · {journey.transferMinutes+(journey.safetyBufferMinutes??0)} min</summary><div className="transfer-choices">{[{id:'normal',label:'Normal walk',minutes:10},{id:'luggage',label:'With luggage',minutes:15},{id:'family',label:'Family / slower walk',minutes:20},{id:'custom',label:'Custom',minutes:walkMinutes}].map(profile=><button key={profile.id} type="button" aria-pressed={walkPreset===profile.id} className={walkPreset===profile.id?'selected':''} onClick={()=>{setWalkPreset(profile.id);setTransfer(profile.minutes,safetyBuffer);}}>{profile.label}{profile.id!=='custom'&&<small>{profile.minutes} min</small>}</button>)}</div>{walkPreset==='custom'&&<><label htmlFor="transfer">Walking time (minutes)</label><input id="transfer" type="number" min="1" max={60} required value={walkMinutes} onChange={e=>setTransfer(Math.max(1,Math.min(60,Number(e.target.value))),safetyBuffer)}/></>}<label htmlFor="transfer-buffer">Extra safety buffer (minutes)</label><input id="transfer-buffer" type="number" min="0" max={60} required value={safetyBuffer} onChange={e=>setTransfer(walkMinutes,Math.max(0,Math.min(60,Number(e.target.value))))}/><small className="muted">Total time needed: <strong>{journey.transferMinutes+(journey.safetyBufferMinutes??0)} minutes</strong>.</small></details>
        <div className="guardian-actions"><button type="submit" className="primary-action" disabled={busy}>{busy?'Checking…':'Check my connection'}</button>{!sample&&journey.interchange&&<button type="button" className="station-board-link" disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/live/board','POST',{station:journey.interchange});setBoard(data.trains);})}>Browse trains at change station</button>}</div>
      </form>
      {board.length>0&&<div className="board"><h3>Live station board</h3>{board.map(train=><div key={`${train.number}@${train.date}`} className="board-row"><div><strong>{train.number} · {train.name}</strong><small>{train.status} · {time(train.arrival??train.departure)}</small></div><div className="board-buttons"><button disabled={!train.arrival} onClick={()=>{update('incomingNumber',train.number);update('incomingDate',train.date);}}>Incoming</button><button disabled={!train.departure} onClick={()=>{update('onwardNumber',train.number);update('onwardDate',train.date);}}>Onward</button></div></div>)}</div>}
    </section><div className="results">
      {result?<><section id="connection-decision" tabIndex={-1} className={`card answer ${result.status}`}><h2>Can I catch my next train?</h2><div className="status-label">{sample?'Simulated train update':'Latest available train information'}</div><h3>{statusText(result.status)}</h3><p>{["uncertain","unknown","check_departure"].includes(result.status)?"We need a newer train update to confirm how much time you have.":margin==null?'A reliable transfer estimate is unavailable.':`${margin<0?Math.abs(margin)+' minutes short':margin+' minutes left after walking and safety time'}`}</p>
      <div className="guardian-times connection-times"><div><span>First train · {result.incomingName}</span><strong>{time(result.incomingEstimatedArrival??result.incomingEta)}</strong><small>{result.arrivalProvenance==='observed'?'Reported arrival':'Estimated arrival'} · platform {result.incomingPlatform??'unknown'}</small><p>Scheduled {time(result.incomingScheduledArrival)}<br/><b>{deltaText(incomingDelay)}</b></p><small>{result.incomingFresh===false?'Update missing or stale · ':''}Last update {time(result.observedAt)}{result.reportAgeMinutes!=null?' · '+result.reportAgeMinutes+' min old':''}</small></div><div><span>Next train · {result.onwardName}</span><strong>{time(result.onwardEstimatedDeparture??result.onwardDeparture)}</strong><small>{result.onwardEstimatedDeparture?(result.departureProvenance==='observed'?'Reported departure':'Estimated departure'):'Scheduled departure (no live estimate)'} · platform {result.onwardPlatform??'unknown'}</small><p>Scheduled {time(result.onwardScheduledDeparture)}<br/><b>{deltaText(onwardDelay)}</b></p><small>{result.onwardFresh===false?'Update missing or stale · ':''}Last update {time(result.onwardObservedAt)}{result.onwardReportAgeMinutes!=null?' · '+result.onwardReportAgeMinutes+' min old':''}</small></div></div>
      <div className="connection-math"><div><span>Conservative transfer window</span><strong>{windowMinutes==null?'Unknown':windowMinutes+' min'}</strong></div><div><span>Your walk + safety time</span><strong>{result.request.transferMinutes+(result.request.safetyBufferMinutes??0)} min</strong></div><div className={margin<0?'margin-risk':''}><span>{margin<0?'Time you are short':'Time left'}</span><strong>{margin==null?'Unknown':Math.abs(margin)+' min'}</strong></div></div>{result.onwardFresh!==false&&onwardDelay!=null&&onwardDelay>0&&<p className="recovery-summary">The next train is estimated to leave {onwardDelay} minutes later than its schedule. This may give you extra transfer time. Fog Mode only credits a recent confirmed estimate when calculating your transfer window.</p>}
      {['uncertain','unknown','check_departure'].includes(result.status)&&<p className="guardian-wait">An update is missing or stale. Check the official station boards and listen for announcements before changing trains.</p>}<p className="muted">Times and platforms may change. Confirm tickets and the latest station information.</p><button className="primary-action" disabled={busy||(sample&&Boolean(watch))} onClick={()=>action(async()=>{if(sample){await startSampleWatch();return;}const data=await guardianRequest('/watch','POST',{...result.request,deviceId});setWatch(data.watch);setResult(data.watch.result);setMessage('Your journey is saved. Enable mobile notifications below to receive alerts.');document.getElementById('mobile-alerts')?.scrollIntoView({behavior:'smooth'});})}>{sample&&watch?'Watching sample journey':'Save and turn on alerts'}</button></section>
      {result.fogRisk&&<details className="card extra-result"><summary>Fog forecast along your route</summary><div className="answer-top"><h3>Fog outlook</h3><span className={'weather-risk risk-'+result.fogRisk.level}>{result.fogRisk.level==='unknown'?'Unknown':result.fogRisk.level+' risk'}</span></div><p className="muted">Weather forecast near sampled stations and expected passage times. Conditions can change.</p>{result.fogRisk.legs?.map(leg=><div className="fog-leg" key={leg.leg}><strong>{leg.leg==='incoming'?'First train':'Next train'} · {leg.level} forecast risk</strong><small>{leg.sampleCount} sampled station areas</small>{leg.points?.length>0&&<details><summary>View sampled weather</summary>{leg.points.map(point=><div className="fog-point" key={point.station+point.passageTime}><strong>{point.name??point.station}</strong><small>{time(point.passageTime)} IST · {point.timeBasis==='provider-estimate'?'Provider timing estimate':'Scheduled timing'}</small><span>{point.visibilityMeters==null?'Visibility unavailable':point.visibilityMeters>=1000?(point.visibilityMeters/1000).toFixed(1)+' km visibility':Math.round(point.visibilityMeters)+' m visibility'} · {point.fogForecast?'Fog forecast':'No fog signal in forecast'}</span></div>)}</details>}</div>)}<p className="muted">{result.fogRisk.note} <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">Open-Meteo ↗</a></p></details>}<section className="card"><div className="answer-top"><h2>Recovery routes</h2><select aria-label="Sort alternatives" value={sort} onChange={e=>setSort(e.target.value)}><option value="fastest">Fastest arrival</option><option value="safest">Largest transfer buffer</option></select></div>{recommendedEscape&&<div className="recovery-summary"><strong>Early escape decision</strong><p>Decide before reaching <b>{recommendedEscape.stationName}</b> at {time(recommendedEscape.incomingEta)} (estimated arrival). Confirm a valid ticket and station information before getting off.</p>{recommendedEscape.savesOverWaitMinutes>0&&<p>Reach your destination {recommendedEscape.savesOverWaitMinutes} minutes earlier than the best displayed alternative from your planned interchange.</p>}</div>}{options.length?options.map(option=><article className={`rescue-option ${option.earlyEscape?'early-escape':''}`} key={`${option.id}:${option.origin}`}><div className="answer-top"><strong>{option.earlyEscape?'Early escape · '+option.stationName:'Change at '+option.stationName}</strong>{option.savesOverWaitMinutes>0&&<span className="saving">Save {option.savesOverWaitMinutes} min</span>}</div><h3>{option.number} · {option.name}</h3><p>Depart {time(option.departure)} → arrive {time(option.arrival)}</p><p>{option.marginMinutes} min transfer buffer · {option.provisional?'Provisional, verify before alighting':'Provider departure estimate'}. Destination arrival is scheduled.</p>{option.earlyEscape&&<div className="guardian-wait"><strong>Decide before arrival · {time(option.incomingEta)}</strong>Earliest transfer-ready time {time(option.readyAt)}</div>}<small>Seat availability unknown. Confirm boarding and ticket validity.</small></article>):<p className="muted">{result.status==='spare'?'Your planned connection remains reachable.': 'No reachable alternatives found from the available estimates. Check station announcements and ticket availability.'}</p>}{result.warnings?.map(warning=><p className="muted" key={warning}>{warning}</p>)}</section>
      {!sample&&<details className="card extra-result"><summary>Historical delay information</summary><p className="muted">Compare the scheduled connection against historical average delays for both services. This is an illustrative scenario using provider history.</p><button disabled={busy} onClick={()=>action(async()=>{setHistory(await guardianRequest('/live/reliability','POST',result.request));})}>{history?'Refresh historical averages':'Run historical stress test'}</button>{history&&<><div className="guardian-times"><div><span>Incoming average arrival delay</span><strong>{historyMean==null?'Unavailable':historyMean+' min'}</strong><small>{history.incoming.sampleCount==null?'Sample count unavailable':history.incoming.sampleCount+' samples'}</small></div><div><span>Onward average departure delay</span><strong>{departureMean==null?'Unavailable':departureMean+' min'}</strong><small>{history.onward.sampleCount==null?'Sample count unavailable':history.onward.sampleCount+' samples'}</small></div></div>{historicalMargin!=null&&<div className={historicalMargin<0?'guardian-wait':'recovery-summary'}><strong>{historicalMargin<0?Math.abs(historicalMargin)+' min short':historicalMargin+' min buffer'} under average historical delays</strong><p>Estimate based on scheduled times, walking minutes and historical averages.</p></div>}<small className="muted">{history.note}</small></>}</details>}</>:<section className="card empty-guardian"><h2>Your connection result</h2><p>Enter your two trains to see whether there is enough time to change and what else you can take.</p></section>}
      <section className="card" id="mobile-alerts"><div className="alerts-heading"><div className="phone-symbol" aria-hidden="true"><i/></div><div><h2>Your phone alerts</h2><p>Get your train times, transfer margin and an available backup when your connection changes.</p></div></div>
      {watch?.mode==='live'&&<div className="watched-route"><small>Saved journey for alerts</small><strong>{watch.request.incomingNumber} → {watch.request.onwardNumber}</strong><span>Change at {watch.request.interchange} · {watch.request.onwardDate}</span></div>}
      {sample?<p>Saved sample updates appear here and open in this window.</p>:<><p className="phone-tip">Open Fog Mode on the phone you’ll carry. Each device needs its own notification permission.</p><details className="alert-rules"><summary>When will I get an alert?</summary><ul><li>A fresh update indicates your connection may be missed, has departed or been cancelled.</li><li>The margin becomes tight across repeated fresh updates or within 45 minutes of your transfer.</li><li>Live data becomes uncertain near your transfer (within 45 minutes).</li><li>A better early-change option appears during a connection risk episode.</li><li>Two fresh updates show the connection has recovered, or the onward platform changes.</li></ul><small>Updates depend on RailRadar availability and automatic check times. Enable push on your phone to receive alerts.</small></details></>}{watch?<>{!sample&&<><p>{watch.mode==='demo'?'Private simulated watch':watch.activeKey==='active'?'Background monitoring active':'Monitoring paused'}</p>{watch.mode==='live'&&<p className="muted"> {watch.activeKey==='active'&&<>Next check {time(new Date(watch.nextCheckAt*1000).toISOString())}. </>}Latest result: {statusText(watch.result?.status)}.</p>}{watch.mode==='demo'&&<p className='muted'>Scenario result: {statusText(watch.result?.status)}</p>}{watch.lastError&&<p className="muted">{watch.lastError}</p>}<p className="device-status"><strong>{watch.notificationsEnabled?'Alerts enabled on this device':'Alerts are off on this device'}</strong>{typeof watch.registeredDeviceCount==='number'&&<small>{watch.registeredDeviceCount} registered {watch.registeredDeviceCount===1?'device':'devices'} for this watch</small>}</p>
      <p className="muted">{watch.notificationsEnabled?"Send a test to preview your saved journey on this device. Expand the alert in your notification shade to read the details.":"Tap Enable alerts on this device and choose Allow when prompted."}</p><div className="guardian-actions phone-actions">{watch.mode==='live'&&<button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/pause','POST',{paused:watch.activeKey==='active',deviceId});setWatch(data.watch);})}>{watch.activeKey==='active'?'Pause watch':'Resume watch'}</button>}<button className={watch.notificationsEnabled?undefined:"primary-action"} disabled={busy} onClick={()=>action(async()=>{const subscription=await enableDevice(publicKey);const data=await guardianRequest('/watch/push','POST',{deviceId,subscription});setWatch(data.watch);setMessage('Alerts enabled on this device. Use Send test alert to check delivery.');})}>{watch.notificationsEnabled?'Reconnect this device':'Enable alerts on this device'}</button>{watch.notificationsEnabled&&<button className="primary-action" disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/push/test','POST',{deviceId});if(data.watch)setWatch(data.watch);setMessage(deliveryText(data.deliveryStatus)+'. Expand the newest Fog Mode notification on this device to compare it with Alert history.');})}>Send test alert to this device</button>}{watch.notificationsEnabled&&<button disabled={busy} onClick={()=>action(async()=>{const registration=await navigator.serviceWorker?.getRegistration('/');await (await registration?.pushManager.getSubscription())?.unsubscribe();const data=await guardianRequest('/watch/push','POST',{deviceId,subscription:null});setWatch(data.watch);setMessage('Alerts disabled on this device.');})}>Disable alerts on this device</button>}<button disabled={busy} onClick={()=>action(async()=>{await guardianRequest('/watch','DELETE');setWatch(null);})}>Remove watch</button></div>
      {watch.mode==='demo'&&<div className="guardian-actions"><button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo/advance','POST',{scenario:'fog',deviceId});setWatch(data.watch);})}>Simulate delay risk</button><button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo/advance','POST',{scenario:'recovery',deviceId});setWatch(data.watch);})}>Simulate recovery</button></div>}
      </>}{watch.alerts?.length>0&&<div className="alert-history"><h3>Alert history</h3>{!sample&&<button disabled={busy} onClick={()=>action(()=>refreshWatch())}>Refresh delivery status</button>}{watch.alerts.map(alert=><div className="report" key={alert.id}><div><strong>{alert.simulated?'Demo · ':''}{alert.title}</strong><span>{alert.summary??alertPreview(alert.title,alert.message)}</span><button onClick={()=>setDetail({title:(alert.simulated?'Demo · ':'')+alert.title,body:alert.message,summary:alert.summary})}>Read full alert</button></div><div><strong>{time(alert.createdAt)}</strong><span>{deliveryText(alert.deviceDeliveryStatus??alert.deliveryStatus)}</span></div></div>)}</div>}</>:!sample&&<p className="muted">Save a real journey to receive alerts, even when the app is closed. You can also rehearse a simulated delay and test push without travelling.</p>}
      {!sample&&<>{!watch&&<details className="notification-rehearsal"><summary>Test mobile alerts with a practice connection</summary><button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo','POST',{incomingId:'FM101',onwardId:'FM202',transferMinutes:10,safetyBufferMinutes:5,deviceId});setWatch(data.watch);})}>Try a private notification rehearsal</button></details>}<details className="install-note"><summary>{installed?'Fog Mode is installed':'Phone setup and troubleshooting'}</summary><p>Install on your phone, enable notifications and receive alerts even while the app is closed. Android: open this page in Chrome, tap the three-dot menu, choose Add to Home screen or Install app, then open Fog Mode from your home screen. Tap Enable alerts on this device, then Send test alert to this device. For Android, if alerts are blocked, open phone Settings → Apps → Chrome → Notifications and allow notifications, then allow this site's notifications in Chrome. iPhone: use Safari’s Share menu and Add to Home Screen.</p>{installPrompt&&<button onClick={()=>action(async()=>{await installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice.outcome==='accepted')setInstalled(true);setInstallPrompt(null);})}>Install Fog Mode</button>}</details></>}</section>
    </div></div>}</section></>}
    <footer><span>Fog Mode · Winter Hacks 2026</span><span>RailRadar estimates · Confirm tickets and platforms before boarding.</span></footer></main></>;
}
