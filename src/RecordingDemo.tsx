import {useEffect, useState} from 'react';
import fixture from '../data/winter-demo.json';
import {evaluate} from '../backend/engine';

const scenes = ['on_time', 'fog', 'recovery'] as const;
const clock = (stamp:string) => new Intl.DateTimeFormat('en-GB', {
  timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit'
}).format(new Date(stamp));

export default function RecordingDemo() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const last = index === scenes.length - 1;
  useEffect(() => {
    if (!playing || last) return;
    const timer = window.setTimeout(() => setIndex(current => current + 1), 12000);
    return () => window.clearTimeout(timer);
  }, [index, playing, last]);

  const result = evaluate(fixture, {incomingId:'FM101', onwardId:'FM202', transferMinutes:12, scenario:scenes[index]});
  const risk = result.status === 'at_risk';
  const title = risk ? 'Your connection is at risk' : last ? 'You can make the connection again' : 'You have time to change trains';
  const margin = Math.abs(result.marginMinutes);
  const arrival = clock(result.incomingEta);
  const departure = clock(result.onwardDeparture);
  const next = result.backup;

  function move(to:number) {
    setPlaying(false);
    setIndex(to);
  }

  return <main className="recording-demo">
    <div className="recording-top"><strong>Fog Mode</strong><span>Simulated journey · All times IST</span><a href="/">Exit demo</a></div>
    <h1>Lucknow <span>→</span> Kanpur Central <span>→</span> New Delhi</h1>
    <div className="recording-legs">
      <section><small>First train · FM101</small><h2>Lucknow → Kanpur Central</h2><p>Estimated arrival <strong>{arrival}</strong></p></section>
      <section><small>Next train · FM202</small><h2>Kanpur Central → New Delhi</h2><p>{result.departureEstimated?'Estimated':'Scheduled'} departure <strong>{departure}</strong></p></section>
    </div>
    <section aria-live="polite" aria-atomic="true" className={'recording-message '+(risk?'recording-risk':'')}>
      <small>{index===0?'Connection check':'Demo notification'} · {clock(result.clock)}</small>
      <h2>{title}</h2>
      <strong className="recording-margin">{margin} minutes {risk?'short':'to spare'}</strong>
      <p>{index===1?'Fog has delayed FM101. ':last?'FM202 is now expected to leave later. ':''}After arriving at Kanpur Central, you need {result.requiredTransferMinutes} minutes to reach the next platform. You can be there by {clock(result.earliestPlatformArrival)}.</p>
      {risk&&next&&<p className="recording-backup"><strong>Backup to New Delhi</strong><br/>{next.serviceId} leaves Kanpur Central at {clock(next.departure)}. Check ticket availability before switching.</p>}
    </section>
    <nav className="recording-controls" aria-label="Demo playback">
      <span>{index+1} of {scenes.length} · {['Original plan','Fog delay','Recovery'][index]}</span>
      {index>0&&<button onClick={()=>move(index-1)}>Previous</button>}
      {!last&&<button onClick={()=>setPlaying(!playing)}>{playing?'Pause':'Play'}</button>}
      {!last?<button className="primary-action" onClick={()=>move(index+1)}>{index===0?'Show delay alert':'Show recovery alert'}</button>:
      <button className="primary-action" onClick={()=>{setIndex(0);setPlaying(true);}}>Restart demo</button>}
    </nav>
  </main>;
}
