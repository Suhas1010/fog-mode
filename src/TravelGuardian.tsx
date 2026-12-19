import {useEffect,useState} from 'react';
import {guardianRequest} from './api';
import GuidePlanner,{type RouteSelection,type ProtectedSelection} from './GuidePlanner';
import DirectPlanner,{StationInput,TrainInput} from './JourneyPlanner';
import {authAvailable,finishSignIn,isSignedIn,signIn,signOut} from './auth';

type InstallPrompt = Event & {prompt():Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
type Reliability={incoming:{trainNumber:string;station:string;averageArrivalDelayMinutes:number|null;sampleCount:number|null};onward:{trainNumber:string;station:string;averageDepartureDelayMinutes:number|null;sampleCount:number|null};source:string;note:string};
type Journey={incomingNumber:string;incomingDate:string;onwardNumber:string;onwardDate:string;interchange:string;destination:string;transferMinutes:number};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const initial=():Journey=>({incomingNumber:'',incomingDate:today(),onwardNumber:'',onwardDate:today(),interchange:'CNB',destination:'NDLS',transferMinutes:12});
const time=(value:string|null|undefined)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Unknown';
const statusText=(status:string)=>({spare:'Connection reachable',tight:'Tight connection',at_risk:'Connection at risk',uncertain:'Connection uncertain',departed:'Connection departed',cancelled:'Service cancelled',check_departure:'Check departure',unknown:'Awaiting reliable train update'}[status]??status);

function urlBase64(value:string) {
  const binary=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));
  return Uint8Array.from(binary,character=>character.charCodeAt(0));
}

async function enableDevice(key:string) {
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)) throw new Error('Install Fog Mode on your mobile home screen and use a browser that supports push.');
  if(!key) throw new Error('Notification service is not available yet. Try again later.');
  const registration=await navigator.serviceWorker.getRegistration('/');
  if(!registration?.active) throw new Error('Reload the installed app before enabling notifications.');
  const permission=await Notification.requestPermission();
  if(permission!=='granted') throw new Error('Notification permission is required.');
  const subscription=await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64(key).buffer as ArrayBuffer});
  return subscription.toJSON();
}

export default function TravelGuardian({onReplay}:{onReplay:()=>void}) {
  const [plannerMode,setPlannerMode]=useState<'guide'|'direct'|'connection'>(()=>new URLSearchParams(location.search).has('watch')?'connection':'guide');
  const [directRoute,setDirectRoute]=useState<RouteSelection>();
  const [signedIn,setSignedIn]=useState(isSignedIn);
  const [journey,setJourney]=useState<Journey>(initial);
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
    const data=await guardianRequest('/watch');
    setWatch(data.watch); setPublicKey(data.vapidPublicKey);
    if(data.watch?.mode==='live') {
      if(restore) {setJourney(data.watch.request);setResult(data.watch.result);}
      else setResult(current=>current&&JSON.stringify(current.request)===JSON.stringify(data.watch.request)?data.watch.result:current);
    }
  }

  useEffect(()=>{finishSignIn().then(setSignedIn).catch(err=>setError(err.message));},[]);
  useEffect(()=>{
    if(!signedIn)return;
    refreshWatch(true).catch(err=>setError(err.message));
    const timer=setInterval(()=>{if(!document.hidden) refreshWatch().catch(()=>{});},60_000);
    return ()=>clearInterval(timer);
  },[signedIn]);

  function update<K extends keyof Journey>(key:K,value:Journey[K]) {setJourney(old=>({...old,[key]:value}));}
  async function action(work:()=>Promise<void>) {
    setError('');setMessage('');setBusy(true);
    try {await work();} catch(err){setError(err instanceof Error?err.message:'Something went wrong.');} finally{setBusy(false);}
  }

  const options=(result?.alternatives??[]).slice().sort((a,b)=>sort==='safest'?b.marginMinutes-a.marginMinutes||Date.parse(a.arrival)-Date.parse(b.arrival):Date.parse(a.arrival)-Date.parse(b.arrival));
  const recommendedEscape=(result?.alternatives??[]).find(option=>option.earlyEscape);
  const historyMean=history?.incoming.averageArrivalDelayMinutes;
  const departureMean=history?.onward.averageDepartureDelayMinutes;
  const historicalMargin=historyMean!=null&&departureMean!=null&&result?.incomingScheduledArrival&&result?.onwardScheduledDeparture?Math.floor((Date.parse(result.onwardScheduledDeparture)-Date.parse(result.incomingScheduledArrival))/60000)+departureMean-historyMean-result.request.transferMinutes:null;
  function startPlanning(){
    if(!signedIn){action(signIn);return;}
    setPlannerMode('guide');
    document.getElementById('journey-planner')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  return <><header className="guardian-header"><div className="brand"><div className="logo" aria-hidden="true">≋</div><div>fog<span>mode.</span><small>INDIAN RAIL TRAVEL</small></div></div><nav className="mode-nav"><button onClick={onReplay}>Try demo</button>{signedIn&&!import.meta.env.DEV&&<button onClick={signOut}>Sign out</button>}</nav></header>
    <main className="guardian-home">
    <section className={'welcome-hero '+(signedIn?'welcome-compact':'')}>
      <div className="hero-copy"><p className="hero-kicker"><span className="live-dot"/> Real train information from RailRadar</p>
      <h1>A better plan when your train is late.</h1>
      <p className="hero-description">Winter fog can disrupt an entire rail journey. Find trains, check live updates and discover another way to reach your destination if you might miss a connection.</p>
      <div className="hero-actions"><button className="hero-primary" disabled={!signedIn&&!authAvailable} onClick={startPlanning}>{signedIn?'Get my travel plan':'Plan my trip · Sign in'} <span aria-hidden="true">→</span></button><button className="hero-secondary" onClick={onReplay}>Try the demo</button></div>
      </div>
      <div className="hero-rail" aria-label="How a late connection can affect your journey">
        <div className="rail-heading"><span className="rail-tag">EXAMPLE JOURNEY</span><span className="rail-alert">● Delay risk</span></div>
        <div className="rail-map"><div className="rail-node"><i/><div><strong>Start your journey</strong><span>First train running late</span></div></div><div className="rail-node warn"><i/><div><strong>Change trains</strong><span>Connection may be missed</span></div></div><div className="rail-node alternate"><i/><div><strong>Find a new route</strong><span>Check earlier stops and other trains</span></div></div></div>
        <div className="rail-message"><span aria-hidden="true">↗</span><div><strong>Get a recovery plan</strong><small>Compare choices before you change trains.</small></div></div>
      </div>
    </section>
    {error&&<div className="error" role="alert">{error}</div>}{message&&<div className="card success-message" role="status">{message}</div>}
    {!signedIn?<><section className="how-section"><h2>How Fog Mode helps</h2><div className="how-grid">
      <article><span aria-hidden="true" className="how-icon">↔</span><h3>Choose your route</h3><p>Enter your starting city, destination and travel date to find services.</p></article>
      <article><span aria-hidden="true" className="how-icon">◉</span><h3>Check your train</h3><p>See departure times, your boarding station and the latest train status.</p></article>
      <article><span aria-hidden="true" className="how-icon">⇄</span><h3>Protect a connection</h3><p>Add both trains, compare recovery routes and receive mobile alerts.</p></article>
    </div></section>
    <section className="card welcome-install"><div className="phone-symbol" aria-hidden="true"><i/></div><div><h2>Take Fog Mode with you</h2><p>Get connection alerts on your phone, even while the app is closed.</p><p className="muted"><strong>Android</strong> · Open in Chrome, tap the three-dot menu and choose Add to Home screen or Install app. Open Fog Mode from your home screen, sign in and enable notifications on a protected journey.</p><p className="muted"><strong>iPhone</strong> · In Safari, tap Share, then Add to Home Screen.</p></div>{installPrompt&&<button className="primary-action" onClick={()=>action(async()=>{await installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null);})}>Install Fog Mode</button>}</section>
    {!authAvailable&&<p className="muted">Live access requires a configured AWS backend.</p>}</>:<>
    <section id="journey-planner" className="journey-section">
      <div className="planner-title"><div><h2>Plan your journey</h2><p>Ask your guide or use one of the train tools.</p></div><span className="source-pill"><span className="live-dot"/> Railway information · IST</span></div>
      <nav className="planner-tabs guide-tabs" aria-label="Journey type">
        <button className={plannerMode==='guide'?'selected':''} aria-pressed={plannerMode==='guide'} onClick={()=>setPlannerMode('guide')}><span className="tab-icon" aria-hidden="true">✦</span><span><strong>AI Travel Guide</strong><small>Get a complete journey plan</small></span></button>
        <button className={plannerMode==='direct'?'selected':''} aria-pressed={plannerMode==='direct'} onClick={()=>setPlannerMode('direct')}><span className="tab-icon" aria-hidden="true">↗</span><span><strong>Direct train</strong><small>Find a train from A to B</small></span></button>
        <button className={plannerMode==='connection'?'selected':''} aria-pressed={plannerMode==='connection'} onClick={()=>setPlannerMode('connection')}><span className="tab-icon" aria-hidden="true">⇄</span><span><strong>Connecting journey</strong><small>Change trains along the way</small></span></button>
      </nav>
    {plannerMode==='guide'?<GuidePlanner onFindTrains={route=>{setDirectRoute(route);setPlannerMode('direct');}} onProtect={selection=>{if(selection){setJourney(selection);setResult(null);setHistory(null);}setPlannerMode('connection');}}/>:plannerMode==='direct'?<DirectPlanner initialRoute={directRoute}/>: <div className="guardian-layout"><section className="card"><h2>Your connecting journey</h2><p className="muted">Choose your two trains by name or number, then enter where you change and your final destination. For each train, select the date it started at its first station.</p>
      <form onSubmit={event=>{event.preventDefault();action(async()=>{if(!journey.incomingNumber||!journey.onwardNumber||!journey.interchange||!journey.destination)throw new Error('Choose both trains and both stations before checking your connection.');setHistory(null);setResult(await guardianRequest('/live/rescue','POST',journey));});}}>
        <div className="connection-fields"><TrainInput id="incoming-number" title="Incoming train" value={journey.incomingNumber} onChange={number=>update('incomingNumber',number)}/><div><label htmlFor="incoming-date">Incoming train start date</label><input type="date" id="incoming-date" required value={journey.incomingDate} onChange={e=>update('incomingDate',e.target.value)}/></div></div>
        <div className="connection-fields"><TrainInput id="onward-number" title="Onward train" value={journey.onwardNumber} onChange={number=>update('onwardNumber',number)}/><div><label htmlFor="onward-date">Onward train start date</label><input type="date" id="onward-date" required value={journey.onwardDate} onChange={e=>update('onwardDate',e.target.value)}/></div></div>
        <div className="connection-fields"><StationInput id="transfer-station" title="Change trains at" value={journey.interchange?{code:journey.interchange,name:journey.interchange}:null} onChange={station=>update('interchange',station?.code??'')}/><StationInput id="destination" title="Final destination" value={journey.destination?{code:journey.destination,name:journey.destination}:null} onChange={station=>update('destination',station?.code??'')}/></div>
        <label htmlFor="transfer">Walking minutes</label><input id="transfer" type="number" min="1" max="60" required value={journey.transferMinutes} onChange={e=>update('transferMinutes',Number(e.target.value))}/>
        <div className="guardian-actions"><button type="submit" className="primary-action" disabled={busy}>{busy?'Checking…':'Find recovery options'}</button><button type="button" disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/live/board','POST',{station:journey.interchange});setBoard(data.trains);})}>Find trains at interchange</button></div>
      </form>
      {board.length>0&&<div className="board"><h3>Live station board</h3>{board.map(train=><div key={`${train.number}@${train.date}`} className="board-row"><div><strong>{train.number} · {train.name}</strong><small>{train.status} · {time(train.arrival??train.departure)}</small></div><div className="board-buttons"><button disabled={!train.arrival} onClick={()=>{update('incomingNumber',train.number);update('incomingDate',train.date);}}>Incoming</button><button disabled={!train.departure} onClick={()=>{update('onwardNumber',train.number);update('onwardDate',train.date);}}>Onward</button></div></div>)}</div>}
    </section><div className="results">
      {result?<><section className={`card answer ${result.status}`}><h2>Connection outlook</h2><div className="status-label">LIVE RAILRADAR ESTIMATE</div><h3>{statusText(result.status)}</h3><p>{result.marginMinutes===null?'A reliable arrival estimate is unavailable.':`${result.marginMinutes<0?Math.abs(result.marginMinutes)+' minutes short':result.marginMinutes+' minutes of buffer'}`}</p><div className="guardian-times"><div><span>{result.incomingName}</span><strong>{time(result.incomingEta)}</strong><small>Arrival · platform {result.incomingPlatform??'unknown'}</small></div><div><span>{result.onwardName}</span><strong>{time(result.onwardDeparture)}</strong><small>Departure · platform {result.onwardPlatform??'unknown'}</small></div></div><p className="muted">Observed {time(result.observedAt)} · {result.arrivalProvenance??'unknown'} arrival estimate</p><button className="primary-action" disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch','POST',result.request);setWatch(data.watch);setResult(data.watch.result);setMessage('Travel Guardian is monitoring your journey.');})}>Protect this journey</button></section>
      <section className="card"><div className="answer-top"><h2>Recovery routes</h2><select aria-label="Sort alternatives" value={sort} onChange={e=>setSort(e.target.value)}><option value="fastest">Fastest arrival</option><option value="safest">Largest transfer buffer</option></select></div>{recommendedEscape&&<div className="recovery-summary"><strong>Early escape decision</strong><p>Decide before reaching <b>{recommendedEscape.stationName}</b> at {time(recommendedEscape.incomingEta)} (estimated arrival). Confirm a valid ticket and station information before getting off.</p>{recommendedEscape.savesOverWaitMinutes>0&&<p>Reach your destination {recommendedEscape.savesOverWaitMinutes} minutes earlier than the best displayed alternative from your planned interchange.</p>}</div>}{options.length?options.map(option=><article className={`rescue-option ${option.earlyEscape?'early-escape':''}`} key={`${option.id}:${option.origin}`}><div className="answer-top"><strong>{option.earlyEscape?'Early escape · '+option.stationName:'Change at '+option.stationName}</strong>{option.savesOverWaitMinutes>0&&<span className="saving">Save {option.savesOverWaitMinutes} min</span>}</div><h3>{option.number} · {option.name}</h3><p>Depart {time(option.departure)} → arrive {time(option.arrival)}</p><p>{option.marginMinutes} min transfer buffer · {option.provisional?'Provisional, verify before alighting':'Provider departure estimate'}. Destination arrival is scheduled.</p>{option.earlyEscape&&<div className="guardian-wait"><strong>Decide before arrival · {time(option.incomingEta)}</strong>Earliest transfer-ready time {time(option.readyAt)}</div>}<small>Seat availability unknown. Confirm boarding and ticket validity.</small></article>):<p className="muted">{result.status==='spare'?'Your planned connection remains reachable.': 'No reachable alternatives found from the available estimates. Check station announcements and ticket availability.'}</p>}{result.warnings?.map(warning=><p className="muted" key={warning}>{warning}</p>)}</section>
      <section className="card"><h2>Historical delay stress test</h2><p className="muted">Compare the scheduled connection against historical average delays for both services. This is an illustrative scenario using provider history.</p><button disabled={busy} onClick={()=>action(async()=>{setHistory(await guardianRequest('/live/reliability','POST',result.request));})}>{history?'Refresh historical averages':'Run historical stress test'}</button>{history&&<><div className="guardian-times"><div><span>Incoming average arrival delay</span><strong>{historyMean==null?'Unavailable':historyMean+' min'}</strong><small>{history.incoming.sampleCount==null?'Sample count unavailable':history.incoming.sampleCount+' samples'}</small></div><div><span>Onward average departure delay</span><strong>{departureMean==null?'Unavailable':departureMean+' min'}</strong><small>{history.onward.sampleCount==null?'Sample count unavailable':history.onward.sampleCount+' samples'}</small></div></div>{historicalMargin!=null&&<div className={historicalMargin<0?'guardian-wait':'recovery-summary'}><strong>{historicalMargin<0?Math.abs(historicalMargin)+' min short':historicalMargin+' min buffer'} under average historical delays</strong><p>Estimate based on scheduled times, walking minutes and historical averages.</p></div>}<small className="muted">{history.note}</small></>}</section></>:<section className="card empty-guardian"><h2>Your recovery plan</h2><p>Enter a dated connection to compare the original journey with reachable alternative trains at upcoming stops.</p></section>}
      <section className="card"><h2>Travel Guardian</h2>{watch?<><p>{watch.mode==='demo'?'Private simulated watch':watch.activeKey==='active'?'Background monitoring active':'Monitoring paused'}</p>{watch.mode==='live'&&<p className="muted"> {watch.activeKey==='active'&&<>Next check {time(new Date(watch.nextCheckAt*1000).toISOString())}. </>}Latest result: {statusText(watch.result?.status)}.</p>}{watch.mode==='demo'&&<p className='muted'>Scenario result: {statusText(watch.result?.status)}</p>}{watch.lastError&&<p className="muted">{watch.lastError}</p>}
      <div className="guardian-actions">{watch.mode==='live'&&<button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/pause','POST',{paused:watch.activeKey==='active'});setWatch(data.watch);})}>{watch.activeKey==='active'?'Pause watch':'Resume watch'}</button>}<button disabled={busy} onClick={()=>action(async()=>{const subscription=await enableDevice(publicKey);const data=await guardianRequest('/watch/push','POST',{subscription});setWatch(data.watch);setMessage('Mobile notifications enabled.');})}>{watch.notificationsEnabled?'Connect this device':'Enable mobile notifications'}</button>{watch.notificationsEnabled&&<button disabled={busy} onClick={()=>action(async()=>{await guardianRequest('/watch/push/test','POST',{});setMessage('Test notification sent to your connected device.');})}>Send test alert</button>}{watch.notificationsEnabled&&<button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/push','POST',{subscription:null});setWatch(data.watch);const registration=await navigator.serviceWorker?.getRegistration('/');await (await registration?.pushManager.getSubscription())?.unsubscribe();setMessage('Mobile alerts disabled.');})}>Disable mobile alerts</button>}<button disabled={busy} onClick={()=>action(async()=>{await guardianRequest('/watch','DELETE');setWatch(null);})}>Remove watch</button></div>
      {watch.mode==='demo'&&<div className="guardian-actions"><button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo/advance','POST',{scenario:'fog'});setWatch(data.watch);})}>Simulate fog risk</button><button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo/advance','POST',{scenario:'recovery'});setWatch(data.watch);})}>Simulate recovery</button></div>}
      {watch.alerts?.length>0&&<div className="alert-history"><h3>Alert history</h3>{watch.alerts.map(alert=><div className="report" key={alert.id}><div><strong>{alert.simulated?'Demo · ':''}{alert.title}</strong><span>{alert.message}</span></div><div><strong>{time(alert.createdAt)}</strong><span>{alert.deliveryStatus.replaceAll('_',' ')}</span></div></div>)}</div>}</>:<p className="muted">Save a real journey to receive alerts, even when the app is closed.</p>}
      {!watch&&<button disabled={busy} onClick={()=>action(async()=>{const data=await guardianRequest('/watch/demo','POST',{incomingId:'FM101',onwardId:'FM202',transferMinutes:12});setWatch(data.watch);})}>Create private notification rehearsal</button>}<div className="install-note"><strong>{installed?'Fog Mode is installed':'Take Fog Mode with you'}</strong><p>Install on your phone, enable notifications and receive alerts even while the app is closed. Android: open this page in Chrome, tap the three-dot menu, choose Add to Home screen or Install app, then open Fog Mode from your home screen. Enable mobile notifications above. iPhone: use Safari’s Share menu and Add to Home Screen.</p>{installPrompt&&<button onClick={()=>action(async()=>{await installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice.outcome==='accepted')setInstalled(true);setInstallPrompt(null);})}>Install Fog Mode</button>}</div></section>
    </div></div>}</section></>}
    <footer><span>Fog Mode · Winter Hacks 2026</span><span>RailRadar estimates · Confirm tickets and platforms before boarding.</span></footer></main></>;
}
