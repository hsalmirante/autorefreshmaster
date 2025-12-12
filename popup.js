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

function setStatusText(state) {
  const statusEl = document.getElementById("status");
  const nextRunEl = document.getElementById("nextRun");
  const toggleEl = document.getElementById("toggle");
  const intervalEl = document.getElementById("intervalSec");

  intervalEl.value = String(state.intervalSec ?? 30);

  if (state.enabled) {
    statusEl.textContent = `Status: Ativo (${state.intervalSec}s)`;
    toggleEl.textContent = "Parar";
  } else {
    statusEl.textContent = "Status: Desativado";
    toggleEl.textContent = "Iniciar";
  }

  nextRunEl.textContent = `Próxima atualização: ${fmtTime(state.nextRunAt)}`;
}

async function init() {
  const tabTitleEl = document.getElementById("tabTitle");
  const intervalEl = document.getElementById("intervalSec");
  const applyEl = document.getElementById("apply");
  const toggleEl = document.getElementById("toggle");
  const refreshNowEl = document.getElementById("refreshNow");

  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    tabTitleEl.textContent = "Nenhuma aba ativa";
    setStatusText({ enabled: false, intervalSec: 30, nextRunAt: null });
    return;
  }

  tabTitleEl.textContent = tab.title || tab.url || `Tab ${tab.id}`;

  const state = await send("GET_STATE", { tabId: tab.id });
  setStatusText(state);

  applyEl.addEventListener("click", async () => {
    const intervalSec = clampIntervalSec(Number(intervalEl.value));
    const next = await send("SET_INTERVAL", { tabId: tab.id, intervalSec });
    setStatusText(next);
  });

  toggleEl.addEventListener("click", async () => {
    const next = await send("TOGGLE", { tabId: tab.id });
    setStatusText(next);
  });

  refreshNowEl.addEventListener("click", async () => {
    const next = await send("REFRESH_NOW", { tabId: tab.id });
    setStatusText(next);
  });
}

init().catch(() => {
  const tabTitleEl = document.getElementById("tabTitle");
  tabTitleEl.textContent = "Erro ao iniciar";
});
