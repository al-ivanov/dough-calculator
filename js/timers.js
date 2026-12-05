export const PROOF_HOURS = [1, 2, 3, 4];

export function defaultTimers() {
  return {
    secret: null,
    proof: { hours: 2, endsAt: null, notify: "off" },
    ferment: { accumulatedMs: 0, startedAt: null, running: false },
    oven: { accumulatedMs: 0, startedAt: null, running: false, notify: "off" },
    bake: { minutes: 8, endsAt: null, notify: "off" },
  };
}

export const BAKE_MAX_MINUTES = 5 * 60;

export function clampBakeMinutes(value) {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes)) return 8;
  return Math.min(BAKE_MAX_MINUTES, Math.max(0, minutes));
}

export const OVEN_MARKS = [
  { id: "oven-45", at: 45 * 60 * 1000 },
  { id: "oven-60", at: 60 * 60 * 1000 },
];

function stopwatch(raw) {
  const accumulatedMs = Number.isFinite(raw?.accumulatedMs) && raw.accumulatedMs >= 0 ? raw.accumulatedMs : 0;
  const running = raw?.running === true && Number.isFinite(raw?.startedAt);
  return {
    accumulatedMs,
    startedAt: running ? raw.startedAt : null,
    running,
  };
}

export function ovenAlertTimes(timer, now) {
  if (!timer?.running || timer.startedAt == null) return [];
  const elapsed = fermentElapsed(timer, now);
  const accumulated = timer.accumulatedMs || 0;
  return OVEN_MARKS.filter((mark) => elapsed < mark.at).map((mark) => ({
    id: mark.id,
    endsAt: timer.startedAt + (mark.at - accumulated),
  }));
}

export function isDeviceSecret(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function createDeviceSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function formatClock(milliseconds) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function dayLabel(days) {
  const mod10 = days % 10;
  const mod100 = days % 100;
  if (mod10 === 1 && mod100 !== 11) return `${days} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${days} дня`;
  return `${days} дней`;
}

export function splitElapsed(milliseconds) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(total / 86400);
  return {
    daysLabel: dayLabel(days),
    clock: formatClock((total % 86400) * 1000),
  };
}

export function proofRemaining(endsAt, now) {
  if (endsAt == null) return null;
  return Math.max(0, endsAt - now);
}

export function fermentElapsed(timer, now) {
  const base = timer.accumulatedMs || 0;
  if (!timer.running || timer.startedAt == null) return base;
  return base + Math.max(0, now - timer.startedAt);
}

export function startFerment(timer, now) {
  if (timer.running) return timer;
  return {
    accumulatedMs: timer.accumulatedMs || 0,
    startedAt: now,
    running: true,
  };
}

export function pauseFerment(timer, now) {
  return {
    accumulatedMs: fermentElapsed(timer, now),
    startedAt: null,
    running: false,
  };
}

export function resetFerment() {
  return { accumulatedMs: 0, startedAt: null, running: false };
}

export function sanitizeTimers(raw) {
  const fallback = defaultTimers();
  const hours = PROOF_HOURS.includes(raw?.proof?.hours) ? raw.proof.hours : fallback.proof.hours;
  const endsAt = Number.isFinite(raw?.proof?.endsAt) ? raw.proof.endsAt : null;
  const notify = raw?.proof?.notify === "scheduled" || raw?.proof?.notify === "failed" ? raw.proof.notify : "off";
  const ovenNotify = raw?.oven?.notify === "scheduled" || raw?.oven?.notify === "failed" ? raw.oven.notify : "off";
  const bakeNotify = raw?.bake?.notify === "scheduled" || raw?.bake?.notify === "failed" ? raw.bake.notify : "off";
  const bakeEndsAt = Number.isFinite(raw?.bake?.endsAt) ? raw.bake.endsAt : null;
  return {
    secret: isDeviceSecret(raw?.secret) ? raw.secret : createDeviceSecret(),
    keepAwake: raw?.keepAwake === true,
    restoreWakeLock: raw?.restoreWakeLock === true,
    proof: { hours, endsAt, notify },
    ferment: stopwatch(raw?.ferment),
    oven: { ...stopwatch(raw?.oven), notify: ovenNotify },
    bake: {
      minutes: raw?.bake && "minutes" in raw.bake ? clampBakeMinutes(raw.bake.minutes) : 8,
      endsAt: bakeEndsAt,
      notify: bakeNotify,
    },
  };
}
