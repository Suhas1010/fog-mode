const MINUTE = 60_000;
const instant = value => typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
const dated = value => new Date(value + 330 * MINUTE).toISOString().replace(/\.\d{3}Z$/, '+05:30');

export class InputError extends Error {}

export function evaluate(fixture, input) {
  const { incomingId, onwardId, transferMinutes, scenario, safetyBufferMinutes=0 } = input ?? {};
  if (!Number.isInteger(transferMinutes) || transferMinutes < 1 || transferMinutes > 60) throw new InputError('Walking time must be a whole number from 1 to 60.');
  if (!Number.isInteger(safetyBufferMinutes) || safetyBufferMinutes < 0 || safetyBufferMinutes > 60) throw new InputError('Safety buffer must be a whole number from 0 to 60.');
  const requiredTransferMinutes=transferMinutes+safetyBufferMinutes;
  if (!Object.hasOwn(fixture.clockByScenario, scenario)) throw new InputError('Unknown replay scenario.');
  const incoming = fixture.services.find(service => service.id === incomingId && service.kind === 'incoming');
  const onward = fixture.services.find(service => service.id === onwardId && service.kind === 'onward');
  if (!incoming || !onward) throw new InputError('Select two known services.');
  if (incoming.destination !== onward.origin || instant(onward.scheduledDeparture) < instant(incoming.scheduledArrival)) throw new InputError('These services do not form a valid connection.');
  const clock = fixture.clockByScenario[scenario];
  const now = instant(clock);
  const reports = fixture.reportsByScenario[scenario] ?? [];
  const reportFor = id => reports.filter(report => report.serviceId === id && Number.isFinite(instant(report.observedAt)) && instant(report.observedAt) <= now).sort((a,b) => instant(b.observedAt) - instant(a.observedAt))[0];
  const first = reportFor(incoming.id);
  const second = reportFor(onward.id);
  const eta = Number.isFinite(instant(first?.estimatedArrival)) ? first.estimatedArrival : null;
  const estimatedDeparture = Number.isFinite(instant(second?.estimatedDeparture)) ? second.estimatedDeparture : null;
  const onwardDeparture = estimatedDeparture ?? onward.scheduledDeparture;
  const platform = eta ? instant(eta) + requiredTransferMinutes * MINUTE : null;
  const age = first ? (now - instant(first.observedAt)) / MINUTE : null;
  const onwardAge = second ? (now - instant(second.observedAt)) / MINUTE : null;
  const incomingFresh=Boolean(eta&&age!==null&&age<=15);
  const onwardFresh=Boolean(estimatedDeparture&&onwardAge!==null&&onwardAge<=15);
  const live=fixture.simulated===false;
  // A stale delayed departure must never provide extra transfer time. Fall back to the timetable.
  const conservativeDeparture=live&&!onwardFresh ? onward.scheduledDeparture : onwardDeparture;
  const rawMargin=platform===null?null:(instant(onwardDeparture)-platform)/MINUTE;
  const margin=platform===null?null:(instant(conservativeDeparture)-platform)/MINUTE;
  const stale = age > 15 || (estimatedDeparture && onwardAge > 15);
  const confirmedCancellation=Boolean(incoming.cancelled || first?.cancelled || onward.cancelled || second?.cancelled);
  const confirmedDeparture=Boolean(onward.departed || second?.departed);
  let status = margin === null ? 'unknown' : stale || (live&&(!incomingFresh||!onwardFresh)) ? 'uncertain' : margin < 0 ? 'at_risk' : margin < 5 ? 'tight' : 'spare';
  if (confirmedCancellation) status = 'cancelled';
  else if (confirmedDeparture) status = 'departed';
  else if (instant(onwardDeparture) < now) status = 'check_departure';

  const skipped = [];
  const candidates = fixture.services.filter(service => service.kind === 'onward' && service.id !== onward.id && service.origin === onward.origin && service.destination === onward.destination).map(service => {
    const report = reportFor(service.id);
    return { service, report, departure: Number.isFinite(instant(report?.estimatedDeparture)) ? report.estimatedDeparture : service.scheduledDeparture };
  }).filter(candidate => instant(candidate.departure) > instant(onwardDeparture)).sort((a,b) => instant(a.departure) - instant(b.departure));
  let backup = null;
  for (const { service, report, departure } of candidates) {
    let reason = null;
    if (service.cancelled || report?.cancelled) reason = 'Cancelled';
    else if (service.departed || report?.departed || instant(departure) < now) reason = 'Already departed or scheduled time passed';
    else if (platform !== null && instant(departure) < platform) reason = 'Too early to reach the platform';
    if (reason) { skipped.push({serviceId: service.id, departure, reason}); continue; }
    backup = {serviceId: service.id, origin: service.origin, destination: service.destination, departure, additionalWaitMinutes: (instant(departure) - instant(onwardDeparture)) / MINUTE, provisional: Boolean(stale || !eta || status === 'cancelled')};
    break;
  }
  return {status, incomingId, onwardId, marginMinutes: margin, rawMarginMinutes:rawMargin, conservativeMarginMinutes:live&&!incomingFresh?null:margin, transferMinutes,safetyBufferMinutes,requiredTransferMinutes, incomingEta: eta,incomingEstimatedArrival:eta,incomingScheduledArrival:incoming.scheduledArrival, earliestPlatformArrival: platform === null ? null : dated(platform), onwardDeparture, onwardEstimatedDeparture:estimatedDeparture,onwardScheduledDeparture:onward.scheduledDeparture,conservativeDeparture,departureEstimated: Boolean(estimatedDeparture),incomingFresh,onwardFresh,confirmedCancellation,confirmedDeparture,observedAt: first?.observedAt ?? null, reportAgeMinutes: age, onwardObservedAt: second?.observedAt ?? null, onwardReportAgeMinutes: onwardAge, backup, skipped, clock, source:fixture.source ?? 'Simulated update', reason:first?.reason ?? null, simulated:fixture.simulated !== false};
}
