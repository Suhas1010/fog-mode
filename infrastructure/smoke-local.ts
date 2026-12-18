import assert from 'node:assert/strict';

const url = 'http://127.0.0.1:3000/evaluate';
const request = {incomingId:'FM101', onwardId:'FM202', transferMinutes:12, scenario:'fog'};

async function evaluate(overrides = {}) {
  const response = await fetch(url, {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...request, ...overrides}),
    signal:AbortSignal.timeout(120_000)
  });
  return {statusCode:response.status, result:await response.json()};
}

const initial = await evaluate({scenario:'on_time'});
assert.equal(initial.statusCode, 200);
assert.equal(initial.result.marginMinutes, 8);
const delayed = await evaluate();
assert.equal(delayed.statusCode, 200);
assert.equal(delayed.result.status, 'at_risk');
assert.equal(delayed.result.marginMinutes, -5);
assert.equal(delayed.result.backup.serviceId, 'FM304');
const stale = await evaluate({scenario:'stale'});
assert.equal(stale.statusCode, 200);
assert.equal(stale.result.status, 'uncertain');
const customWalk = await evaluate({transferMinutes:5});
assert.equal(customWalk.statusCode, 200);
assert.equal(customWalk.result.marginMinutes, 2);
const invalid = await evaluate({transferMinutes:61});
assert.equal(invalid.statusCode, 400);
console.log('SAM replay API smoke test passed (on time, fog, stale, custom walking time, invalid request).');
