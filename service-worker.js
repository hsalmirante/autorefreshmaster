const KEY_PREFIX = "autoRefresh:";

function keyFor(tabId) {
  return `${KEY_PREFIX}${tabId}`;
}

function alarmName(tabId) {
  return `${KEY_PREFIX}${tabId}`;
}

async function getConfig(tabId) {
  const key = keyFor(tabId);
  const obj = await chrome.storage.local.get([key]);
  return obj[key] ?? { enabled: false, intervalSec: 30, nextRunAt: null };
}

async function setConfig(tabId, cfg) {
  const key = keyFor(tabId);
  await chrome.storage.local.set({ [key]: cfg });
  return cfg;
}

async function clearConfig(tabId) {
  const key = keyFor(tabId);
  await chrome.storage.local.remove([key]);
}

async function schedule(tabId, intervalSec) {
  const when = Date.now() + intervalSec * 1000;
  await chrome.alarms.create(alarmName(tabId), { when });
  return when;
}

async function cancel(tabId) {
  await chrome.alarms.clear(alarmName(tabId));
}

async function listAllConfigs() {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(KEY_PREFIX));
  const items = [];

  for (const key of keys) {
    const tabIdStr = key.slice(KEY_PREFIX.length);
    const tabId = Number(tabIdStr);
    if (!Number.isFinite(tabId)) continue;

    const cfg = all[key];
    let title = null;
    let url = null;

    try {
      const tab = await chrome.tabs.get(tabId);
      title = tab?.title ?? null;
      url = tab?.url ?? null;
    } catch {
      // Aba não existe mais (ou não acessível). Mantém title/url como null.
    }

    items.push({
      tabId,
      enabled: Boolean(cfg?.enabled),
      intervalSec: Number(cfg?.intervalSec ?? 30),
      nextRunAt: cfg?.nextRunAt ?? null,
      title,
      url,
    });
  }

  items.sort((a, b) => a.tabId - b.tabId);
  return items;
}

async function clearAllConfigs() {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(KEY_PREFIX));
  const tabIds = keys
    .map((k) => Number(k.slice(KEY_PREFIX.length)))
    .filter((n) => Number.isFinite(n));

  await Promise.all(tabIds.map((tabId) => cancel(tabId)));
  await chrome.storage.local.remove(keys);
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm || typeof alarm.name !== "string" || !alarm.name.startsWith(KEY_PREFIX)) return;

  const tabIdStr = alarm.name.slice(KEY_PREFIX.length);
  const tabId = Number(tabIdStr);
  if (!Number.isFinite(tabId)) return;

  const cfg = await getConfig(tabId);
  if (!cfg.enabled) return;

  try {
    await chrome.tabs.reload(tabId);
  } catch {
    await setConfig(tabId, { ...cfg, enabled: false, nextRunAt: null });
    await cancel(tabId);
    return;
  }

  const nextRunAt = await schedule(tabId, cfg.intervalSec);
  await setConfig(tabId, { ...cfg, nextRunAt });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await cancel(tabId);
  await clearConfig(tabId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const { type } = msg || {};

    if (type === "LIST_CONFIGS") {
      const items = await listAllConfigs();
      return { items };
    }

    if (type === "CLEAR_ALL") {
      await clearAllConfigs();
      return { ok: true };
    }

    const { tabId } = msg || {};
    if (!tabId || !Number.isFinite(tabId)) {
      return { enabled: false, intervalSec: 30, nextRunAt: null };
    }

    if (type === "DISABLE_TAB") {
      const cfg = await getConfig(tabId);
      await cancel(tabId);
      return await setConfig(tabId, { ...cfg, enabled: false, nextRunAt: null });
    }

    if (type === "REMOVE_TAB") {
      await cancel(tabId);
      await clearConfig(tabId);
      return { ok: true };
    }

    if (type === "GET_STATE") {
      return await getConfig(tabId);
    }

    if (type === "SET_INTERVAL") {
      const intervalSecRaw = Number(msg.intervalSec);
      const intervalSec = Math.min(86400, Math.max(1, Math.floor(intervalSecRaw || 30)));
      const cfg = await getConfig(tabId);

      if (!cfg.enabled) {
        return await setConfig(tabId, { ...cfg, intervalSec });
      }

      await cancel(tabId);
      const nextRunAt = await schedule(tabId, intervalSec);
      return await setConfig(tabId, { ...cfg, intervalSec, nextRunAt });
    }

    if (type === "TOGGLE") {
      const cfg = await getConfig(tabId);
      if (cfg.enabled) {
        await cancel(tabId);
        return await setConfig(tabId, { ...cfg, enabled: false, nextRunAt: null });
      }

      const nextRunAt = await schedule(tabId, cfg.intervalSec ?? 30);
      return await setConfig(tabId, { ...cfg, enabled: true, nextRunAt });
    }

    if (type === "REFRESH_NOW") {
      const cfg = await getConfig(tabId);
      try {
        await chrome.tabs.reload(tabId);
      } catch {
        await cancel(tabId);
        return await setConfig(tabId, { ...cfg, enabled: false, nextRunAt: null });
      }

      if (!cfg.enabled) return cfg;
      await cancel(tabId);
      const nextRunAt = await schedule(tabId, cfg.intervalSec);
      return await setConfig(tabId, { ...cfg, nextRunAt });
    }

    return await getConfig(tabId);
  })()
    .then((res) => sendResponse(res))
    .catch(() => sendResponse({ enabled: false, intervalSec: 30, nextRunAt: null }));

  return true;
});
