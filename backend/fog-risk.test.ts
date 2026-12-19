import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assessConnectionFog,classifyFogRisk,sampleRoute} from './fog-risk.js';

const now='2026-12-19T17:00:00+05:30';
const stop=(code:string,sequence:number,hour:number,extra={})=>({code,name:code,sequence,lat:26+sequence/10,lng:80,scheduledArrival:`2026-12-19T${hour}:00:00+05:30`,...extra});

test('visibility risk respects IMD visibility thresholds and explicit fog weather codes',()=>{
  assert.equal(classifyFogRisk(199,0),'high');
  assert.equal(classifyFogRisk(200,0),'elevated');
  assert.equal(classifyFogRisk(999,0),'elevated');
  assert.equal(classifyFogRisk(1000,0),'low');
  assert.equal(classifyFogRisk(null,45),'elevated');
  assert.equal(classifyFogRisk(null,0),'unknown');
});

test('route samples skip past halts and use scheduled times when provider updates are stale',()=>{
  const run={currentSequence:2,observedAt:'2026-12-19T16:10:00+05:30',stops:[
    stop('PAST',1,16,{departed:true}),stop('A',2,18,{arrival:'2026-12-19T18:35:00+05:30'}),stop('B',3,19),stop('C',4,20),stop('D',5,21),stop('END',6,22),
  ]};
  const samples=sampleRoute(run,'incoming','END',now);
  assert.deepEqual(samples.map(sample=>sample.station),['A','C','END']);
  assert.equal(samples[0].timeBasis,'scheduled');
  assert.equal(samples[0].passageTime,'2026-12-19T18:00:00+05:30');
});

test('both trains receive separate route forecasts around their own passage hours',async()=>{
  const incoming={observedAt:now,stops:[stop('CHANGE',1,18,{arrival:'2026-12-19T18:25:00+05:30'})]};
  const onward={observedAt:now,stops:[stop('END',3,21,{arrival:'2026-12-19T21:10:00+05:30'})]};
  let calls=0;
  const result=await assessConnectionFog(incoming,onward,{interchange:'CHANGE',destination:'END'},now,async(url)=>{
    calls++;
    assert.match(String(url),/weather_code/);
    const forecasts=[{hourly:{time:['2026-12-19T18:00','2026-12-19T19:00'],visibility:[180,5000],weather_code:[45,0]}},{hourly:{time:['2026-12-19T21:00'],visibility:[8000],weather_code:[0]}}];
    return new Response(JSON.stringify(forecasts));
  });
  assert.equal(calls,1);
  assert.equal(result.status,'available');
  assert.equal(result.level,'high');
  assert.equal(result.legs[0].level,'high');
  assert.equal(result.legs[0].points[0].visibilityMeters,180);
  assert.equal(result.legs[0].points[0].timeBasis,'provider-estimate');
  assert.equal(result.legs[1].level,'low');
});

test('missing weather data is an unknown risk, never a prediction of no fog',async()=>{
  const incoming={stops:[stop('CHANGE',7,18)]};
  const onward={stops:[]};
  const result=await assessConnectionFog(incoming,onward,{interchange:'CHANGE',destination:'END'},now,async()=>new Response('Unavailable',{status:503}));
  assert.equal(result.status,'unavailable');
  assert.equal(result.level,'unknown');
});
