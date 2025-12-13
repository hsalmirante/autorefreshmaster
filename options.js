function fmtTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function clampIntervalSec(v) {
  if (!Number.isFinite(v)) return 5;
  return Math.min(86400, Math.max(1, Math.floor(v)));
}

async function send(type, payload) {
  return await chrome.runtime.sendMessage({ type, ...payload });
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function setStatusUI({ enabled, intervalSec, nextRunAt }) {
  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");
  const nextRun = document.getElementById("nextRun");
  const playIcon = document.getElementById("playIcon");

  if (enabled) {
    statusDot.classList.add("on");
    statusText.textContent = "Ativo";
    playIcon.classList.add("pause");
  } else {
    statusDot.classList.remove("on");
    statusText.textContent = "Parado";
    playIcon.classList.remove("pause");
  }

  nextRun.textContent = `Próxima atualização: ${fmtTime(nextRunAt)}`;

  const intervalEl = document.getElementById("intervalValue");
  if (document.activeElement !== intervalEl) {
    intervalEl.value = String(intervalSec ?? 5);
  }
}

function setActiveChip(sec) {
  const chips = document.querySelectorAll(".chip");
  for (const chip of chips) {
    const v = Number(chip.getAttribute("data-sec"));
    if (v === sec) chip.classList.add("active");
    else chip.classList.remove("active");
  }
}

async function loadGlobalOptions() {
  const res = await send("GET_GLOBAL_OPTIONS", {});
  return res?.options ?? {};
}

async function saveGlobalOptions(next) {
  await send("SET_GLOBAL_OPTIONS", { options: next });
}

function readToggleState() {
  return {
    softReload: Boolean(document.getElementById("optSoftReload").checked),
    allPages: Boolean(document.getElementById("optAllPages").checked),
    randomInterval: Boolean(document.getElementById("optRandom").checked),
    clearCache: Boolean(document.getElementById("optClearCache").checked),
    longCounter: Boolean(document.getElementById("optLongCounter").checked),
    notify: Boolean(document.getElementById("optNotify").checked),
    notifyAny: Boolean(document.getElementById("optNotifyAny").checked),
    reloadAllTabs: Boolean(document.getElementById("optReloadAllTabs").checked),
  };
}

function writeToggleState(opt) {
  document.getElementById("optSoftReload").checked = Boolean(opt.softReload);
  document.getElementById("optAllPages").checked = Boolean(opt.allPages);
  document.getElementById("optRandom").checked = Boolean(opt.randomInterval);
  document.getElementById("optClearCache").checked = Boolean(opt.clearCache);
  document.getElementById("optLongCounter").checked = Boolean(opt.longCounter);
  document.getElementById("optNotify").checked = Boolean(opt.notify);
  document.getElementById("optNotifyAny").checked = Boolean(opt.notifyAny);
  document.getElementById("optReloadAllTabs").checked = Boolean(opt.reloadAllTabs);
}

async function init() {
  const tabLine = document.getElementById("tabLine");
  const intervalEl = document.getElementById("intervalValue");
  const toggleBtn = document.getElementById("toggle");
  const refreshNowBtn = document.getElementById("refreshNow");
  const clearAllBtn = document.getElementById("clearAll");

  const advancedToggle = document.getElementById("advancedToggle");
  const advancedBody = document.getElementById("advancedBody");

  let activeTab = await getActiveTab();
  if (!activeTab || !activeTab.id) {
    tabLine.textContent = "Aba: nenhuma aba ativa";
    setStatusUI({ enabled: false, intervalSec: 5, nextRunAt: null });
    return;
  }

  tabLine.textContent = `Aba: ${activeTab.title || activeTab.url || `Tab ${activeTab.id}`}`;

  const globalOpt = await loadGlobalOptions();
  writeToggleState(globalOpt);

  const state = await send("GET_STATE", { tabId: activeTab.id });
  setStatusUI(state);
  setActiveChip(Number(state.intervalSec));

  intervalEl.addEventListener("change", async () => {
    const intervalSec = clampIntervalSec(Number(intervalEl.value));
    const next = await send("SET_INTERVAL", { tabId: activeTab.id, intervalSec });
    setStatusUI(next);
    setActiveChip(intervalSec);
  });

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      const intervalSec = clampIntervalSec(Number(chip.getAttribute("data-sec")));
      intervalEl.value = String(intervalSec);
      const next = await send("SET_INTERVAL", { tabId: activeTab.id, intervalSec });
      setStatusUI(next);
      setActiveChip(intervalSec);
    });
  });

  toggleBtn.addEventListener("click", async () => {
    const next = await send("TOGGLE", { tabId: activeTab.id });
    setStatusUI(next);
  });

  refreshNowBtn.addEventListener("click", async () => {
    const next = await send("REFRESH_NOW", { tabId: activeTab.id });
    setStatusUI(next);
  });

  clearAllBtn.addEventListener("click", async () => {
    const ok = confirm("Remover todas as configurações de auto-refresh?");
    if (!ok) return;
    await send("CLEAR_ALL", {});
    const after = await send("GET_STATE", { tabId: activeTab.id });
    setStatusUI(after);
  });

  advancedToggle.addEventListener("click", () => {
    const expanded = advancedToggle.getAttribute("aria-expanded") === "true";
    advancedToggle.setAttribute("aria-expanded", expanded ? "false" : "true");
    advancedBody.hidden = expanded;
  });

  const toggles = [
    "optSoftReload",
    "optAllPages",
    "optRandom",
    "optClearCache",
    "optLongCounter",
    "optNotify",
    "optNotifyAny",
    "optReloadAllTabs",
  ];

  for (const id of toggles) {
    document.getElementById(id).addEventListener("change", async () => {
      const next = readToggleState();
      await saveGlobalOptions(next);
    });
  }
}

init().catch(() => {});
