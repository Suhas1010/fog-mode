import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluate, InputError} from './engine.js';

const fixture = JSON.parse(await readFile(new URL('../data/winter-demo.json',import.meta.url)));
const input = {incomingId:'FM101',onwardId:'FM202',transferMinutes:12,scenario:'fog'};
const run = (overrides = {}, data = fixture) => evaluate(data,{...input,...overrides});

test('PRD on-time and fog examples', () => {
  assert.equal(run({scenario:'on_time'}).marginMinutes,8);
  const delayed=run();
  assert.equal(delayed.status,'at_risk');
  assert.equal(delayed.marginMinutes,-5);
  assert.equal(delayed.backup.serviceId,'FM304');
  assert.equal(delayed.skipped[0].serviceId,'FM203');
  assert.equal(delayed.earliestPlatformArrival,'2026-12-19T18:05:00+05:30');
});
test('personal walking time and zero margin',()=>{
  assert.equal(run({transferMinutes:5}).marginMinutes,2);
  assert.equal(run({transferMinutes:7}).status,'tight');
});

test('safety buffer is explicit and reduces the available transfer margin',()=>{
  const result=run({scenario:'on_time',safetyBufferMinutes:5});
  assert.equal(result.marginMinutes,3);
  assert.equal(result.requiredTransferMinutes,17);
  assert.equal(result.status,'tight');
  assert.throws(()=>run({safetyBufferMinutes:61}),InputError);
});
test('stale report and exact freshness boundary',()=>{
  assert.equal(run({scenario:'stale'}).status,'uncertain');
  assert.equal(run({scenario:'stale'}).reportAgeMinutes,16);
  const data=structuredClone(fixture);
  data.clockByScenario.stale='2026-12-19T17:55:00+05:30';
  assert.equal(run({scenario:'stale'},data).status,'at_risk');
  data.reportsByScenario.stale=[];
  assert.equal(run({scenario:'stale'},data).status,'unknown');
});
test('recovery reflects both legs and next-day backup',()=>{
  assert.equal(run({scenario:'recovery'}).marginMinutes,11);
  const next=run({scenario:'next_day'});
  assert.equal(next.status,'departed');
  assert.equal(next.backup.serviceId,'FM405');
  assert.equal(next.earliestPlatformArrival,'2026-12-20T00:10:00+05:30');
});
test('excludes cancelled and wrong-route backups',()=>{
  const data=structuredClone(fixture);
  data.services.find(service=>service.id==='FM304').cancelled=true;
  data.services.find(service=>service.id==='FM405').destination='LKO';
  assert.equal(run({},data).backup,null);
});
test('future observations discarded and newest accepted observation used',()=>{
  const data=structuredClone(fixture);
  data.reportsByScenario.fog.push({serviceId:'FM101',observedAt:'2026-12-19T17:41:00+05:30',estimatedArrival:'2026-12-19T17:40:00+05:30'}, {serviceId:'FM101',observedAt:'2026-12-19T17:30:00+05:30',estimatedArrival:'2026-12-19T17:40:00+05:30'});
  assert.equal(run({},data).marginMinutes,-5);
});
test('invalid requests are rejected',()=>{
  for (const overrides of [{incomingId:'missing'},{onwardId:'FM101'},{transferMinutes:0},{transferMinutes:61},{transferMinutes:1.5},{scenario:'unknown'}]) assert.throws(()=>run(overrides),InputError);
  const data=structuredClone(fixture);
  data.services.find(service=>service.id==='FM202').origin='LKO';
  assert.throws(()=>run({},data),InputError);
});
