import {useEffect,useState} from 'react';
import {guardianRequest} from './api';

export type Station={code:string;name:string;city?:string};
type TrainChoice={number:string;name:string;sourceName?:string;destinationName?:string};
type SearchTrain={number:string;name:string;origin:string;originName:string;destination:string;destinationName:string;date:string;scheduledDeparture:string|null;scheduledArrival:string|null;departure:string|null;arrival:string|null;departureProvenance:string;liveStatus:string;delayMinutes:number|null};
type Stop={sequence:number;code:string;name:string;status:string;scheduledArrival:string|null;scheduledDeparture:string|null;arrival:string|null;departure:string|null;provenance:string;platform:string|null;cancelled?:boolean};
type TrainRun={number:string;name:string;date:string;observedAt:string|null;trackingMode:string;cancelled:boolean;status?:string;routeVerified?:boolean;nextDates?:string[];stops:Stop[];originStop:Stop|null;destinationStop:Stop|null};

const known:Station[]=[
  {code:'NDLS',name:'New Delhi',city:'Delhi'},{code:'PNBE',name:'Patna Junction',city:'Patna'},
  {code:'LKO',name:'Lucknow Charbagh',city:'Lucknow'},{code:'PRYJ',name:'Prayagraj Junction',city:'Prayagraj'},
  {code:'AII',name:'Ajmer Junction',city:'Ajmer'},{code:'ASR',name:'Amritsar Junction',city:'Amritsar'},
  {code:'SBC',name:'KSR Bengaluru',city:'Bengaluru'},{code:'KLBG',name:'Kalaburagi Junction',city:'Kalaburagi'},
  {code:'CNB',name:'Kanpur Central',city:'Kanpur'}
];
const label=(station:Station)=>station.name+' ('+station.code+')';
function matchKnown(q:string){
  const text=q.toLowerCase().replace(/bangalore/g,'bengaluru').replace(/gulbarga/g,'kalaburagi').replace(/allahabad/g,'prayagraj');
  return known.filter(s=>(s.code+' '+s.name+' '+s.city).toLowerCase().includes(text));
}
export function StationInput({id,title,value,onChange}:{id:string;title:string;value:Station|null;onChange:(value:Station|null)=>void}){
  const [text,setText]=useState(value?label(value):'');
  const [choices,setChoices]=useState<Station[]>([]);
  const [open,setOpen]=useState(false);
  const [loading,setLoading]=useState(false);
  useEffect(()=>{if(value){const station=known.find(s=>s.code===value.code);setText(previous=>previous.endsWith(' ('+value.code+')')?previous:label(station??value));setOpen(false);}},[value?.code,value?.name]);
  useEffect(()=>{
    if(!open||text.trim().length<2||text===label(value??{code:'',name:''})) return;
    let active=true;
    const local=matchKnown(text);
    setChoices(local);setLoading(true);
    const timer=setTimeout(async()=>{
      try {
        const data=await guardianRequest('/live/stations','POST',{q:text.trim()});
        if(active) setChoices([...new Map([...local,...data.stations].map(s=>[s.code,s])).values()]);
      }catch{ /* Keep the local station suggestions available. */ }
      finally{if(active)setLoading(false);}
    },450);
    return ()=>{active=false;clearTimeout(timer);};
  },[text,open]);
  const choose=(station:Station)=>{onChange(station);setText(label(station));setOpen(false);};
  return <div className="lookup" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
    <label htmlFor={id}>{title}</label>
    <input id={id} autoComplete="off" placeholder="City or station name" value={text} onFocus={()=>{if(!value)setOpen(true);}} onChange={e=>{setText(e.target.value);onChange(null);setOpen(true);}} aria-expanded={open&&text.length>=2} aria-controls={id+'-choices'}/>
    {open&&text.trim().length>=2&&<div className="lookup-list" id={id+'-choices'}>{choices.map(s=><button key={s.code} type="button" onMouseDown={event=>event.preventDefault()} onClick={()=>choose(s)}><strong>{s.name}</strong><span>{s.code}{s.city?' · '+s.city:''}</span></button>)}{loading&&<p>Searching stations…</p>}{!loading&&!choices.length&&<p>No matching station. Try another name or code.</p>}</div>}
  </div>;
}

export function TrainInput({id,title,value,onChange}:{id:string;title:string;value:string;onChange:(number:string)=>void}){
  const [text,setText]=useState(value);
  const [choice,setChoice]=useState<TrainChoice|null>(null);
  const [matches,setMatches]=useState<TrainChoice[]>([]);
  const [loading,setLoading]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{if(value&&value!==choice?.number)setText(value);},[value]);
  useEffect(()=>{
    if(!open||text.trim().length<3)return;
    let active=true;setMatches([]);setLoading(true);
    const timer=setTimeout(async()=>{
      try{const data=await guardianRequest('/live/trains','POST',{q:text.trim()});if(active)setMatches(data.trains??[]);}
      catch{if(active)setMatches([]);}finally{if(active)setLoading(false);}
    },450);
    return ()=>{active=false;clearTimeout(timer);};
  },[text,open]);
  return <div className="lookup" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}><label htmlFor={id}>{title}</label><input id={id} autoComplete="off" placeholder="Train name or number" value={text} onChange={e=>{setChoice(null);setText(e.target.value);onChange(/^\d{5,6}$/.test(e.target.value)?e.target.value:'');setOpen(true);}} aria-expanded={open&&text.length>=3} aria-controls={id+'-choices'}/>{open&&text.length>=3&&<div id={id+'-choices'} className="lookup-list">{matches.map(train=><button type="button" key={train.number} onMouseDown={e=>e.preventDefault()} onClick={()=>{setChoice(train);setText(train.name+' ('+train.number+')');onChange(train.number);setOpen(false);}}><strong>{train.number} · {train.name}</strong><span>{train.sourceName} → {train.destinationName}</span></button>)}{loading?<p>Searching trains…</p>:!matches.length&&<p>{value?'Enter this train number or try its name.':'No matching trains.'}</p>}</div>}</div>;
}

const corridors=[
  {origin:'NDLS',destination:'PNBE',title:'Delhi → Patna',source:'https://timesofindia.indiatimes.com/city/patna/dense-fog-throws-rail-services-off-track-on-delhi-patna-route/amp_articleshow/126077099.cms'},
  {origin:'NDLS',destination:'LKO',title:'Delhi → Lucknow',source:'https://timesofindia.indiatimes.com/city/delhi/dense-fog-in-city-sends-train-travel-haywire/amp_articleshow/126063187.cms'},
  {origin:'PRYJ',destination:'NDLS',title:'Prayagraj → Delhi',source:'https://www.hindustantimes.com/cities/lucknow-news/dense-fog-hits-rail-traffic-prayagraj-pax-face-long-delays-101765910808533.html'},
  {origin:'AII',destination:'ASR',title:'Ajmer → Amritsar',source:'https://timesofindia.indiatimes.com/city/jaipur/winter-fog-disrupts-rail-travel-cancellations-impact-golden-temple-pilgrims-kolkata-passengers/articleshow/135031451.cms?frm=save_for_later_amp'}
];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const time=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Unavailable';
const plain=(value:string)=>value?.replaceAll('_',' ').replaceAll('-',' ')??'unknown';
const isInactive=(train:SearchTrain)=>['cancelled','not-running'].includes(train.liveStatus);
const serviceLabel=(status:string)=>({
  upcoming:'Upcoming departure',departed:'Already departed',scheduled:'Scheduled',
  cancelled:'Cancelled', 'not-running':'Does not run on date',running:'Running',
  'in-transit':'In transit',arrived:'Arrived'
}[status]??plain(status));


export default function DirectPlanner({initialRoute}:{initialRoute?:{origin:Station;destination:Station;date:string;byCity:boolean}}={}){
  const [origin,setOrigin]=useState<Station|null>(initialRoute?.origin??known[0]);
  const [destination,setDestination]=useState<Station|null>(initialRoute?.destination??known[1]);
  const [date,setDate]=useState(initialRoute?.date??today());
  const [city,setCity]=useState(initialRoute?.byCity??true);
  const [trains,setTrains]=useState<SearchTrain[]|null>(null);
  const [run,setRun]=useState<TrainRun|null>(null);
  const [selected,setSelected]=useState<SearchTrain|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [searched,setSearched]=useState('');
  async function search(){
    if(!origin||!destination){setError('Choose both stations from the suggestions.');return;}
    if(origin.code===destination.code){setError('Choose a different destination.');return;}
    setError('');setBusy(true);setTrains(null);setRun(null);setSelected(null);
    try{
      const data=await guardianRequest('/live/search','POST',{origin:origin.code,destination:destination.code,date,byCity:city});
      setTrains(data.trains??[]);setSearched((origin.city??origin.name)+' → '+(destination.city??destination.name)+' · '+date);
    }catch(err){setError(err instanceof Error?err.message:'Train search failed.');}finally{setBusy(false);}
  }
  async function status(train:SearchTrain){
    setError('');setBusy(true);setRun(null);setSelected(train);
    try{setRun(await guardianRequest('/live/train','POST',{number:train.number,date:train.date,origin:train.origin,destination:train.destination}));}
    catch(err){setError(err instanceof Error?err.message:'Train status is unavailable.');}finally{setBusy(false);}
  }
  const operating=trains?.filter(train=>!isInactive(train))??[];
  const inactive=trains?.filter(isInactive)??[];
  function renderTrain(train:SearchTrain){
    const unavailable=isInactive(train);
    return <article className={'train-card '+(unavailable?'inactive-train':'')} key={train.number+train.date+train.origin+train.destination}>
      <div className="answer-top"><div><h3>{train.name}</h3><p className="muted">#{train.number}</p></div><span className={'train-status '+(unavailable?'status-inactive':'')}>{serviceLabel(train.liveStatus)}</span></div>
      <div className="train-route"><div><strong>{time(train.scheduledDeparture??train.departure)}</strong><span>{train.originName??train.origin} ({train.origin})</span><small>Scheduled departure</small></div><span aria-hidden="true">→</span><div><strong>{time(train.scheduledArrival??train.arrival)}</strong><span>{train.destinationName??train.destination} ({train.destination})</span><small>Scheduled arrival</small></div></div>
      {!unavailable&&train.departureProvenance!=='scheduled'&&<p>Latest departure estimate {time(train.departure)}{train.delayMinutes!=null?' · '+train.delayMinutes+' min delay':''}</p>}
      {train.liveStatus==='not-running'?<p className="muted">This service follows a different operating schedule. Try another travel date.</p>:<>
        {train.liveStatus==='cancelled'&&<p className="cancelled-note">RailRadar reports this service as cancelled. Choose another train and confirm with railway announcements.</p>}
        <button type="button" disabled={busy} onClick={()=>status(train)}>{busy&&selected===train?'Loading status…':train.liveStatus==='cancelled'?'View cancellation details':'View train status'}</button>
        {run&&selected===train&&<div className="train-details">
          <div className="answer-top"><h3>{run.status==='not-running'?'Does not run on this date':run.cancelled||run.status==='cancelled'||train.liveStatus==='cancelled'?'Service cancelled':'Train status'}</h3><button type="button" disabled={busy} onClick={()=>status(train)}>Refresh</button></div>
          <p className="muted">Origin date {run.date} · Last update {time(run.observedAt)} · {plain(run.trackingMode)}</p>
          {run.stops?.length?<div className="run-stops">{run.stops.map(stop=><div key={stop.code+stop.sequence} className={'run-stop '+([train.origin,train.destination].includes(stop.code)?'selected-stop':'')}><strong>{stop.name} ({stop.code})</strong><span>{plain(stop.status)} · Platform {stop.platform??'unknown'}</span><small>Scheduled {time(stop.scheduledArrival??stop.scheduledDeparture)}{stop.arrival||stop.departure?' · Latest '+time(stop.arrival??stop.departure)+' ('+plain(stop.provenance)+')':''}</small></div>)}</div>:<p className="muted">{run.status==='not-running'?'This train is not scheduled to operate on the selected date. '+(run.nextDates?.length?'Next available origin dates: '+run.nextDates.join(', '):'Try a different date.'):run.cancelled||run.status==='cancelled'||train.liveStatus==='cancelled'?'No live stops are available for this cancelled service.':run.routeVerified===false?'The provider has no route updates for this service yet. Check again closer to departure.':'The provider has no live stop updates for this service yet. Check again closer to departure.'}</p>}
        </div>}
      </>}
    </article>;
  }
  return <section className="direct-planner">
    <div className="card direct-search">
      <h2>Find a train</h2><p className="muted">Choose where you're starting, where you're going, and your travel date.</p>
      <form onSubmit={e=>{e.preventDefault();search();}}><div className="direct-fields"><StationInput id="direct-from" title="From" value={origin} onChange={setOrigin}/><StationInput id="direct-to" title="To" value={destination} onChange={setDestination}/><div><label htmlFor="direct-date">Travel date</label><input type="date" id="direct-date" required value={date} onChange={e=>setDate(e.target.value)}/></div></div>
      <label className="city-option"><input type="checkbox" checked={city} onChange={e=>setCity(e.target.checked)}/> Include other stations in these cities</label>
      <button className="primary-action" type="submit" disabled={busy||!date}>{busy&&!selected?'Searching…':'Find direct trains'}</button></form>
      <div className="corridors"><h3>Routes with previously reported winter fog disruption</h3><div className="corridor-options">{corridors.map(route=><div key={route.title}><button type="button" onClick={()=>{setOrigin(known.find(s=>s.code===route.origin)!);setDestination(known.find(s=>s.code===route.destination)!);setCity(true);}}>{route.title}</button><a href={route.source} target="_blank" rel="noreferrer">News report ↗</a></div>)}</div><p className="muted">Historical reports highlight these winter routes. Current train delays can have many causes.</p></div>
    </div>
    {error&&<div className="error" role="alert">{error}</div>}
    {trains!==null&&<div className="card direct-results">
      <h2>{trains.length} {trains.length===1?'train matches':'trains match'} this route</h2>
      <p className="muted">{searched} · RailRadar · IST</p>
      {trains.length===0?<p>No matching direct trains. Try nearby stations or another date.</p>:<>
        <p>{operating.length} {operating.length===1?'service':'services'} scheduled or operating on this date. {inactive.length>0&&<>{inactive.length} cancelled or not running shown below.</>}</p>
        {operating.length>0?<div>{operating.map(renderTrain)}</div>:<p className="muted">No operating services are available for this search date.</p>}
        {inactive.length>0&&<section className="inactive-section"><h3>Cancelled or not running on this date</h3>{inactive.map(renderTrain)}</section>}
      </>}
      <p className="muted">Check ticket availability and platform details before travel.</p>
    </div>}
  </section>;
}
