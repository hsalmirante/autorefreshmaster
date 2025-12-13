async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function clampIntervalSec(v) {
  if (!Number.isFinite(v)) return 30;
  return Math.min(86400, Math.max(1, Math.floor(v)));
}

function fmtTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

async function send(type, payload) {
  return await chrome.runtime.sendMessage({ type, ...payload });
}

async function loadGlobalOptions() {
  const res = await send("GET_GLOBAL_OPTIONS", {});
  return res?.options ?? {};
}

async function saveGlobalOptions(next) {
  await send("SET_GLOBAL_OPTIONS", { options: next });
}

function setActiveChip(sec) {
  const chips = document.querySelectorAll(".chip");
  for (const chip of chips) {
    const v = Number(chip.getAttribute("data-sec"));
    if (v === sec) chip.classList.add("active");
    else chip.classList.remove("active");
  }
}

function setStatusUI(state) {
  const statusDot = document.getElementById("statusDot");
  const statusText = document.getElementById("statusText");
  const nextRunEl = document.getElementById("nextRun");
  const playIcon = document.getElementById("playIcon");
  const intervalEl = document.getElementById("intervalSec");

  if (document.activeElement !== intervalEl) {
    intervalEl.value = String(state.intervalSec ?? 30);
  }

  if (state.enabled) {
    statusDot.classList.add("on");
    statusText.textContent = "Ativo";
    playIcon.classList.add("pause");
  } else {
    statusDot.classList.remove("on");
    statusText.textContent = "Parado";
    playIcon.classList.remove("pause");
  }

  nextRunEl.textContent = `Próxima atualização: ${fmtTime(state.nextRunAt)}`;
  setActiveChip(Number(state.intervalSec));
}

async function init() {
  const tabTitleEl = document.getElementById("tabTitle");
  const intervalEl = document.getElementById("intervalSec");
  const toggleEl = document.getElementById("toggle");
  const refreshNowEl = document.getElementById("refreshNow");
  const extVersionEl = document.getElementById("extVersion");
  const softReloadEl = document.getElementById("popupSoftReload");

  try {
    const v = chrome.runtime.getManifest().version;
    extVersionEl.textContent = `v${v}`;
  } catch {
    extVersionEl.textContent = "v—";
  }

  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    tabTitleEl.textContent = "Nenhuma aba ativa";
    setStatusUI({ enabled: false, intervalSec: 30, nextRunAt: null });
    return;
  }

  tabTitleEl.textContent = tab.title || tab.url || `Tab ${tab.id}`;

  const state = await send("GET_STATE", { tabId: tab.id });
  setStatusUI(state);

  try {
    const opt = await loadGlobalOptions();
    if (softReloadEl) softReloadEl.checked = Boolean(opt.softReload);
  } catch {
    // ignore
  }

  if (softReloadEl) {
    softReloadEl.addEventListener("change", async () => {
      try {
        const current = await loadGlobalOptions();
        const next = { ...current, softReload: Boolean(softReloadEl.checked) };
        await saveGlobalOptions(next);
      } catch {
        // ignore
      }
    });
  }

  intervalEl.addEventListener("change", async () => {
    const intervalSec = clampIntervalSec(Number(intervalEl.value));
    const next = await send("SET_INTERVAL", { tabId: tab.id, intervalSec });
    setStatusUI(next);
  });

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      const intervalSec = clampIntervalSec(Number(chip.getAttribute("data-sec")));
      intervalEl.value = String(intervalSec);
      const next = await send("SET_INTERVAL", { tabId: tab.id, intervalSec });
      setStatusUI(next);
    });
  });

  toggleEl.addEventListener("click", async () => {
    const next = await send("TOGGLE", { tabId: tab.id });
    setStatusUI(next);
  });

  refreshNowEl.addEventListener("click", async () => {
    const next = await send("REFRESH_NOW", { tabId: tab.id });
    setStatusUI(next);
  });
}

init().catch(() => {
  const tabTitleEl = document.getElementById("tabTitle");
  tabTitleEl.textContent = "Erro ao iniciar";
});
