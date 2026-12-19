import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWeatherContext } from './weather.js';
import { istDate } from './railradar.js';

test('summarizes only valid visibility observations and explicit fog codes', async () => {
  const date = istDate(new Date().toISOString());
  const payload = [
    {hourly:{time:[`${date}T03:00`,`${date}T04:00`,`${date}T05:00`],visibility:[6000,400,null],weather_code:[0,45,48]}},
    {hourly:{time:[`${date}T03:00`],visibility:[9000],weather_code:[0]}},
  ];
  const result = await getWeatherContext('NDLS','PNBE',date,async()=>new Response(JSON.stringify(payload)));
  assert.equal(result.status,'available');
  assert.equal(result.locations[0].minimumVisibilityMeters,400);
  assert.equal(result.locations[0].fogForecastHours,2);
  assert.equal(result.locations[0].lowestVisibilityTime,`${date}T04:00:00+05:30`);
  assert.equal(result.locations[1].fogForecastHours,0);
});

test('unsupported station locations return an unavailable forecast without calling the service', async () => {
  let called = false;
  const result = await getWeatherContext('SBC','KLBG',istDate(new Date().toISOString()),async()=>{called = true;throw new Error('Unexpected network call');});
  assert.equal(result.status,'unavailable');
  assert.deepEqual(result.locations,[]);
  assert.equal(called,false);
});
