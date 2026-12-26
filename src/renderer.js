const scanButton = document.querySelector("#scan");
const deepScanButton = document.querySelector("#deep-scan");
const overviewPanel = document.querySelector("#overview-panel");
const scanPanel = document.querySelector("#scan-panel");
const balancePanel = document.querySelector("#balance-panel");
const balanceRefresh = document.querySelector("#balance-refresh");
const driveSelect = document.querySelector("#drive-select");
const balanceItems = document.querySelector("#balance-items");
const balanceMoveButton = document.querySelector("#balance-move");
const balanceTotal = document.querySelector("#balance-total");
const navTabs = [...document.querySelectorAll(".nav-tab")];
const launchCards = [...document.querySelectorAll(".launch-card[data-view]")];
const trashButton = document.querySelector("#trash");
const categoriesElement = document.querySelector("#categories");
const summary = document.querySelector("#summary");
const status = document.querySelector("#status");
const accessBanner = document.querySelector("#access-banner");
const accessTitle = document.querySelector("#access-title");
const accessMessage = document.querySelector("#access-message");
const openAccess = document.querySelector("#open-access");
const recheckAccess = document.querySelector("#recheck-access");
const free = document.querySelector("#free");
const total = document.querySelector("#total");
const selectedSize = document.querySelector("#selectedSize");
const selectedCount = document.querySelector("#selectedCount");
const overviewStatus = document.querySelector("#overview-status");
const overviewStatusDetail = document.querySelector("#overview-status-detail");

const systemIds = new Set(["trash", "user-logs", "ios-backups", "private-cache", "vm", "preboot", "managed-system-data"]);
const categoryGroups = [
  { label: "Personal files", description: "Large files you can review without touching application internals.", ids: ["downloads"] },
  { label: "Developer workspace", description: "Build output and simulator data that can grow quickly during development.", ids: ["vscode", "simulators", "xcode", "builds", "deep"] },
  { label: "Caches & package data", description: "Regenerable downloads and caches from apps and developer tools.", ids: ["caches", "homebrew", "npm"] },
];
const systemGroups = [
  { label: "Reviewable system locations", description: "System-adjacent files that can be reviewed and moved to Trash.", ids: ["trash", "user-logs", "ios-backups", "private-cache"] },
  { label: "Managed by macOS", description: "Protected storage shown for visibility only. MacSweep never enables deletion here.", ids: ["managed-system-data", "vm", "preboot"] },
];

let activeView = "overview";
let result;
let selected = new Set();
let balanceSelected = new Set();
let balanceData = [];
let scanInProgress = false;
let lastScanMode = "quick";
let permissionCheckTimer;
let lastPermissionCheck = 0;
let pendingSystemScan = false;

function size(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
}

function setView(view) {
  activeView = view;
  navTabs.forEach(tab => tab.classList.toggle("active", tab.dataset.view === view));
  overviewPanel.hidden = view !== "overview";
  scanPanel.hidden = view !== "cleanup";
  balancePanel.hidden = view !== "balance";
  categoriesElement.hidden = view === "overview" || view === "balance" || !result;
  summary.hidden = (view !== "cleanup" && view !== "system") || !result;
  accessBanner.hidden = view !== "system" || !result?.accessLimited;
  status.hidden = view === "overview";
  if (view === "system" && (!result?.system || result.accessLimited)) {
    if (scanInProgress) pendingSystemScan = true;
    else void runScan("system", { permissionCheck: Boolean(result?.accessLimited) });
  }
}

function updateOverview() {
  if (!result) {
    overviewStatus.textContent = "Ready to scan";
    overviewStatusDetail.textContent = "No changes have been made";
    return;
  }
  overviewStatus.textContent = `${size(result.freeBytes)} free`;
  overviewStatusDetail.textContent = result.accessLimited ? "System Data access is limited" : "Latest scan is ready to review";
}

function updateSummary() {
  const items = result?.categories.flatMap(category => category.items) ?? [];
  const bytes = items.filter(item => selected.has(item.path)).reduce((sum, item) => sum + item.bytes, 0);
  selectedSize.textContent = size(bytes);
  selectedCount.textContent = `${selected.size} item${selected.size === 1 ? "" : "s"}`;
  trashButton.disabled = selected.size === 0;
}

function categoryMarkup(category) {
  const items = category.items.length
    ? category.items.map(item => `<label class="item"><input type="checkbox" data-path="${encodeURIComponent(item.path)}" ${item.canTrash === false ? "disabled" : ""} ${selected.has(item.path) ? "checked" : ""}><span class="item-info"><span class="item-name">${escapeHtml(item.name)}${item.canTrash === false ? " · protected" : ""}</span><span class="item-path">${escapeHtml(item.path)}</span></span><span class="item-size">${size(item.bytes)}</span></label>`).join("")
    : `<div class="item"><span class="item-info"><span class="item-path">No individual item over 50 MB was found here.</span></span></div>`;
  return `<article class="category"><div class="category-head"><div><div class="category-title">${escapeHtml(category.label)}</div><div class="category-hint">${escapeHtml(category.hint)}</div></div><div class="category-size">${size(category.bytes)}</div></div><div class="items">${items}</div></article>`;
}

function renderGroup(group, categories) {
  const groupCategories = group.ids.map(id => categories.find(category => category.id === id)).filter(category => category && category.bytes > 0);
  if (!groupCategories.length) return "";
  return `<section class="category-group"><div class="group-head"><div><span class="group-label">${escapeHtml(group.label)}</span><p>${escapeHtml(group.description)}</p></div><span class="group-total">${size(groupCategories.reduce((sum, category) => sum + category.bytes, 0))}</span></div>${groupCategories.map(categoryMarkup).join("")}</section>`;
}

function render() {
  summary.hidden = activeView !== "cleanup" && activeView !== "system";
  free.textContent = size(result.freeBytes);
  total.textContent = `of ${size(result.totalBytes)} total`;
  const groups = activeView === "system" ? systemGroups : categoryGroups;
  const fallback = result.categories.filter(category => (activeView === "system" ? systemIds.has(category.id) : !systemIds.has(category.id)) && !groups.some(group => group.ids.includes(category.id)) && category.bytes > 0);
  categoriesElement.innerHTML = groups.map(group => renderGroup(group, result.categories)).join("") + (fallback.length ? `<section class="category-group"><div class="group-head"><div><span class="group-label">Other findings</span><p>Additional locations returned by this scan.</p></div></div>${fallback.map(categoryMarkup).join("")}</section>` : "");
  categoriesElement.hidden = activeView === "overview" || activeView === "balance";
  categoriesElement.querySelectorAll("input[data-path]:not(:disabled)").forEach(input => input.addEventListener("change", event => {
    const itemPath = decodeURIComponent(event.target.dataset.path);
    if (event.target.checked) selected.add(itemPath); else selected.delete(itemPath);
    updateSummary();
  }));
  updateSummary();
  updateOverview();
}

function updateAccessState(limited, checking = false) {
  accessBanner.hidden = activeView !== "system" || !limited;
  accessBanner.classList.toggle("checking", checking);
  if (checking) {
    accessTitle.textContent = "Checking macOS permissions…";
    accessMessage.textContent = "Grant access in System Settings, then return here. MacSweep will check again automatically.";
    openAccess.disabled = true;
    openAccess.textContent = "Waiting for Settings…";
    recheckAccess.disabled = true;
    return;
  }
  openAccess.disabled = false;
  openAccess.textContent = "Open macOS Settings";
  recheckAccess.disabled = false;
  if (limited) {
    accessTitle.textContent = "System Data access is limited.";
    accessMessage.textContent = "Enable Full Disk Access for MacSweep, then check access again.";
  }
}

async function runScan(mode, options = {}) {
  if (scanInProgress) return;
  scanInProgress = true;
  const deep = mode === "deep";
  const system = mode === "system";
  lastScanMode = system ? "system" : deep ? "deep" : "quick";
  const button = system ? null : deep ? deepScanButton : scanButton;
  if (button) { button.disabled = true; button.textContent = deep ? "Deep scanning…" : "Scanning…"; }
  status.hidden = false;
  status.textContent = system ? "Checking macOS storage access. Nothing will be deleted." : deep ? "Deep scanning your user folder. This may take a few minutes; nothing will be deleted." : "Scanning reviewable user storage. Nothing will be deleted.";
  if (system) updateAccessState(true, true);
  try {
    result = await (system ? window.storageCleaner.systemScan() : deep ? window.storageCleaner.deepScan() : window.storageCleaner.scan());
    selected = new Set();
    render();
    if (system) {
      updateAccessState(result.accessLimited, false);
      status.textContent = result.accessLimited ? "System Data is still limited by macOS privacy permissions." : "System Data is ready. Protected storage is view-only.";
    } else {
      status.textContent = deep ? "Deep scan complete. Review grouped findings before moving anything to Trash." : "Quick scan complete. Review grouped findings before moving anything to Trash.";
    }
  } catch (error) {
    console.error(error);
    if (system) updateAccessState(true, false);
    status.textContent = "The scan failed. Try again after closing large apps.";
  } finally {
    scanInProgress = false;
    if (button) { button.disabled = false; button.textContent = deep ? "Deep scan" : "Quick scan"; }
    if (pendingSystemScan) {
      pendingSystemScan = false;
      if (activeView === "system" && !system) void runScan("system");
    }
  }
  if (options.permissionCheck && result?.accessLimited) lastPermissionCheck = Date.now();
}

async function checkSystemAccess() {
  if (activeView !== "system" || scanInProgress) return;
  if (Date.now() - lastPermissionCheck < 800) return;
  lastPermissionCheck = Date.now();
  await runScan("system", { permissionCheck: true });
}

async function openPrivacySettings() {
  updateAccessState(true, true);
  status.hidden = false;
  status.textContent = "System Settings opened. Grant Full Disk Access to MacSweep, then return here.";
  await window.storageCleaner.openFullDiskAccess();
  clearTimeout(permissionCheckTimer);
  permissionCheckTimer = setTimeout(checkSystemAccess, 1200);
}

function renderBalance() {
  balanceItems.innerHTML = balanceData.length ? balanceData.map(item => `<label class="balance-item"><input type="checkbox" data-balance-path="${encodeURIComponent(item.path)}" ${balanceSelected.has(item.path) ? "checked" : ""}><span class="item-info"><span class="item-name">${escapeHtml(item.name)}</span><span class="item-path">${escapeHtml(item.category)} · ${escapeHtml(item.path)}</span></span><span class="item-size">${size(item.bytes)}</span></label>`).join("") : `<div class="balance-empty">No large movable files were found in the configured internal folders.</div>`;
  balanceItems.querySelectorAll("input[data-balance-path]").forEach(input => input.addEventListener("change", event => {
    const itemPath = decodeURIComponent(event.target.dataset.balancePath);
    if (event.target.checked) balanceSelected.add(itemPath); else balanceSelected.delete(itemPath);
    updateBalance();
  }));
  updateBalance();
}

function updateBalance() {
  const bytes = balanceData.filter(item => balanceSelected.has(item.path)).reduce((sum, item) => sum + item.bytes, 0);
  balanceTotal.textContent = `${balanceSelected.size} item${balanceSelected.size === 1 ? "" : "s"} selected · ${size(bytes)}`;
  balanceMoveButton.disabled = !balanceSelected.size || !driveSelect.value;
}

async function loadBalance() {
  balanceRefresh.disabled = true;
  balanceRefresh.textContent = "Scanning…";
  balanceItems.innerHTML = `<div class="balance-empty">Looking for mounted drives and movable files…</div>`;
  try {
    const [volumes, candidates] = await Promise.all([window.storageCleaner.mountedVolumes(), window.storageCleaner.balanceCandidates()]);
    driveSelect.innerHTML = volumes.length ? volumes.map(volume => `<option value="${encodeURIComponent(volume.path)}">${escapeHtml(volume.label)} · ${size(volume.freeBytes)} free</option>`).join("") : `<option value="">No external drives mounted</option>`;
    balanceData = candidates;
    balanceSelected = new Set();
    renderBalance();
  } catch (error) {
    console.error(error);
    driveSelect.innerHTML = `<option value="">Could not read drives</option>`;
    balanceItems.innerHTML = `<div class="balance-empty">MacSweep could not read mounted drives. Refresh and try again.</div>`;
  } finally {
    balanceRefresh.disabled = false;
    balanceRefresh.textContent = "Refresh drives";
    updateBalance();
  }
}

async function handleViewChange(view) {
  setView(view);
  if (view === "balance") await loadBalance();
}

scanButton.addEventListener("click", () => { setView("cleanup"); void runScan("quick"); });
deepScanButton.addEventListener("click", () => { setView("cleanup"); void runScan("deep"); });
openAccess.addEventListener("click", () => void openPrivacySettings());
recheckAccess.addEventListener("click", () => void checkSystemAccess());
balanceRefresh.addEventListener("click", () => void loadBalance());
driveSelect.addEventListener("change", updateBalance);
navTabs.forEach(tab => tab.addEventListener("click", () => void handleViewChange(tab.dataset.view)));
launchCards.forEach(card => card.addEventListener("click", () => void handleViewChange(card.dataset.view)));
window.addEventListener("focus", () => void checkSystemAccess());

balanceMoveButton.addEventListener("click", async () => {
  if (!balanceSelected.size || !driveSelect.value || !window.confirm(`Copy and move ${balanceSelected.size} selected item(s) to the external drive? Originals will be removed only after size verification.`)) return;
  balanceMoveButton.disabled = true;
  balanceMoveButton.textContent = "Moving…";
  try {
    const response = await window.storageCleaner.balanceMove({ paths: [...balanceSelected], destination: decodeURIComponent(driveSelect.value) });
    status.hidden = false;
    status.textContent = `${response.moved.length} item(s) moved after verification.`;
    await loadBalance();
  } catch (error) {
    status.hidden = false;
    status.textContent = error.message || "Storage balancing failed.";
  } finally {
    balanceMoveButton.textContent = "Move verified files";
    updateBalance();
  }
});

trashButton.addEventListener("click", async () => {
  if (!selected.size || !window.confirm(`Move ${selected.size} selected item(s) to macOS Trash?`)) return;
  trashButton.disabled = true;
  trashButton.textContent = "Moving…";
  try {
    const response = await window.storageCleaner.moveToTrash([...selected]);
    status.hidden = false;
    status.textContent = `${response.moved} item(s) moved to Trash. MacSweep will refresh this section.`;
    selected = new Set();
    await runScan(lastScanMode === "system" ? "system" : lastScanMode === "deep" ? "deep" : "quick");
  } catch (error) {
    status.hidden = false;
    status.textContent = error.message || "Cleanup failed.";
  } finally {
    trashButton.textContent = "Move selected to Trash";
    updateSummary();
  }
});

updateOverview();
