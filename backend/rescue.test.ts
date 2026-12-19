import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findLiveRescue, rankRescueOptions} from './rescue.js';
import {normalizeRailRadarAlternatives, normalizeRailRadarRun, normalizeReliability, normalizeStationSearch, normalizeTrainSearch, normalizeDirectTrain, stationSearchQuery, createRailRadarClient, TrainNotRunningError} from './railradar.js';

const date='2026-12-19';
const at=time=>`${date}T${time}:00+05:30`;
const now=at('16:55');
const stop=(code,sequence,arrival,departure,estimatedArrival,estimatedDeparture,status='upcoming')=>({
  stationCode:code,stationName:code,sequence,isHalt:true,status,
  scheduledArrival:arrival&&at(arrival),scheduledDeparture:departure&&at(departure),
  actualArrival:estimatedArrival&&at(estimatedArrival),actualDeparture:estimatedDeparture&&at(estimatedDeparture),provenance:'predicted',platform:'2'
});
const envelope=(number,route,observedAt=at('16:51'))=>({success:true,data:{trainNumber:number,startDate:date,trainName:`Test ${number}`,lastUpdatedAt:observedAt,status:'running',route},meta:{timestamp:at('16:54')}});
const incoming=envelope('12345',[stop('LKO',1,null,'15:50',null,'15:50','departed'),stop('ON',2,'16:55','16:57','17:05','17:07'),stop('CNB',3,'17:35','17:40','17:53','17:58')]);
const onward=envelope('23456',[stop('CNB',1,null,'18:00',null,'18:00'),stop('NDLS',2,'22:00',null,'22:00',null)]);
const option=(origin,number,departure,arrival,type='scheduled')=>({train:{number,name:`Test ${number}`},from:{code:origin,day:1,sequence:1,departure},to:{code:'NDLS',day:1,sequence:2,arrival},live:{type,startDate:date}});
const input={incomingNumber:'12345',incomingDate:date,onwardNumber:'23456',onwardDate:date,interchange:'CNB',destination:'NDLS',transferMinutes:12};

test('live rescue uses both train reports and finds an earlier escape that saves 150 minutes',async()=>{
  const client={remaining:499,liveTrain:async number=>number==='12345'?incoming:onward,alternatives:async station=>({data:{trains:station==='ON'?[option('ON','34567','17:10','19:50'),option('ON','45678','17:25','20:00')]:[option('CNB','56789','19:10','22:30')]}})};
  const result=await findLiveRescue(client,input,now);
  assert.equal(result.status,'at_risk');
  assert.equal(result.marginMinutes,-5);
  assert.equal(result.simulated,false);
  assert.equal(result.alternatives[0].number,'45678');
  assert.equal(result.alternatives[0].earlyEscape,true);
  assert.equal(result.alternatives[0].savesOverWaitMinutes,150);
  assert.equal(result.alternatives.some(item=>item.number==='34567'),false);
});

test('stale observations cannot recommend an earlier escape station',async()=>{
  const stale={...incoming,data:{...incoming.data,lastUpdatedAt:at('16:30')}};
  const calls=[];
  const client={remaining:10,liveTrain:async number=>number==='12345'?stale:onward,alternatives:async station=>{calls.push(station);return {data:{trains:[option('CNB','56789','19:10','22:30')]}};}};
  const result=await findLiveRescue(client,input,now);
  assert.equal(result.status,'uncertain');
  assert.deepEqual(calls,['CNB']);
  assert.equal(result.alternatives[0].provisional,true);
});

test('normalization uses the provider observation timestamp and predicted stop times',()=>{
  const run=normalizeRailRadarRun(incoming,'12345',date);
  assert.equal(run.observedAt,at('16:51'));
  assert.equal(run.stops.at(-1).arrival,at('17:53'));
  assert.equal(run.stops.at(-1).provenance,'predicted');
});

test('overnight timetable options retain correct service instance and skip departed runs',()=>{
  const overnight={train:{number:'34567',name:'Test overnight'},from:{code:'CNB',day:2,sequence:2,departure:'23:50'},to:{code:'NDLS',day:3,sequence:5,arrival:'03:10'},live:{type:'scheduled',startDate:'2026-12-18'}};
  const options=normalizeRailRadarAlternatives({data:{trains:[overnight,{...overnight,live:{type:'departed'}}]}},date);
  assert.equal(options.length,1);
  assert.equal(options[0].id,'34567@2026-12-18');
  assert.equal(options[0].arrival,'2026-12-20T03:10:00+05:30');
  assert.deepEqual(rankRescueOptions({options,arrivals:new Map(),transferMinutes:12,now,originalId:'other',interchange:'CNB'}),[]);
});

test('reported delay yields a provisional departure estimate without inventing an arrival forecast',()=>{
  const train=option('CNB','56789','17:00','22:30','upcoming');
  const [normalized]=normalizeRailRadarAlternatives({data:{trains:[{...train,live:{...train.live,delayMinutes:45,expectedArrivalTime:at('17:44')}}]}},date);
  assert.equal(Date.parse(normalized.departure),Date.parse(at('17:45')));
  assert.equal(normalized.departureProvenance,'delay-derived');
  assert.equal(normalized.departureEstimated,false);
  assert.equal(Date.parse(normalized.arrival),Date.parse(at('22:30')));
});

test('historical averages preserve zero and distinguish absent samples',()=>{
  const result=normalizeReliability({data:{delays:[{train:'12345',station:'CNB',arrivalDelayMinutes:0,samples:20},{train:'23456',station:'OTHER',departureDelayMinutes:30,samples:5}]}},input);
  assert.equal(result.incoming.averageArrivalDelayMinutes,0);
  assert.equal(result.incoming.sampleCount,20);
  assert.equal(result.onward.averageDepartureDelayMinutes,null);
  assert.equal(result.onward.sampleCount,null);
});

test('station and train lookup preserve provider identities while excluding inactive stations',()=>{
  assert.equal(stationSearchQuery('  New   Delhi '),'new delhi');
  assert.equal(stationSearchQuery('Gulbarga'),'kalaburagi');
  assert.deepEqual(normalizeStationSearch({data:[{code:'NDLS',name:'New Delhi',city:'Delhi',isActive:true},{code:'OLD',name:'Closed station',isActive:false}]}),[{code:'NDLS',name:'New Delhi',city:'Delhi'}]);
  assert.deepEqual(normalizeTrainSearch({data:[{number:'12345',name:'Test express',source:'NDLS',sourceName:'New Delhi',dest:'PNBE',destName:'Patna Jn',runDays:['mon']}]}),[{number:'12345',name:'Test express',source:'NDLS',sourceName:'New Delhi',destination:'PNBE',destinationName:'Patna Jn',runDays:['mon']}]);
});

test('city journey search sends date at boarding station and retains actual train service dates and terminal codes',async()=>{
  const departed={train:{number:'12345',name:'Test city departure'},from:{code:'ANVT',name:'Anand Vihar Terminal',day:2,sequence:2,departure:'21:50'},to:{code:'PNBE',name:'Patna Jn',day:3,sequence:5,arrival:'07:10'},live:{type:'departed',startDate:'2026-12-18'}};
  const calls=[];
  const envelope={success:true,data:{trains:[departed]}};
  const client=createRailRadarClient('test-key',{fetcher:async (url)=>{calls.push(url);return new Response(JSON.stringify(envelope),{status:200});}});
  const response=await client.searchJourney('NDLS','PNBE',date,true);
  const trains=normalizeRailRadarAlternatives(response,date,true);
  assert.equal(calls.length,1);
  assert.match(calls[0],/date=2026-12-19&live=true&byCity=true$/);
  assert.equal(trains[0].origin,'ANVT');
  assert.equal(trains[0].date,'2026-12-18');
  assert.equal(trains[0].liveStatus,'departed');
  assert.equal(trains[0].scheduledArrival,'2026-12-20T07:10:00+05:30');
  assert.equal(normalizeRailRadarAlternatives(response,date).length,0);
});

test('direct status selects ordered requested halts and retains live provenance',()=>{
  const result=normalizeDirectTrain(incoming,'12345',date,'LKO','ON');
  assert.equal(result.originStop.code,'LKO');
  assert.equal(result.destinationStop.arrival,at('17:05'));
  assert.equal(result.observedAt,at('16:51'));
  assert.throws(()=>normalizeDirectTrain(incoming,'12345',date,'CNB','LKO'));
});

test('cancelled direct train with no route reports cancellation without verifying selected stations',()=>{
  const cancelled={...incoming,data:{...incoming.data,status:'cancelled',trackingMode:'none',exceptions:[{type:'CANCELLED'}],route:[]}};
  const result=normalizeDirectTrain(cancelled,'12345',date,'DLI','PNBE');
  assert.equal(result.cancelled,true);
  assert.equal(result.status,'cancelled');
  assert.equal(result.routeVerified,false);
  assert.equal(result.originStop,null);
  assert.equal(result.destinationStop,null);
  assert.deepEqual(result.stops,[]);
});

test('provider not-running response retains only valid suggested origin dates',async()=>{
  const client=createRailRadarClient('test-key',{fetcher:async()=>new Response(JSON.stringify({success:false,error:{code:'TRAIN_NOT_RUNNING',details:{candidates:[{journeyDate:'2026-12-21'},{journeyDate:'invalid'}]}}}),{status:422})});
  await assert.rejects(client.liveTrain('19313',date),error=>error instanceof TrainNotRunningError && error.nextDates.join(',')==='2026-12-21');
});
