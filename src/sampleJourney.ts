import fixture from '../data/winter-demo.json';
import {evaluate} from '../backend/engine';

export const sampleJourney = {
  incomingNumber:'FM101', onwardNumber:'FM202', incomingDate:'2026-12-19', onwardDate:'2026-12-19',
  interchange:'CNB', destination:'NDLS', transferMinutes:10, safetyBufferMinutes:2
};
export type SampleUpdate = 'on_time' | 'fog' | 'recovery';
export function sampleResult(request:typeof sampleJourney, scenario:SampleUpdate) {
  const result = evaluate(fixture,{incomingId:request.incomingNumber,onwardId:request.onwardNumber,
    transferMinutes:request.transferMinutes,safetyBufferMinutes:request.safetyBufferMinutes,scenario});
  const backup = fixture.services.find(service=>service.id===result.backup?.serviceId);
  const alternatives = result.status==='at_risk' && backup ? [{
    id:backup.id, number:backup.id, name:'Kanpur Central → New Delhi', stationName:'Kanpur Central',
    origin:backup.origin, departure:result.backup.departure, arrival:backup.scheduledArrival, provisional:true,
    marginMinutes:(Date.parse(result.backup.departure)-Date.parse(result.earliestPlatformArrival))/60000
  }] : [];
  return {...result,request,incomingName:'FM101 · Lucknow → Kanpur Central',onwardName:'FM202 · Kanpur Central → New Delhi',alternatives};
}
