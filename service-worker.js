const KEY_PREFIX = "autoRefresh:";
const GLOBAL_KEY = "autoRefresh:globalOptions";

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

async function getGlobalOptions() {
  const obj = await chrome.storage.local.get([GLOBAL_KEY]);
  return obj[GLOBAL_KEY] ?? {
    softReload: true,
    allPages: false,
    randomInterval: false,
    clearCache: false,
    longCounter: false,
    notify: false,
    notifyAny: false,
    reloadAllTabs: false,
  };
}

async function setGlobalOptions(options) {
  await chrome.storage.local.set({ [GLOBAL_KEY]: options });
  return options;
}

function computeNextIntervalSec(baseIntervalSec, options) {
  const base = Math.min(86400, Math.max(1, Math.floor(Number(baseIntervalSec) || 30)));
  if (!options?.randomInterval) return base;
  const min = Math.max(1, Math.floor(base * 0.7));
  const max = Math.max(min, Math.floor(base * 1.3));
  return Math.floor(min + Math.random() * (max - min + 1));
}

async function scheduleWithOptions(tabId, intervalSec) {
  const opt = await getGlobalOptions();
  const nextInterval = computeNextIntervalSec(intervalSec, opt);
  return await schedule(tabId, nextInterval);
}

async function notifyReload(tabId, title, message) {
  try {
    await chrome.notifications.create(`autoRefresh:${tabId}:${Date.now()}`, {
      type: "basic",
      iconUrl: "assets/icons/icon128.svg",
      title: title || "Auto Refresh Master D7",
      message: message || "Página atualizada.",
    });
  } catch {
    // ignore
  }
}

async function reloadTabSafe(tabId, bypassCache) {
  try {
    await chrome.tabs.reload(tabId, { bypassCache: Boolean(bypassCache) });
    return true;
  } catch {
    return false;
  }
}

async function clearCacheIfEnabled(options) {
  if (!options?.clearCache) return;
  try {
    await chrome.browsingData.removeCache({ since: 0 });
  } catch {
    // ignore
  }
}

async function reloadAllTabsInWindow(tabId, bypassCache) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }

  if (!tab?.windowId) return;
  const tabs = await chrome.tabs.query({ windowId: tab.windowId });

  for (const t of tabs) {
    if (!t?.id) continue;
    await reloadTabSafe(t.id, bypassCache);
  }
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

  const opt = await getGlobalOptions();

  await clearCacheIfEnabled(opt);

  const bypassCache = Boolean(opt.clearCache);

  if (opt.reloadAllTabs) {
    await reloadAllTabsInWindow(tabId, bypassCache);
  } else {
    let ok = false;
    if (opt.softReload) {
      try {
        const result = await chrome.scripting.executeScript({
          target: { tabId },
          func: async () => {
            try {
              // Fetch com credenciais para manter cookies de sessão
              const response = await fetch(window.location.href, {
                method: 'GET',
                credentials: 'include', // CRÍTICO: inclui cookies
                cache: 'no-cache',
                headers: {
                  'X-Requested-With': 'XMLHttpRequest',
                  'Cache-Control': 'no-cache'
                }
              });

              // Validar resposta
              if (!response.ok) {
                return { success: false, status: response.status };
              }

              // Simular atividade do usuário para resetar timers de inatividade
              const events = [
                new MouseEvent('mousemove', { bubbles: true, cancelable: true }),
                new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }),
                new Event('focus', { bubbles: true })
              ];

              for (const event of events) {
                document.dispatchEvent(event);
              }

              // Scroll mínimo para triggar listeners de scroll
              const currentScroll = window.scrollY;
              window.scrollTo(0, currentScroll + 1);
              window.scrollTo(0, currentScroll);

              return { success: true, status: response.status };
            } catch (error) {
              return { success: false, error: error.message };
            }
          },
        });

        // Verificar resultado do script
        if (result && result[0] && result[0].result) {
          const { success, status, error } = result[0].result;
          if (success) {
            ok = true;
            console.log(`[Auto Refresh] Keep-alive OK - Tab ${tabId} - Status ${status}`);
          } else {
            console.warn(`[Auto Refresh] Keep-alive failed - Tab ${tabId} - ${error || status}`);
            ok = await reloadTabSafe(tabId, bypassCache);
          }
        } else {
          ok = await reloadTabSafe(tabId, bypassCache);
        }
      } catch (error) {
        console.error(`[Auto Refresh] Script injection failed - Tab ${tabId}:`, error);
        ok = await reloadTabSafe(tabId, bypassCache);
      }
    } else {
      ok = await reloadTabSafe(tabId, bypassCache);
    }
    if (!ok) {
      await setConfig(tabId, { ...cfg, enabled: false, nextRunAt: null });
      await cancel(tabId);
      return;
    }
  }

  if (opt.notify) {
    await notifyReload(tabId, "Auto Refresh Master D7", "Página atualizada.");
  }

  const nextRunAt = await scheduleWithOptions(tabId, cfg.intervalSec);
  await setConfig(tabId, { ...cfg, nextRunAt });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await cancel(tabId);
  await clearConfig(tabId);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const { type } = msg || {};

    if (type === "GET_GLOBAL_OPTIONS") {
      const options = await getGlobalOptions();
      return { options };
    }

    if (type === "SET_GLOBAL_OPTIONS") {
      const next = msg?.options ?? {};
      const options = await setGlobalOptions(next);
      return { options };
    }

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
      const cfg2 = await getConfig(tabId);
      await cancel(tabId);
      return await setConfig(tabId, { ...cfg2, enabled: false, nextRunAt: null });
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
      const cfg2 = await getConfig(tabId);

      if (!cfg2.enabled) {
        return await setConfig(tabId, { ...cfg2, intervalSec });
      }

      await cancel(tabId);
      const nextRunAt = await scheduleWithOptions(tabId, intervalSec);
      return await setConfig(tabId, { ...cfg2, intervalSec, nextRunAt });
    }

    if (type === "TOGGLE") {
      const cfg2 = await getConfig(tabId);
      if (cfg2.enabled) {
        await cancel(tabId);
        return await setConfig(tabId, { ...cfg2, enabled: false, nextRunAt: null });
      }

      const nextRunAt = await scheduleWithOptions(tabId, cfg2.intervalSec ?? 30);
      return await setConfig(tabId, { ...cfg2, enabled: true, nextRunAt });
    }

    if (type === "REFRESH_NOW") {
      const cfg2 = await getConfig(tabId);
      const opt = await getGlobalOptions();
      await clearCacheIfEnabled(opt);
      const bypassCache = Boolean(opt.clearCache);

      if (opt.reloadAllTabs) {
        await reloadAllTabsInWindow(tabId, bypassCache);
      } else {
        const ok = await reloadTabSafe(tabId, bypassCache);
        if (!ok) {
          await cancel(tabId);
          return await setConfig(tabId, { ...cfg2, enabled: false, nextRunAt: null });
        }
      }

      if (opt.notify) {
        await notifyReload(tabId, "Auto Refresh Master D7", "Página atualizada.");
      }

      if (!cfg2.enabled) return cfg2;
      await cancel(tabId);
      const nextRunAt = await scheduleWithOptions(tabId, cfg2.intervalSec);
      return await setConfig(tabId, { ...cfg2, nextRunAt });
    }

    return await getConfig(tabId);
  })()
    .then((res) => sendResponse(res))
    .catch(() => sendResponse({ enabled: false, intervalSec: 30, nextRunAt: null }));

  return true;
});
