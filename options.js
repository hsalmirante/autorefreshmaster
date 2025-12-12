function fmtTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

async function send(type, payload) {
  return await chrome.runtime.sendMessage({ type, ...payload });
}

function createRow(item) {
  const row = document.createElement("div");
  row.className = "row";

  const titleCell = document.createElement("div");
  titleCell.className = "cellTitle";

  const primary = document.createElement("div");
  primary.className = "primary";
  primary.textContent = item.title || `Tab ${item.tabId}`;

  const secondary = document.createElement("div");
  secondary.className = "secondary";
  secondary.textContent = item.url || "—";

  titleCell.appendChild(primary);
  titleCell.appendChild(secondary);

  const intervalCell = document.createElement("div");
  intervalCell.textContent = `${item.intervalSec}s`;

  const statusCell = document.createElement("div");
  const pill = document.createElement("span");
  pill.className = "pill";
  const dot = document.createElement("span");
  dot.className = `dot ${item.enabled ? "on" : "off"}`;
  const label = document.createElement("span");
  label.textContent = item.enabled ? "Ativo" : "Desativado";
  pill.appendChild(dot);
  pill.appendChild(label);
  statusCell.appendChild(pill);

  const nextCell = document.createElement("div");
  nextCell.textContent = fmtTime(item.nextRunAt);

  const actionsCell = document.createElement("div");
  actionsCell.className = "rowActions";

  const stopBtn = document.createElement("button");
  stopBtn.className = "smallBtn";
  stopBtn.type = "button";
  stopBtn.textContent = "Parar";
  stopBtn.disabled = !item.enabled;
  stopBtn.addEventListener("click", async () => {
    stopBtn.disabled = true;
    await send("DISABLE_TAB", { tabId: item.tabId });
    await refresh();
  });

  const removeBtn = document.createElement("button");
  removeBtn.className = "smallBtn smallBtnDanger";
  removeBtn.type = "button";
  removeBtn.textContent = "Remover";
  removeBtn.addEventListener("click", async () => {
    removeBtn.disabled = true;
    await send("REMOVE_TAB", { tabId: item.tabId });
    await refresh();
  });

  actionsCell.appendChild(stopBtn);
  actionsCell.appendChild(removeBtn);

  row.appendChild(titleCell);
  row.appendChild(intervalCell);
  row.appendChild(statusCell);
  row.appendChild(nextCell);
  row.appendChild(actionsCell);

  return row;
}

async function refresh() {
  const rowsEl = document.getElementById("rows");
  const tableEl = document.getElementById("table");
  const emptyEl = document.getElementById("empty");
  const countEl = document.getElementById("count");

  rowsEl.textContent = "";

  const res = await send("LIST_CONFIGS", {});
  const items = (res && res.items) ? res.items : [];

  countEl.textContent = String(items.length);

  if (items.length === 0) {
    tableEl.hidden = true;
    emptyEl.hidden = false;
    return;
  }

  tableEl.hidden = false;
  emptyEl.hidden = true;

  for (const item of items) {
    rowsEl.appendChild(createRow(item));
  }
}

async function init() {
  document.getElementById("refresh").addEventListener("click", refresh);

  document.getElementById("clearAll").addEventListener("click", async () => {
    const ok = confirm("Remover todas as configurações de auto-refresh?");
    if (!ok) return;
    await send("CLEAR_ALL", {});
    await refresh();
  });

  await refresh();
}

init().catch(() => {});
