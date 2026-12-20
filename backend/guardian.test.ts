import assert from 'node:assert/strict';
import {test} from 'node:test';
import {detectWatchTransition, validatePushSubscription, journeyAlertText, testJourneyAlert} from './guardian.js';

const now='2026-12-19T17:40:00+05:30';

test('a journey alert includes the actual interchange, trains, times, margin and reachable backup',()=>{
  const result={status:'at_risk',request:{incomingNumber:'64211',onwardNumber:'22435',interchange:'CNB'},incomingEstimatedArrival:'2026-12-19T18:20:00+05:30',onwardEstimatedDeparture:'2026-12-19T18:33:00+05:30',requiredTransferMinutes:15,conservativeMarginMinutes:-2,alternatives:[{number:'14117',origin:'CNB',departure:'2026-12-19T19:10:00+05:30'}]};
  const alert=journeyAlertText(result,'connection_risk');
  assert.equal(alert.title,'22435: 2 min short');
  assert.match(alert.message,/CNB: 64211 ETA 18:20; 22435 dep estimate 18:33/);
  assert.match(alert.message,/Transfer needs 15 min/);
  assert.match(alert.message,/train 14117 from CNB/);
  const uncertain=journeyAlertText({...result,status:'uncertain',incomingFresh:false,onwardFresh:false},'connection_uncertain');
  assert.match(uncertain.title,/timing unconfirmed/);
  assert.match(uncertain.message,/last estimate/);
  assert.doesNotMatch(uncertain.title,/short|spare/);
});
const result={status:'at_risk',reportAgeMinutes:0,simulated:true,alternatives:[],observedAt:'2026-12-19T17:35:00+05:30'};

test('one risk incident creates one alert and two fresh recoveries rearm it',()=>{
  const first=detectWatchTransition({riskEpisode:null,result:{status:'spare'}},result,now);
  assert.equal(first.alert.type,'connection_risk');
  assert.equal(first.alert.simulated,true);
  const repeat=detectWatchTransition({...first,result},result,now);
  assert.equal(repeat.alert,null);
  const stale=detectWatchTransition({...repeat,result},{status:'uncertain',reportAgeMinutes:16},now);
  assert.equal(stale.riskEpisode,first.riskEpisode);
  const recovered={status:'spare',reportAgeMinutes:0,simulated:true,observedAt:'2026-12-19T17:41:00+05:30'};
  const one=detectWatchTransition({...stale,result},recovered,now);
  assert.notEqual(one.riskEpisode,null);
  const repeatRecovery=detectWatchTransition({...one,result:recovered},recovered,now);
  assert.equal(repeatRecovery.riskEpisode,first.riskEpisode);
  const two=detectWatchTransition({...repeatRecovery,result:recovered},{...recovered,observedAt:'2026-12-19T17:42:00+05:30'},now);
  assert.equal(two.riskEpisode,null);
  assert.equal(two.alert.type,'recovered');
});

test('tight warning requires a nearby transfer or two distinct fresh observations',()=>{
  const tight={status:'tight',incomingFresh:true,onwardFresh:true,incomingEta:'2026-12-19T20:00:00+05:30',observedAt:now,onwardObservedAt:now};
  const first=detectWatchTransition({},tight,now);
  assert.equal(first.alert,null);
  const repeated=detectWatchTransition({...first,result:tight},tight,now);
  assert.equal(repeated.alert,null);
  const second=detectWatchTransition({...repeated,result:tight},{...tight,observedAt:'2026-12-19T17:41:00+05:30'},now);
  assert.equal(second.alert.type,'connection_tight');
  assert.equal(detectWatchTransition({}, {...tight,incomingEta:'2026-12-19T18:10:00+05:30'},now).alert.type,'connection_tight');
});

test('nearby stale uncertainty alerts once and explicit cancellation or departure escalates immediately',()=>{
  const stale={status:'uncertain',incomingFresh:false,onwardFresh:false,incomingScheduledArrival:'2026-12-19T18:00:00+05:30'};
  const first=detectWatchTransition({},stale,now);
  assert.equal(first.alert.type,'connection_uncertain');
  const repeated=detectWatchTransition({...first,result:stale},stale,now);
  assert.equal(repeated.alert,null);
  const unconfirmed={...stale,status:'departed',confirmedDeparture:false};
  assert.equal(detectWatchTransition({},unconfirmed,now).alert,null);
  const cancelled={...stale,status:'cancelled',confirmedCancellation:true};
  const terminal=detectWatchTransition({...repeated,result:stale},cancelled,now);
  assert.equal(terminal.alert.type,'connection_cancelled');
  assert.equal(detectWatchTransition({...terminal,result:cancelled},cancelled,now).alert,null);
});

test('risk alert includes a provisional alternative and new early-escape or platform change is actionable',()=>{
  const initial={status:'at_risk',incomingFresh:true,onwardFresh:true,observedAt:now,onwardObservedAt:now,incomingEta:'2026-12-19T18:00:00+05:30',alternatives:[{id:'34567@2026-12-19',number:'34567',origin:'CNB',departure:'2026-12-19T19:30:00+05:30'}],onwardPlatform:'2'};
  const first=detectWatchTransition({},initial,now);
  assert.match(first.alert.message,/Provisional alternative: train 34567 from CNB/);
  const next={...initial,alternatives:[{id:'23456@2026-12-19',number:'23456',origin:'ON',departure:'2026-12-19T18:10:00+05:30',earlyEscape:true}]};
  const escape=detectWatchTransition({...first,result:initial},next,now);
  assert.equal(escape.alert.type,'early_escape');
  assert.match(escape.alert.message,/23456 from ON/);
  assert.equal(detectWatchTransition({...escape,result:next},{...next,onwardPlatform:'4'},now).alert.type,'platform_change');
});

test('platform changes far before the interchange do not interrupt the passenger',()=>{
  const previous={status:'spare',incomingFresh:true,onwardFresh:true,observedAt:now,onwardObservedAt:now,incomingEta:'2026-12-19T21:00:00+05:30',onwardPlatform:'2'};
  assert.equal(detectWatchTransition({result:previous},{...previous,onwardPlatform:'4'},now).alert,null);
});

test('material onward delay improvement alerts once before confirmed recovery',()=>{
  const old={status:'at_risk',incomingFresh:true,onwardFresh:true,observedAt:now,onwardObservedAt:now,incomingEta:'2026-12-19T18:00:00+05:30',onwardEstimatedDeparture:'2026-12-19T18:05:00+05:30',conservativeMarginMinutes:-10};
  const first=detectWatchTransition({},old,now);
  const improved={...old,status:'spare',onwardObservedAt:'2026-12-19T17:41:00+05:30',onwardEstimatedDeparture:'2026-12-19T18:25:00+05:30',conservativeMarginMinutes:10};
  const update=detectWatchTransition({...first,result:old},improved,now);
  assert.equal(update.alert.type,'more_time_to_connect');
  assert.match(update.alert.message,/20 minutes/);
  assert.equal(detectWatchTransition({...update,result:improved},improved,now).alert,null);
  const recovery=detectWatchTransition({...update,result:improved},{...improved,onwardObservedAt:'2026-12-19T17:42:00+05:30'},now);
  assert.equal(recovery.alert.type,'recovered');
});

test('push subscription rejects arbitrary or non-HTTPS destinations',()=>{
  const keys={p256dh:'A'.repeat(87),auth:'B'.repeat(22)};
  assert.equal(validatePushSubscription({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys}),true);
  assert.equal(validatePushSubscription({endpoint:'http://localhost/internal',keys}),false);
  assert.equal(validatePushSubscription({endpoint:'https://fcm.googleapis.com.attacker.example/a',keys}),false);
});

test('an old saved journey never sends its spare minutes as a current phone test',()=>{
  const saved={status:'spare',incomingFresh:true,onwardFresh:true,observedAt:now,onwardObservedAt:now,marginMinutes:24,request:{onwardNumber:'14217'},onwardScheduledDeparture:'2026-12-19T19:42:00+05:30'};
  assert.match(testJourneyAlert(saved,Date.parse(now)).title,/24 min spare/);
  const expired=testJourneyAlert(saved,Date.parse(now)+16*60000);
  assert.match(expired.title,/14217: timing unconfirmed/);
  assert.match(expired.message,/scheduled dep 19:42/);
  assert.doesNotMatch(expired.message,/24 min spare/);
});
