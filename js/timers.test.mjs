import assert from "node:assert/strict";
import test from "node:test";
import {
  dayLabel,
  fermentElapsed,
  formatClock,
  pauseFerment,
  splitElapsed,
  proofRemaining,
  resetFerment,
  isDeviceSecret,
  clampBakeMinutes,
  ovenAlertTimes,
  sanitizeTimers,
  startFerment,
} from "./timers.js";

test("formatClock keeps hours beyond a day", () => {
  assert.equal(formatClock(0), "00:00:00");
  assert.equal(formatClock(3661000), "01:01:01");
  assert.equal(formatClock(26 * 3600 * 1000), "26:00:00");
});

test("ferment clock shows whole days separately", () => {
  assert.equal(dayLabel(0), "0 дней");
  assert.equal(dayLabel(1), "1 день");
  assert.equal(dayLabel(2), "2 дня");
  assert.equal(dayLabel(5), "5 дней");
  assert.equal(dayLabel(11), "11 дней");
  assert.equal(dayLabel(21), "21 день");
  assert.equal(dayLabel(22), "22 дня");
  assert.deepEqual(splitElapsed(0), { daysLabel: "0 дней", clock: "00:00:00" });
  assert.deepEqual(splitElapsed(26 * 3600 * 1000 + 1000), { daysLabel: "1 день", clock: "02:00:01" });
});

test("proof remaining is never negative", () => {
  assert.equal(proofRemaining(null, 1000), null);
  assert.equal(proofRemaining(5000, 1000), 4000);
  assert.equal(proofRemaining(5000, 9000), 0);
});

test("ferment pauses without adding closed time", () => {
  const started = startFerment({ accumulatedMs: 0, startedAt: null, running: false }, 1_000);
  assert.equal(fermentElapsed(started, 11_000), 10_000);
  const paused = pauseFerment(started, 11_000);
  assert.equal(fermentElapsed(paused, 999_000), 10_000);
  const resumed = startFerment(paused, 1_000_000);
  assert.equal(fermentElapsed(resumed, 1_004_000), 14_000);
});

test("reset clears the stopwatch", () => {
  assert.deepEqual(resetFerment(), { accumulatedMs: 0, startedAt: null, running: false });
});

test("sanitize remembers whether the screen should stay on", () => {
  assert.equal(sanitizeTimers(null).keepAwake, false);
  assert.equal(sanitizeTimers(null).restoreWakeLock, false);
  assert.equal(sanitizeTimers({ keepAwake: true, restoreWakeLock: true }).restoreWakeLock, true);
  assert.equal(sanitizeTimers({ keepAwake: "yes" }).keepAwake, false);
});

test("sanitize keeps the same phone secret", () => {
  const timers = sanitizeTimers(null);
  assert.equal(isDeviceSecret(timers.secret), true);
  assert.equal(sanitizeTimers(timers).secret, timers.secret);
  const stored = "c".repeat(43);
  assert.equal(sanitizeTimers({ secret: stored }).secret, stored);
});

test("oven alerts follow the running stopwatch", () => {
  const started = startFerment({ accumulatedMs: 0, startedAt: null, running: false }, 1_000);
  const marks = ovenAlertTimes(started, 1_000);
  assert.deepEqual(
    marks.map((mark) => mark.id),
    ["oven-45", "oven-60"],
  );
  assert.equal(marks[0].endsAt, 1_000 + 45 * 60 * 1000);
  assert.equal(marks[1].endsAt, 1_000 + 60 * 60 * 1000);
  const later = { ...started, accumulatedMs: 50 * 60 * 1000, startedAt: 9_000 };
  assert.deepEqual(
    ovenAlertTimes(later, 9_000).map((mark) => mark.id),
    ["oven-60"],
  );
  assert.equal(ovenAlertTimes(later, 9_000)[0].endsAt, 9_000 + 10 * 60 * 1000);
  assert.deepEqual(ovenAlertTimes({ ...started, running: false, startedAt: null }, 9_000), []);
});

test("bake time is at most five hours", () => {
  assert.equal(clampBakeMinutes(8), 8);
  assert.equal(clampBakeMinutes(0), 0);
  assert.equal(clampBakeMinutes(12.6), 13);
  assert.equal(clampBakeMinutes(999), 300);
  assert.equal(clampBakeMinutes("nope"), 8);
  assert.equal(sanitizeTimers({ bake: { minutes: 12, endsAt: 40, notify: "scheduled" } }).bake.minutes, 12);
  assert.equal(sanitizeTimers(null).bake.minutes, 8);
});

test("sanitize keeps the oven stopwatch", () => {
  const timers = sanitizeTimers({
    oven: { accumulatedMs: 1000, startedAt: 50, running: true, notify: "scheduled" },
  });
  assert.equal(timers.oven.running, true);
  assert.equal(timers.oven.notify, "scheduled");
  assert.equal(sanitizeTimers({ oven: { notify: "later" } }).oven.notify, "off");
});

test("sanitize drops a pause that was stored as running", () => {
  const timers = sanitizeTimers({
    proof: { hours: 3, endsAt: 50, notify: "scheduled" },
    ferment: { accumulatedMs: 20, running: true },
  });
  assert.equal(timers.proof.hours, 3);
  assert.equal(timers.ferment.running, false);
  assert.equal(timers.ferment.accumulatedMs, 20);
});
