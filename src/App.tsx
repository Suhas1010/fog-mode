import RecordingDemo from './RecordingDemo';
import React, {useEffect, useState} from 'react';
import fixture from '../data/winter-demo.json';
import {evaluateJourney, evaluationMode} from './api';
import TravelGuardian from './TravelGuardian';

const stations = {LKO:'Lucknow', CNB:'Kanpur Central', NDLS:'New Delhi'};
const defaults = {incomingId:'FM101', onwardId:'FM202', transferMinutes:12};
const scenarios = {on_time:'On time', fog:'Fog delay', stale:'Stale update', recovery:'Recovery', next_day:'Next-day backup'};
const format = (value, day = false) => value ? new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', hour:'2-digit',minute:'2-digit',...(day ? {day:'numeric',month:'short'} : {})}).format(new Date(value)) : '—';
const minutes = value => value === null ? '—' : `${Math.abs(value)} min`;
const storedJourney = () => {try {return {...defaults,...JSON.parse(localStorage.getItem('fog-mode-journey') || '{}')};} catch {return defaults;}};

function headline(result) {
  switch (result.status) {
    case 'spare': return `${result.marginMinutes} minutes to spare`;
    case 'tight': return result.marginMinutes === 0 ? 'Tight · no buffer' : `Tight · ${result.marginMinutes} minutes to spare`;
    case 'at_risk': return `Connection at risk · ${Math.abs(result.marginMinutes)} minutes short`;
    case 'uncertain': return 'Connection uncertain';
    case 'departed': return 'Connection departed';
    case 'cancelled': return 'Service cancelled';
    case 'check_departure': return 'Check departure';
    default: return 'Awaiting a train report';
  }
}

function ServiceSelect({label, services, selected, onChange}) {
  const service = services.find(item => item.id === selected);
  return <div className="leg"><label>{label}<select value={selected} onChange={event=>onChange(event.target.value)}>{services.map(item=><option value={item.id} key={item.id}>{item.id} · {stations[item.origin]} → {stations[item.destination]}</option>)}</select></label>{service && <div className="leg-meta"><span>{format(service.scheduledDeparture,true)} departure</span><span>{format(service.scheduledArrival,true)} arrival</span></div>}</div>;
}

function Replay({onLive}:{onLive:()=>void}) {
  const [journey,setJourney] = useState(storedJourney);
  const [scenario,setScenario] = useState('on_time');
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [retry,setRetry] = useState(0);
  const incomingServices = fixture.services.filter(item=>item.kind==='incoming');
  const incoming = incomingServices.find(item=>item.id===journey.incomingId);
  const onwardServices = fixture.services.filter(item=>item.kind==='onward' && item.origin===incoming?.destination);
  useEffect(()=>{try {localStorage.setItem('fog-mode-journey',JSON.stringify(journey));} catch {}},[journey]);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    setLoading(true); setError('');
    evaluateJourney({...journey,transferMinutes:Number(journey.transferMinutes),scenario},controller.signal).then(value=>{if(active)setResult(value);}).catch(err=>{if(active)setError(err.message);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false; controller.abort();};
  },[journey,scenario,retry]);
  const update=(field,value)=>setJourney(previous=>({...previous,[field]:value}));
  const shown = result && !loading && !error;
  return <>
    <header><div className="brand"><div className="logo" aria-hidden="true">≋</div><div>fog<span>mode.</span><small>CONNECTION PLANNER</small></div></div><nav className="mode-nav"><button onClick={onLive}>Travel Guardian</button><div className="header-label"><span className="dot"/> PUBLIC REPLAY</div></nav></header>
    <main>
      <section className="intro"><p className="eyebrow">WINTER RAIL TRAVEL</p><h1>Make the connection.</h1><p>Know how much time you have between trains, and what to do if your journey changes.</p><div className="demo-notice">Simulated winter timetable · All times IST · No live railway data</div></section>
      <div className="layout">
        <div className="planner">
          <section className="card"><h2>My journey</h2><p className="muted">Choose your trains for the interchange.</p><ServiceSelect label="Incoming train" services={incomingServices} selected={journey.incomingId} onChange={id=>{const next=incomingServices.find(item=>item.id===id);setJourney({...journey,incomingId:id,onwardId:fixture.services.find(item=>item.kind==='onward'&&item.origin===next.destination)?.id});}}/><div className="interchange"><span>↳</span> Change at {stations[incoming?.destination]}</div><ServiceSelect label="Onward train" services={onwardServices} selected={journey.onwardId} onChange={id=>update('onwardId',id)}/><div className="walking"><label htmlFor="walk">Walking time</label><div className="number-input"><input id="walk" type="number" min="1" max="60" step="1" value={journey.transferMinutes} onChange={event=>update('transferMinutes',event.target.value)}/><span>min</span></div></div><p className="muted hint">Platforms are unknown. Your walking time includes getting between platforms.</p></section>

        </div>
        <div className="results" aria-live="polite">
          <section className={`card answer ${shown?result.status:'pending'}`}><div className="answer-top"><h2>Can I make it?</h2><span className="clock">{format(result?.clock,true)} IST</span></div>{loading&&<p role="status">Checking your connection…</p>}{error&&<div className="error" role="alert">{error}<button onClick={()=>setRetry(value=>value+1)}>Retry</button></div>}{result&&<><div className="status-label">{shown ? 'TRANSFER STATUS' : 'LAST RESULT'}</div><h3>{headline(result)}</h3>{result.status==='uncertain'&&<p>Update is {result.reportAgeMinutes} minutes old. Last estimate {result.marginMinutes < 0 ? `left you ${Math.abs(result.marginMinutes)} minutes short` : `gave you ${result.marginMinutes} minutes to spare`}.</p>}<div className="timeline"><div><span>Incoming ETA</span><strong>{format(result.incomingEta)}</strong></div><div className="operator">+</div><div><span>Walk</span><strong>{result.transferMinutes}m</strong></div><div className="operator">=</div><div><span>Next platform</span><strong>{format(result.earliestPlatformArrival,true)}</strong></div></div><div className="departure"><div><span>{result.departureEstimated?'Estimated departure':'Scheduled departure'}</span><strong>{format(result.onwardDeparture,true)}</strong></div><div><span>Transfer margin</span><strong>{result.marginMinutes===null?'—':`${result.marginMinutes>0?'+':''}${result.marginMinutes} min`}</strong></div></div></>}</section>
          <section className="card"><h2>Latest train report</h2>{result&&<><div className="report"><div><strong>{result.incomingId}</strong><span>{result.reason || result.source}</span></div><div><strong>{format(result.observedAt,true)}</strong><span>{result.reportAgeMinutes===null?'No observation':`${minutes(result.reportAgeMinutes)} ago`}</span></div></div><div className="report"><div><strong>{result.onwardId}</strong><span>{result.departureEstimated?'Updated departure':'Scheduled departure'}</span></div><div><strong>{format(result.onwardObservedAt,true)}</strong><span>{result.onwardReportAgeMinutes===null?'No running-status report':`${minutes(result.onwardReportAgeMinutes)} ago`}</span></div></div></>}</section>
          {result&&result.status!=='spare'&&<section className="card backup"><h2>Next usable train</h2>{result.backup?<><div className="backup-name"><strong>{result.backup.serviceId}</strong><span>{result.backup.provisional?'Provisional timetable option':'Scheduled option'}</span></div><h3>{format(result.backup.departure,true)}</h3><p>{stations[result.backup.origin]} → {stations[result.backup.destination]} · {result.backup.additionalWaitMinutes} min after planned departure</p>{result.skipped.map(option=><p key={option.serviceId} className="skipped">Skipped {option.serviceId} ({format(option.departure)}) — {option.reason.toLowerCase()}.</p>)}<p className="muted">Seat availability unknown. Check separately before travelling.</p></>:<p>No later connection in this sample timetable.</p>}</section>}
        </div>
          <section className="card scenarios"><h2>Try a scenario</h2><p className="muted">Each replay uses its own simulated clock.</p><div className="scenario-buttons">{Object.entries(scenarios).map(([key,label])=><button key={key} aria-pressed={scenario===key} className={scenario===key?'selected':''} onClick={()=>setScenario(key)}>{label}</button>)}</div><button className="reset" onClick={()=>{setScenario('on_time');setJourney(defaults);}}>Reset replay</button></section>
      </div>
      <footer>Fog Mode · Winter Hacks 2026 <span>{evaluationMode} · Independent simulated replay</span></footer>
    </main>
  </>;
}

export default function App() {
  const [live,setLive]=useState(!new URLSearchParams(location.search).has('demo'));
  if(new URLSearchParams(location.search).get('demo')==='tour') return <RecordingDemo/>;
  return live?<TravelGuardian onReplay={()=>setLive(false)}/>:<Replay onLive={()=>{history.replaceState(null,'','/');setLive(true);}}/>;
}
