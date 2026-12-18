import assert from 'node:assert/strict';
import {test} from 'node:test';
import {detectWatchTransition, validatePushSubscription} from './guardian.js';

const now='2026-12-19T17:40:00+05:30';
const result={status:'at_risk',reportAgeMinutes:0,simulated:true,alternatives:[]};

test('one risk incident creates one alert and two fresh recoveries rearm it',()=>{
  const first=detectWatchTransition({riskEpisode:null,result:{status:'spare'}},result,now);
  assert.equal(first.alert.type,'connection_risk');
  assert.equal(first.alert.simulated,true);
  const repeat=detectWatchTransition({...first,result},result,now);
  assert.equal(repeat.alert,null);
  const stale=detectWatchTransition({...repeat,result},{status:'uncertain',reportAgeMinutes:16},now);
  assert.equal(stale.riskEpisode,first.riskEpisode);
  const recovered={status:'spare',reportAgeMinutes:0};
  const one=detectWatchTransition({...stale,result},recovered,now);
  assert.notEqual(one.riskEpisode,null);
  const two=detectWatchTransition({...one,result:recovered},recovered,now);
  assert.equal(two.riskEpisode,null);
  assert.equal(two.alert.type,'recovered');
});

test('push subscription rejects arbitrary or non-HTTPS destinations',()=>{
  const keys={p256dh:'A'.repeat(87),auth:'B'.repeat(22)};
  assert.equal(validatePushSubscription({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys}),true);
  assert.equal(validatePushSubscription({endpoint:'http://localhost/internal',keys}),false);
  assert.equal(validatePushSubscription({endpoint:'https://fcm.googleapis.com.attacker.example/a',keys}),false);
});
