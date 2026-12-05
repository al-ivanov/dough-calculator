export const MAX_JOBS = 8;
export const MAX_PUSH_FAILURES = 5;

export const NOTIFICATIONS = {
  proof: "Расстойка закончилась. Тесто можно убирать в холодильник.",
  "oven-45": "Духовка греется уже 45 минут.",
  "oven-60": "Духовка греется уже час.",
  bake: "Выпечка закончилась. Пиццу можно доставать.",
};

export function notificationId(job) {
  return job?.id || "proof";
}

export function isNotificationId(id) {
  return Object.hasOwn(NOTIFICATIONS, id);
}

export function scheduleJob(jobs, subscription, endsAt, secret, id = "proof", limit = MAX_JOBS) {
  if (!isNotificationId(id)) return { ok: false, reason: "bad", jobs };
  const owned = jobs.filter((job) => job.subscription.endpoint === subscription.endpoint);
  if (owned.some((job) => job.secret && job.secret !== secret)) {
    return { ok: false, reason: "forbidden", jobs };
  }
  const existing = owned.find((job) => notificationId(job) === id);
  const phones = new Set(jobs.map((job) => job.subscription.endpoint));
  if (!existing && !phones.has(subscription.endpoint) && phones.size >= limit) {
    return { ok: false, reason: "full", jobs };
  }
  const next = jobs.filter(
    (job) => job.subscription.endpoint !== subscription.endpoint || notificationId(job) !== id,
  );
  next.push({ subscription, endsAt, secret, id, failures: 0 });
  return { ok: true, jobs: next };
}

export function cancelJob(jobs, endpoint, secret, id) {
  return jobs.filter((job) => {
    if (job.subscription.endpoint !== endpoint || job.secret !== secret) return true;
    return id != null && notificationId(job) !== id;
  });
}

export function dueJobs(jobs, now) {
  return jobs.filter((job) => !job.sent && job.endsAt <= now);
}

export function recordFailure(jobs, endpoint, id) {
  return jobs.flatMap((job) => {
    if (job.subscription.endpoint !== endpoint || notificationId(job) !== id) return [job];
    const failures = (job.failures || 0) + 1;
    if (failures >= MAX_PUSH_FAILURES) return [];
    return [{ ...job, failures }];
  });
}
