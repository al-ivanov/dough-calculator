import { calculate } from "./formula.js";
import {
  PROOF_HOURS,
  fermentElapsed,
  formatClock,
  pauseFerment,
  proofRemaining,
  BAKE_MAX_MINUTES,
  OVEN_MARKS,
  clampBakeMinutes,
  ovenAlertTimes,
  resetFerment,
  sanitizeTimers,
  splitElapsed,
  startFerment,
} from "./timers.js";

const STORAGE_KEY = "testo-settings-v1";
const DIAMETER_MIN = 25;
const DIAMETER_MAX = 51;
const COUNT_MIN = 1;
const COUNT_MAX = 12;

const THICKNESS_LABEL = {
  thin: "тонкое",
  regular: "обычное",
  thick: "толстое",
};

const STEPS = {
  regular: [
    "Охладите воду ниже 16 °C.",
    "Разведите в ней сухие дрожжи.",
    "Всыпьте муку, влейте оливковое масло и месите 2 минуты.",
    "Добавьте сахар и соль на низкой скорости.",
    "Месите ещё 10 минут.",
    "Накройте миску и оставьте тесто на 1–3 часа.",
    "Разделите на шарики и защипните шов снизу.",
    "Уберите в холодильник на 2–4 дня. Лучший срок — 3 дня.",
    "Перед раскаткой достаньте тесто и дайте ему согреться до комнатной температуры.",
  ],
  glutenFree: [
    "Смешайте холодную воду и сухие дрожжи.",
    "Добавьте безглютеновую муку и оливковое масло, месите 2 минуты.",
    "Всыпьте сахар и соль и месите ещё 3–4 минуты.",
    "Поставьте миску в холодильник на 15 минут, чтобы тесто окрепло.",
    "Смажьте руки маслом и сформуйте шарики.",
    "Храните в холодильнике не дольше 48 часов.",
    "Перед раскаткой дайте тесту согреться до комнатной температуры.",
  ],
};

const integerFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const diameterInput = document.getElementById("diameter");
const countInput = document.getElementById("count");
const glutenInput = document.getElementById("gluten");
const miniInput = document.getElementById("mini");
const chips = [...document.querySelectorAll("#diameter-chips button")];
const thicknessInputs = [...document.querySelectorAll('input[name="thickness"]')];
const stepsToggle = document.getElementById("steps-toggle");
const stepsWrap = document.getElementById("steps-wrap");
const copyButton = document.getElementById("copy");
const installButton = document.getElementById("install");
const installDialog = document.getElementById("install-dialog");

let copyResetTimer = 0;

function plural(value, one, few, many) {
  const abs = Math.abs(Math.trunc(value)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last > 1 && last < 5) return few;
  return many;
}

function formatNumber(value, digits) {
  return (digits === 1 ? decimalFormat : integerFormat).format(value);
}

function formatPercent(value) {
  const digits = Number.isInteger(value) ? 0 : 1;
  return `${formatNumber(value, digits)}%`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function inchesPhrase(inches) {
  const rounded = Number(inches.toFixed(1));
  const digits = Number.isInteger(rounded) ? 0 : 1;
  const word = Number.isInteger(rounded) ? plural(rounded, "дюйм", "дюйма", "дюймов") : "дюйма";
  return `${formatNumber(rounded, digits)} ${word}`;
}

function sanitize(raw) {
  const diameter = Math.round(Number(raw?.diameterCm));
  const count = Math.round(Number(raw?.count));
  const thickness = raw?.thickness === "thin" || raw?.thickness === "thick" ? raw.thickness : "regular";
  return {
    diameterCm: clamp(Number.isFinite(diameter) ? diameter : 30, DIAMETER_MIN, DIAMETER_MAX),
    count: clamp(Number.isFinite(count) ? count : 4, COUNT_MIN, COUNT_MAX),
    thickness,
    glutenFree: raw?.glutenFree === true,
    mini: raw?.mini === true,
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return raw ? sanitize(raw) : null;
  } catch {
    return null;
  }
}

function saveSettings(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode can reject storage. The current calculation still shows.
  }
}

function readForm() {
  const selected = thicknessInputs.find((input) => input.checked);
  return sanitize({
    diameterCm: diameterInput.value,
    count: countInput.value,
    thickness: selected ? selected.value : "regular",
    glutenFree: glutenInput.checked,
    mini: miniInput.checked,
  });
}

function applySettings(state) {
  diameterInput.value = String(state.diameterCm);
  countInput.value = String(state.count);
  glutenInput.checked = state.glutenFree;
  miniInput.checked = state.mini;
  for (const input of thicknessInputs) {
    input.checked = input.value === state.thickness;
  }
}

function fillRange(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const ratio = (Number(input.value) - min) / (max - min);
  input.style.setProperty("--fill", `${Math.round(ratio * 1000) / 10}%`);
}

function ingredientsFor(result) {
  return [
    {
      name: result.glutenFree ? "Безглютеновая мука" : "Пшеничная мука",
      note: result.glutenFree ? "Смесь для пиццы" : "Белок 12–14%",
      amount: result.flour,
      digits: 0,
      percent: 100,
    },
    {
      name: "Вода",
      note: "Холодная, ниже 16 °C",
      amount: result.water,
      digits: 0,
      percent: result.hydrationPercent,
    },
    {
      name: "Дрожжи",
      note: "Сухие",
      amount: result.yeast,
      digits: 1,
      percent: 0.4,
    },
    { name: "Соль", note: "", amount: result.salt, digits: 0, percent: 2.5 },
    { name: "Сахар", note: "", amount: result.sugar, digits: 0, percent: 2 },
    { name: "Оливковое масло", note: "", amount: result.oil, digits: 0, percent: 3.3 },
  ];
}

function summaryLine(state) {
  const balls = plural(state.count, "шарик", "шарика", "шариков");
  const base = `${state.count} ${balls} · ${formatNumber(state.diameterCm, 0)} см · ${THICKNESS_LABEL[state.thickness]}`;
  return state.mini ? `${base} · мини` : base;
}

function tipFor(state, result) {
  if (state.mini) {
    const bake = "Уложите тесто в металлическую форму для кексов и пеките при 260 °C 12–15 минут.";
    if (state.glutenFree) {
      return {
        title: "Мини-пицца",
        text: `Безглютеновое тесто липкое. Смажьте руки маслом, прежде чем формовать шарики. ${bake}`,
      };
    }
    return { title: "Мини-пицца", text: bake };
  }
  if (state.glutenFree) {
    return {
      title: "Без глютена",
      text: "Безглютеновое тесто липкое. Смажьте руки маслом, прежде чем формовать шарики.",
    };
  }
  if (result.diameterIn >= 18) {
    return {
      title: "Большая пицца",
      text: `Пицца ${formatNumber(state.diameterCm, 0)} см — большая. Прогрейте камень или сталь 45 минут на максимальной температуре.`,
    };
  }
  if (state.count >= 8) {
    const balls = plural(state.count, "шарик", "шарика", "шариков");
    return {
      title: "Большая партия",
      text: `Сразу разделите тесто на все ${state.count} ${balls}. В холодильнике они лежат до 4 дней.`,
    };
  }
  if (state.thickness === "thick") {
    return {
      title: "Толстая корка",
      text: "Толстую корку пеките при 230 °C примерно 10–12 минут, а не 6–8.",
    };
  }
  if (state.thickness === "thin") {
    return {
      title: "Тонкая корка",
      text: "Тонкая корка готова за 4–5 минут. Не отходите от духовки.",
    };
  }
  return {
    title: "Выпечка",
    text: "Разогрейте печь на максимум. На камне или стали обычная пицца печётся 6–8 минут.",
  };
}

function recipeText(state, result, items, steps) {
  return [
    "Тесто для пиццы",
    summaryLine(state),
    state.glutenFree ? "Без глютена" : "Обычное тесто",
    state.glutenFree ? "В холодильнике до 48 часов" : "Холодная ферментация 2–4 дня",
    "",
    `Шарик: ${formatNumber(result.ball, 0)} г`,
    "",
    ...items.map((item) => `${item.name}: ${formatNumber(item.amount, item.digits)} г`),
    "",
    `Гидратация: ${result.hydrationPercent}%`,
    ...(state.mini ? ["", "Мини-пицца: форма для кексов, 260 °C, 12–15 минут."] : []),
    "",
    "Как замесить",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
  ].join("\n");
}

function renderTable(items) {
  const body = document.getElementById("ingredients");
  body.replaceChildren(
    ...items.map((item) => {
      const row = document.createElement("tr");
      const heading = document.createElement("th");
      heading.scope = "row";
      const name = document.createElement("span");
      name.className = "ing-name";
      name.textContent = item.name;
      heading.append(name);
      if (item.note) {
        const note = document.createElement("span");
        note.className = "ing-note";
        note.textContent = item.note;
        heading.append(note);
      }
      const amount = document.createElement("td");
      amount.textContent = `${formatNumber(item.amount, item.digits)} г`;
      const percent = document.createElement("td");
      percent.textContent = formatPercent(item.percent);
      row.append(heading, amount, percent);
      return row;
    }),
  );
}

function renderSteps(steps) {
  const list = document.getElementById("steps");
  list.replaceChildren(
    ...steps.map((text, index) => {
      const item = document.createElement("li");
      const number = document.createElement("span");
      number.className = "step-num";
      number.textContent = String(index + 1).padStart(2, "0");
      const body = document.createElement("span");
      body.textContent = text;
      item.append(number, body);
      return item;
    }),
  );
}

function render() {
  const state = readForm();
  const result = calculate(state);
  const items = ingredientsFor(result);
  const steps = state.glutenFree ? STEPS.glutenFree : STEPS.regular;
  const tip = tipFor(state, result);

  document.getElementById("diameter-value").textContent = formatNumber(state.diameterCm, 0);
  document.getElementById("count-value").textContent = formatNumber(state.count, 0);
  document.getElementById("diameter-inches").textContent = inchesPhrase(result.diameterIn);
  diameterInput.setAttribute(
    "aria-valuetext",
    `${formatNumber(state.diameterCm, 0)} сантиметров, ${inchesPhrase(result.diameterIn)}`,
  );
  countInput.setAttribute(
    "aria-valuetext",
    `${state.count} ${plural(state.count, "пицца", "пиццы", "пицц")}`,
  );
  fillRange(diameterInput);
  fillRange(countInput);

  for (const chip of chips) {
    chip.setAttribute("aria-pressed", String(Number(chip.dataset.cm) === state.diameterCm));
  }

  document.getElementById("stat-ball").textContent = formatNumber(result.ball, 0);
  document.getElementById("stat-flour").textContent = formatNumber(result.flour, 0);
  document.getElementById("stat-water").textContent = formatNumber(result.water, 0);
  document.getElementById("stat-hydration").textContent = formatNumber(result.hydrationPercent, 0);
  renderTable(items);

  document.getElementById("pill-type").textContent = state.glutenFree ? "Без глютена" : "Обычное тесто";
  document.getElementById("pill-ferment").textContent = state.glutenFree
    ? "В холодильнике до 48 часов"
    : "Холодная ферментация 2–4 дня";
  document.getElementById("pill-summary").textContent = summaryLine(state);

  document.getElementById("tip-title").textContent = tip.title;
  document.getElementById("tip-text").textContent = tip.text;
  document.getElementById("steps-title").textContent = state.glutenFree ? "Как замесить без глютена" : "Как замесить";
  document.getElementById("steps-hint").textContent = `${steps.length} ${plural(steps.length, "шаг", "шага", "шагов")}`;
  renderSteps(steps);
  document.getElementById("recipe-text").textContent = recipeText(state, result, items, steps);
}

function onEdit() {
  const state = readForm();
  applySettings(state);
  saveSettings(state);
  render();
}

function setStepsOpen(open) {
  stepsToggle.setAttribute("aria-expanded", String(open));
  stepsWrap.hidden = !open;
}

async function copyRecipe() {
  const text = document.getElementById("recipe-text").textContent;
  const original = "Скопировать";
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.append(area);
      area.select();
      const copied = document.execCommand("copy");
      area.remove();
      if (!copied) throw new Error("copy failed");
    }
    copyButton.textContent = "Скопировано";
  } catch {
    copyButton.textContent = "Не вышло скопировать";
  }
  window.clearTimeout(copyResetTimer);
  copyResetTimer = window.setTimeout(() => {
    copyButton.textContent = original;
  }, 2000);
}

function setupInstall() {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (standalone) {
    installButton.hidden = true;
    return;
  }

  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
  });

  installButton.addEventListener("click", async () => {
    if (!deferredPrompt) {
      const ios =
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      document.getElementById("install-ios").hidden = !ios;
      document.getElementById("install-other").hidden = ios;
      installDialog.showModal();
      return;
    }
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
  });

  document.getElementById("install-close").addEventListener("click", () => {
    installDialog.close();
  });
}

diameterInput.addEventListener("input", onEdit);
countInput.addEventListener("input", onEdit);
glutenInput.addEventListener("change", onEdit);
miniInput.addEventListener("change", onEdit);
for (const input of thicknessInputs) input.addEventListener("change", onEdit);
for (const chip of chips) {
  chip.addEventListener("click", () => {
    diameterInput.value = chip.dataset.cm;
    onEdit();
  });
}
stepsToggle.addEventListener("click", () => {
  setStepsOpen(stepsToggle.getAttribute("aria-expanded") !== "true");
});
copyButton.addEventListener("click", () => {
  copyRecipe();
});
document.getElementById("print").addEventListener("click", () => {
  window.print();
});

const stored = loadSettings();
if (stored) applySettings(stored);
render();
setupInstall();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.error(error);
  });
}

const TIMERS_KEY = "testo-timers-v1";
const proofClock = document.getElementById("proof-clock");
const proofStatus = document.getElementById("proof-status");
const fermentDays = document.getElementById("ferment-days");
const fermentHms = document.getElementById("ferment-hms");
const proofHourButtons = [...document.querySelectorAll("#proof-hours button")];
const fermentStart = document.getElementById("ferment-start");
const fermentPause = document.getElementById("ferment-pause");
const ovenClock = document.getElementById("oven-clock");
const ovenStatus = document.getElementById("oven-status");
const ovenStart = document.getElementById("oven-start");
const ovenPause = document.getElementById("oven-pause");
const bakeHours = document.getElementById("bake-hours");
const bakeMinutesInput = document.getElementById("bake-minutes");
const bakeClock = document.getElementById("bake-clock");
const bakeStatus = document.getElementById("bake-status");
const bakeStart = document.getElementById("bake-start");

let timers = loadTimers();

function loadTimers() {
  try {
    return sanitizeTimers(JSON.parse(localStorage.getItem(TIMERS_KEY) || "null"));
  } catch {
    return sanitizeTimers(null);
  }
}

function saveTimers() {
  try {
    localStorage.setItem(TIMERS_KEY, JSON.stringify(timers));
  } catch {
    // The clocks still run for this visit if storage is blocked.
  }
}

function renderTimers() {
  const now = Date.now();
  const remaining = proofRemaining(timers.proof.endsAt, now);
  proofClock.classList.toggle("is-done", remaining === 0);
  if (remaining == null) {
    proofClock.textContent = formatClock(timers.proof.hours * 60 * 60 * 1000);
    proofStatus.textContent = "";
  } else if (remaining === 0) {
    proofClock.textContent = "Пора в холодильник";
    proofStatus.textContent = timers.proof.notify === "failed" ? "Уведомление не запланировано." : "";
  } else {
    proofClock.textContent = formatClock(remaining);
    proofStatus.textContent =
      timers.proof.notify === "scheduled"
        ? "Уведомление придёт, когда время выйдет."
        : timers.proof.notify === "failed"
          ? "Уведомление не запланировано."
          : "";
  }

  for (const button of proofHourButtons) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.hours) === timers.proof.hours));
  }

  const elapsed = splitElapsed(fermentElapsed(timers.ferment, now));
  fermentDays.textContent = elapsed.daysLabel;
  fermentHms.textContent = elapsed.clock;
  fermentStart.disabled = timers.ferment.running;
  fermentPause.disabled = !timers.ferment.running;

  const ovenElapsed = fermentElapsed(timers.oven, now);
  ovenClock.textContent = formatClock(ovenElapsed);
  ovenClock.classList.toggle("is-done", timers.oven.running && ovenElapsed >= OVEN_MARKS[0].at);
  ovenStatus.textContent = ovenStatusText(timers.oven, ovenElapsed);
  ovenStart.disabled = timers.oven.running;
  ovenPause.disabled = !timers.oven.running;

  const bakeRemaining = proofRemaining(timers.bake.endsAt, now);
  const bakeRunning = bakeRemaining != null && bakeRemaining > 0;
  bakeClock.classList.toggle("is-done", bakeRemaining === 0);
  if (bakeRemaining == null) {
    bakeClock.textContent = formatClock(timers.bake.minutes * 60 * 1000);
    bakeStatus.textContent = "";
  } else if (bakeRemaining === 0) {
    bakeClock.textContent = "Пицца готова";
    bakeStatus.textContent = timers.bake.notify === "failed" ? "Уведомление не запланировано." : "";
  } else {
    bakeClock.textContent = formatClock(bakeRemaining);
    bakeStatus.textContent =
      timers.bake.notify === "scheduled"
        ? "Уведомление придёт, когда время выйдет."
        : timers.bake.notify === "failed"
          ? "Уведомление не запланировано."
          : "";
  }
  if (document.activeElement !== bakeHours) bakeHours.value = String(Math.floor(timers.bake.minutes / 60));
  if (document.activeElement !== bakeMinutesInput) bakeMinutesInput.value = String(timers.bake.minutes % 60);
  bakeHours.disabled = bakeRunning;
  bakeMinutesInput.disabled = bakeRunning;
  bakeStart.disabled = timers.bake.minutes < 1;
}

function rememberBakeDuration() {
  if (timers.bake.endsAt != null && proofRemaining(timers.bake.endsAt, Date.now()) > 0) return;
  let hours = Math.round(Number(bakeHours.value));
  let minutes = Math.round(Number(bakeMinutesInput.value));
  if (!Number.isFinite(hours)) hours = 0;
  if (!Number.isFinite(minutes)) minutes = 0;
  hours = Math.min(5, Math.max(0, hours));
  minutes = Math.min(59, Math.max(0, minutes));
  if (hours * 60 + minutes > BAKE_MAX_MINUTES) minutes = 0;
  timers.bake.minutes = clampBakeMinutes(hours * 60 + minutes);
  saveTimers();
  renderTimers();
}

function ovenStatusText(timer, elapsed) {
  if (!timer.running) return "";
  if (elapsed >= OVEN_MARKS[1].at) return "Духовка греется больше часа.";
  if (timer.notify === "failed") return "Уведомления не запланированы.";
  if (timer.notify !== "scheduled") return "";
  if (elapsed >= OVEN_MARKS[0].at) return "Уведомление придёт, когда пройдёт час.";
  return "Уведомления придут через 45 минут и через час.";
}

function urlBase64ToUint8Array(value) {
  const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function withTimeout(promise, milliseconds) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error("timeout")), milliseconds);
    }),
  ]);
}

async function currentSubscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const registration = await withTimeout(navigator.serviceWorker.ready, 8000);
  return registration.pushManager.getSubscription();
}

async function subscribeForPush() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("unsupported");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("permission");
  const registration = await withTimeout(navigator.serviceWorker.ready, 8000);
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  const response = await fetch("./api/vapid-public-key");
  if (!response.ok) throw new Error("key");
  const { publicKey } = await response.json();
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
}

async function scheduleNotification(endsAt, id) {
  const subscription = await subscribeForPush();
  const response = await fetch("./api/schedule", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ subscription, endsAt, secret: timers.secret, id }),
  });
  if (!response.ok) throw new Error("schedule");
}

async function cancelNotification(id) {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await fetch("./api/cancel", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint, secret: timers.secret, id }),
  });
}

let ovenSync = 0;

async function syncOvenNotifications(timer) {
  const generation = ++ovenSync;
  const marks = ovenAlertTimes(timer, Date.now());
  try {
    for (const mark of OVEN_MARKS) {
      if (generation !== ovenSync) return;
      await cancelNotification(mark.id);
    }
    for (const mark of marks) {
      if (generation !== ovenSync) return;
      await scheduleNotification(mark.endsAt, mark.id);
    }
    if (generation !== ovenSync) {
      for (const mark of OVEN_MARKS) cancelNotification(mark.id).catch(() => {});
      return;
    }
    timers.oven.notify = marks.length === 0 ? "off" : "scheduled";
  } catch {
    if (generation !== ovenSync) return;
    timers.oven.notify = "failed";
  }
  saveTimers();
  renderTimers();
}

function stopOvenNotifications() {
  ovenSync += 1;
  timers.oven.notify = "off";
  for (const mark of OVEN_MARKS) {
    cancelNotification(mark.id).catch(() => {});
  }
}

function setupTimers() {
  for (const button of proofHourButtons) {
    button.addEventListener("click", () => {
      const hours = Number(button.dataset.hours);
      if (!PROOF_HOURS.includes(hours)) return;
      timers.proof.hours = hours;
      saveTimers();
      renderTimers();
    });
  }

  document.getElementById("proof-start").addEventListener("click", () => {
    timers.proof.endsAt = Date.now() + timers.proof.hours * 60 * 60 * 1000;
    timers.proof.notify = "off";
    saveTimers();
    renderTimers();
    const endsAt = timers.proof.endsAt;
    scheduleNotification(endsAt, "proof")
      .then(() => {
        if (timers.proof.endsAt !== endsAt) return;
        timers.proof.notify = "scheduled";
        saveTimers();
        renderTimers();
      })
      .catch(() => {
        if (timers.proof.endsAt !== endsAt) return;
        timers.proof.notify = "failed";
        saveTimers();
        renderTimers();
      });
  });

  document.getElementById("proof-reset").addEventListener("click", () => {
    timers.proof.endsAt = null;
    timers.proof.notify = "off";
    saveTimers();
    renderTimers();
    cancelNotification("proof").catch(() => {
      // The countdown is already cleared on this phone.
    });
  });

  fermentStart.addEventListener("click", () => {
    timers.ferment = startFerment(timers.ferment, Date.now());
    saveTimers();
    renderTimers();
  });
  fermentPause.addEventListener("click", () => {
    timers.ferment = pauseFerment(timers.ferment, Date.now());
    saveTimers();
    renderTimers();
  });
  document.getElementById("ferment-reset").addEventListener("click", () => {
    timers.ferment = resetFerment();
    saveTimers();
    renderTimers();
  });

  ovenStart.addEventListener("click", () => {
    timers.oven = { ...startFerment(timers.oven, Date.now()), notify: "off" };
    saveTimers();
    renderTimers();
    syncOvenNotifications(timers.oven);
  });
  ovenPause.addEventListener("click", () => {
    timers.oven = { ...pauseFerment(timers.oven, Date.now()), notify: "off" };
    stopOvenNotifications();
    saveTimers();
    renderTimers();
  });
  document.getElementById("oven-reset").addEventListener("click", () => {
    timers.oven = { ...resetFerment(), notify: "off" };
    stopOvenNotifications();
    saveTimers();
    renderTimers();
  });

  bakeHours.addEventListener("change", rememberBakeDuration);
  bakeMinutesInput.addEventListener("change", rememberBakeDuration);
  bakeStart.addEventListener("click", () => {
    rememberBakeDuration();
    if (timers.bake.minutes < 1) return;
    timers.bake.endsAt = Date.now() + timers.bake.minutes * 60 * 1000;
    timers.bake.notify = "off";
    saveTimers();
    renderTimers();
    const endsAt = timers.bake.endsAt;
    scheduleNotification(endsAt, "bake")
      .then(() => {
        if (timers.bake.endsAt !== endsAt) return;
        timers.bake.notify = "scheduled";
        saveTimers();
        renderTimers();
      })
      .catch(() => {
        if (timers.bake.endsAt !== endsAt) return;
        timers.bake.notify = "failed";
        saveTimers();
        renderTimers();
      });
  });
  document.getElementById("bake-reset").addEventListener("click", () => {
    timers.bake.endsAt = null;
    timers.bake.notify = "off";
    saveTimers();
    renderTimers();
    cancelNotification("bake").catch(() => {
      // The countdown is already cleared on this phone.
    });
  });

  renderTimers();
  window.setInterval(renderTimers, 1000);
  document.addEventListener("visibilitychange", renderTimers);
}

function setupWakeLock() {
  const input = document.getElementById("wake-lock");
  const restoreInput = document.getElementById("wake-lock-restore");
  const note = document.getElementById("wake-lock-note");
  const idleNote = "Экран не погаснет, пока эта страница на виду.";
  let sentinel = null;
  let releasedByUser = false;

  function rememberAwake(value) {
    timers.keepAwake = value;
    input.checked = value;
    saveTimers();
  }

  async function acquire(fromUser) {
    if (!timers.keepAwake || !("wakeLock" in navigator) || document.visibilityState !== "visible" || sentinel) return;
    try {
      sentinel = await navigator.wakeLock.request("screen");
      sentinel.addEventListener("release", () => {
        sentinel = null;
        if (releasedByUser || document.visibilityState === "hidden") return;
        rememberAwake(false);
      });
      note.textContent = idleNote;
    } catch {
      sentinel = null;
      if (!fromUser) return;
      rememberAwake(false);
      const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
      const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
      note.textContent =
        installed && iphone
          ? "На iPhone это работает в Safari. Приложение с экрана «Домой» экран пока не удерживает."
          : "Браузер не дал держать экран включённым.";
    }
  }

  async function release() {
    const current = sentinel;
    sentinel = null;
    if (!current) return;
    releasedByUser = true;
    try {
      await current.release();
    } catch {
      // The browser already dropped the lock.
    }
    releasedByUser = false;
  }

  if (!("wakeLock" in navigator)) {
    input.disabled = true;
    restoreInput.disabled = true;
    note.textContent = "Этот браузер не умеет держать экран включённым.";
    return;
  }

  input.checked = timers.keepAwake;
  restoreInput.checked = timers.restoreWakeLock;
  input.addEventListener("change", () => {
    timers.keepAwake = input.checked;
    saveTimers();
    if (input.checked) {
      acquire(true);
      return;
    }
    note.textContent = idleNote;
    release();
  });
  restoreInput.addEventListener("change", () => {
    timers.restoreWakeLock = restoreInput.checked;
    saveTimers();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (timers.restoreWakeLock && !timers.keepAwake) rememberAwake(true);
    if (!timers.keepAwake) return;
    acquire(false).then(() => {
      if (sentinel) note.textContent = idleNote;
    });
  });

  if (timers.keepAwake) acquire(false);
}

const TABS = ["info", "timers", "settings"];
const TAB_KEY = "testo-tab-v1";

function tabNameFromLocation() {
  const hash = location.hash.replace("#", "");
  if (TABS.includes(hash)) return hash;
  try {
    const stored = localStorage.getItem(TAB_KEY);
    if (TABS.includes(stored)) return stored;
  } catch {
    // The first tab stays selected if storage is blocked.
  }
  return "info";
}

function applyTab(name) {
  const tab = TABS.includes(name) ? name : "info";
  for (const button of document.querySelectorAll(".dock [role='tab']")) {
    const selected = button.dataset.tab === tab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== tab;
  }
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // The selected tab still changes for this visit.
  }
  return tab;
}

function setupTabs() {
  const initial = applyTab(tabNameFromLocation());
  if (location.hash !== `#${initial}`) history.replaceState(null, "", `#${initial}`);
  document.querySelector(".dock").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (!button) return;
    const tab = applyTab(button.dataset.tab);
    if (location.hash !== `#${tab}`) history.pushState(null, "", `#${tab}`);
  });
  window.addEventListener("popstate", () => applyTab(tabNameFromLocation()));
}

const THEME_KEY = "testo-theme-v1";
const THEMES = ["dark", "light", "auto"];

function storedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (THEMES.includes(value)) return value;
  } catch {
    // Automatic follows the system when storage is blocked.
  }
  return "auto";
}

function applyTheme(theme) {
  const next = THEMES.includes(theme) ? theme : "auto";
  document.documentElement.dataset.theme = next;
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = next === "dark" || (next === "auto" && systemDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0e0c0a" : "#241c16");
  for (const input of document.querySelectorAll('#theme-options input[name="theme"]')) {
    input.checked = input.value === next;
  }
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // The chosen theme still applies until the page is closed.
  }
}

function setupTheme() {
  applyTheme(document.documentElement.dataset.theme || storedTheme());
  document.getElementById("theme-options").addEventListener("change", (event) => {
    if (event.target.name !== "theme") return;
    applyTheme(event.target.value);
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (document.documentElement.dataset.theme === "auto") applyTheme("auto");
  });
}

setupTimers();
setupWakeLock();
setupTabs();
setupTheme();
