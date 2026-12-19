import {useState} from 'react';
import {guardianRequest} from './api';
import {StationInput,type Station} from './JourneyPlanner';

export type RouteSelection={origin:Station;destination:Station;date:string;byCity:boolean};
const defaultOrigin={code:'NDLS',name:'New Delhi',city:'Delhi'};
const defaultDestination={code:'PNBE',name:'Patna Junction',city:'Patna'};
const indianDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

type Preferences={priority:string;arriveBy:string;preferences:string;question:string;maxTransfers:string};
type Leg={number:string;name:string;origin:string;originName:string;destination:string;destinationName:string;date:string|null;scheduledDeparture:string|null;scheduledArrival:string|null;departure:string|null;arrival:string|null;departureProvenance:string;liveStatus:string;delayMinutes:number|null};
type GuideOption={id:string;kind:'direct'|'connection';legs:Leg[];arrival:string|null;departure:string|null;transferMinutes:number|null;risk:string;reason:string;meetsScheduledDeadline?:boolean|null};
type GuideWeather={source:'Open-Meteo';date:string;status:'available'|'partial'|'unavailable';locations:{station:string;name:string;minimumVisibilityMeters:number|null;lowestVisibilityTime:string|null;fogForecastHours:number}[];note:string};
type GuideAnswer={mode:'gemini'|'deterministic';summary:string;options:GuideOption[];recommendedId:string|null;nextActions:string[];sources:{name:string;url:string;observedAt:string|null}[];retrievedAt:string;notes:string[];weather?:GuideWeather};
export type ProtectedSelection={incomingNumber:string;incomingDate:string;onwardNumber:string;onwardDate:string;interchange:string;destination:string;transferMinutes:number};
const time=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Unavailable';
const plain=(value:string)=>value?.replaceAll('_',' ').replaceAll('-',' ')??'unknown';

export default function GuidePlanner({onFindTrains,onProtect}:{onFindTrains:(route:RouteSelection)=>void;onProtect:(selection?:ProtectedSelection)=>void}){
  const [origin,setOrigin]=useState<Station|null>(defaultOrigin);
  const [destination,setDestination]=useState<Station|null>(defaultDestination);
  const [date,setDate]=useState(indianDate);
  const [byCity,setByCity]=useState(true);
  const [preferences,setPreferences]=useState<Preferences>({priority:'balanced',arriveBy:'',preferences:'',question:'',maxTransfers:'1'});
  const [expanded,setExpanded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [answer,setAnswer]=useState<GuideAnswer|null>(null);
  const [submitted,setSubmitted]=useState<RouteSelection|null>(null);

  const setPreference=(key:keyof Preferences,value:string)=>setPreferences(previous=>({...previous,[key]:value}));
  async function ask(){
    if(!origin||!destination||!date){setError('Choose your starting station, destination and travel date.');return;}
    if(origin.code===destination.code){setError('Choose different starting and destination stations.');return;}
    const route={origin,destination,date,byCity};
    setError('');setBusy(true);setAnswer(null);setSubmitted(route);
    try{setAnswer(await guardianRequest('/live/guide','POST',{origin:origin.code,destination:destination.code,date,byCity,priority:preferences.priority,...(preferences.arriveBy?{arrivalBy:preferences.arriveBy+':00+05:30'}:{}),preferences:{maxTransfers:Number(preferences.maxTransfers)},question:[preferences.question,preferences.preferences].filter(Boolean).join(' ').slice(0,300)}));}
    catch(err){setError(err instanceof Error?err.message:'The travel guide is temporarily unavailable.');}
    finally{setBusy(false);}
  }
  return <div className="guide-layout">
    <section className="card guide-form">
      <div className="guide-heading"><div className="guide-icon" aria-hidden="true">✦</div><div><h2>Plan with your AI Travel Guide</h2><p className="muted">Tell us about your trip. We'll check real train information and suggest a plan in everyday language.</p></div></div>
      <form onSubmit={e=>{e.preventDefault();ask();}}>
        <div className="direct-fields guide-fields"><StationInput id="guide-from" title="Where are you leaving from?" value={origin} onChange={setOrigin}/><StationInput id="guide-to" title="Where do you want to go?" value={destination} onChange={setDestination}/><div><label htmlFor="guide-date">Travel date</label><input type="date" id="guide-date" required value={date} onChange={e=>setDate(e.target.value)}/></div></div>
        <label className="city-option"><input type="checkbox" checked={byCity} onChange={e=>setByCity(e.target.checked)}/> Include other stations in these cities</label>
        <div className="guide-options"><label htmlFor="guide-priority">What's most important to you?</label><select id="guide-priority" value={preferences.priority} onChange={e=>setPreference('priority',e.target.value)}><option value="balanced">Balance time and reliability</option><option value="earliest">Arrive as early as possible</option><option value="safest">Choose lower-risk connections</option><option value="fewer-transfers">Change trains as little as possible</option></select>
        <button className="guide-extra" type="button" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'− Hide additional preferences':'+ Add arrival deadline or preferences'}</button>
        {expanded&&<div className="guide-preferences"><div><label htmlFor="guide-arrive">Need to arrive by (optional)</label><input id="guide-arrive" type="datetime-local" value={preferences.arriveBy} onChange={e=>setPreference('arriveBy',e.target.value)}/><small>Indian Standard Time</small></div><div><label htmlFor="guide-transfers">Are you willing to change trains?</label><select id="guide-transfers" value={preferences.maxTransfers} onChange={e=>setPreference('maxTransfers',e.target.value)}><option value="1">Direct or one change</option><option value="0">Direct trains only</option></select></div><div><label htmlFor="guide-prefs">Any other preferences?</label><input id="guide-prefs" maxLength={100} placeholder="E.g. travelling with family" value={preferences.preferences} onChange={e=>setPreference('preferences',e.target.value)}/></div></div>}</div>
        <label htmlFor="guide-question">What concerns you about the trip? (optional)</label><textarea id="guide-question" rows={3} maxLength={199} placeholder="E.g. I'm worried about missing a train because of fog." value={preferences.question} onChange={e=>setPreference('question',e.target.value)}/><p className="muted hint">The guide uses this to focus on travel time or delay and connection risk. Please leave out personal details.</p>
        <button type="submit" className="primary-action guide-submit" disabled={busy}>{busy?'Checking real trains and preparing a plan…':'Get my travel plan'} <span aria-hidden="true">→</span></button>
      </form>
      {error&&<p className="error" role="alert">{error}</p>}
    </section>
    <section className="card guide-result" aria-live="polite">
      {!answer?<div className="guide-placeholder"><div className="guide-icon" aria-hidden="true">↳</div><h2>Your travel plan will appear here</h2><p>See a suggested train, alternative services, and practical next steps before you leave and while travelling.</p></div>:<GuideResult answer={answer} submitted={submitted} onFindTrains={onFindTrains} onProtect={onProtect}/>}
    </section>
  </div>;
}

function GuideResult({answer,submitted,onFindTrains,onProtect}:{answer:GuideAnswer;submitted:RouteSelection|null;onFindTrains:(route:RouteSelection)=>void;onProtect:(selection?:ProtectedSelection)=>void}){
  const ranked=answer.options.slice().sort((a,b)=>Number(b.id===answer.recommendedId)-Number(a.id===answer.recommendedId));
  const firstLeg=ranked.find(option=>option.id===answer.recommendedId)?.legs[0];
  const scheduledDeparture=firstLeg?.scheduledDeparture;
  const stationArrival=scheduledDeparture&&Number.isFinite(Date.parse(scheduledDeparture))?new Date(Date.parse(scheduledDeparture)-30*60_000).toISOString():null;
  return <><div className="answer-top"><h2>Your travel guide</h2><span className="guide-mode">{answer.mode==='gemini'?'Gemini AI':'RailRadar rules'}</span></div>
    <p className="guide-summary">{answer.summary}</p>
    <p className="muted">Rail information retrieved {time(answer.retrievedAt)} IST. Confirm tickets and station information before purchase or boarding.</p>
    {answer.weather&&<section className="guide-weather"><div className="answer-top"><h3>Weather near your selected stations</h3><span className="guide-mode">Forecast · {answer.weather.date}</span></div>{answer.weather.status==='unavailable'?<p className="muted">Visibility forecast is unavailable for this route and date.</p>:<>
      <div className="weather-grid">{answer.weather.locations.map(location=><div key={location.station}><strong>{location.name}</strong><span>{location.minimumVisibilityMeters==null?'Visibility unavailable':location.minimumVisibilityMeters>=1000?(location.minimumVisibilityMeters/1000).toFixed(1)+' km minimum visibility':Math.round(location.minimumVisibilityMeters)+' m minimum visibility'}</span><small>{location.lowestVisibilityTime?'Lowest around '+time(location.lowestVisibilityTime)+' IST · ':''}{location.fogForecastHours} forecast fog hours</small></div>)}</div>
      {answer.weather.status==='partial'&&<p className="muted">Forecast coverage is limited to available stations.</p>}</>}
      <p className="muted">{answer.weather.note} <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">Open-Meteo ↗</a></p></section>}
    <div className="guide-itinerary">{ranked.map(option=><article className={'guide-option '+(option.id===answer.recommendedId?'recommended-guide':'')} key={option.id}>
      <div className="answer-top"><strong>{option.id===answer.recommendedId?'Suggested plan':option.kind==='direct'?'Alternative direct train':'Alternative connection'}</strong><span className="train-status">{plain(option.risk)}</span></div>
      <p>{option.reason}</p>{option.meetsScheduledDeadline!=null&&<p className="muted">{option.meetsScheduledDeadline?'Scheduled to arrive before your deadline.':'Scheduled to arrive after your deadline.'} Actual arrival may change.</p>}
      {option.id===answer.recommendedId&&stationArrival&&firstLeg&&<div className="recovery-summary"><strong>{Date.parse(stationArrival)>Date.now()?`Aim to reach ${firstLeg.originName??firstLeg.origin} by ${time(stationArrival)} IST`:'Check your train and boarding station now'}</strong><p>Suggested 30-minute station buffer before scheduled departure. Allow extra time for local travel, security, luggage and finding your platform.</p></div>}
      {option.legs.map((leg,index)=><div key={leg.number+leg.origin+index} className="guide-leg"><strong>{leg.number} · {leg.name}</strong><div className="guide-leg-route"><span>{leg.originName??leg.origin} ({leg.origin})<small>Depart {time(leg.departure??leg.scheduledDeparture)}</small></span><span aria-hidden="true">→</span><span>{leg.destinationName??leg.destination} ({leg.destination})<small>Arrive {time(leg.arrival??leg.scheduledArrival)}</small></span></div><small className="muted">{plain(leg.liveStatus)} · {plain(leg.departureProvenance)} departure · Scheduled destination arrival</small></div>)}
      {option.kind==='connection'&&<><p className="muted">{option.transferMinutes!=null?option.transferMinutes+' minute planned transfer window. ':''}Check the connection with current train origin dates before you travel.</p><button onClick={()=>{const [a,b]=option.legs;if(a&&b)onProtect({incomingNumber:a.number,incomingDate:a.date??'',onwardNumber:b.number,onwardDate:b.date??'',interchange:a.destination,destination:b.destination,transferMinutes:12});else onProtect();}}>Protect this connection</button></>}
      {option.kind==='direct'&&submitted&&<button onClick={()=>onFindTrains(submitted)}>View trains and live status</button>}
    </article>)}</div>
    {!ranked.length&&<p className="guide-empty">No suitable route could be confirmed from the available provider results. Try a different date, destination or search nearby stations.</p>}
    {!!answer.nextActions.length&&<div className="guide-next"><h3>What to do next</h3><ol>{answer.nextActions.map((action,index)=><li key={index}>{action}</li>)}</ol></div>}
    {!!answer.notes.length&&<div className="guide-notes">{answer.notes.map((note,index)=><p className="muted" key={index}>{note}</p>)}</div>}
    {!!answer.sources.length&&<div className="guide-sources"><h3>Sources</h3>{answer.sources.map((source,index)=><div key={index}>{/^https:\/\//.test(source.url)?<a target="_blank" rel="noreferrer" href={source.url}>{source.name} ↗</a>:<span>{source.name}</span>}{source.observedAt&&<small> · {time(source.observedAt)} IST</small>}</div>)}</div>}
    <div className="guardian-actions">{submitted&&<button onClick={()=>onFindTrains(submitted)}>Search all direct trains</button>}<button onClick={()=>onProtect()}>Open connection protection</button></div>
  </>;
}
