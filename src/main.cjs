/* eslint-disable no-console */
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const run = promisify(execFile);
const home = os.homedir();
const minimumItemBytes = 50 * 1024 * 1024;
const deepItemBytes = 100 * 1024 * 1024;
const definitions = [
  { id: "downloads", label: "Downloads", target: path.join(home, "Downloads"), hint: "Review installers and personal files first." },
  { id: "caches", label: "Application caches", target: path.join(home, "Library/Caches"), hint: "Usually safe to regenerate after apps are closed." },
  { id: "vscode", label: "VS Code data", target: path.join(home, "Library/Application Support/Code"), hint: "Review extensions, logs, and workspace storage." },
  { id: "simulators", label: "iOS simulator data", target: path.join(home, "Library/Developer/CoreSimulator"), hint: "Remove unused simulator devices or runtimes." },
  { id: "xcode", label: "Xcode DerivedData", target: path.join(home, "Library/Developer/Xcode/DerivedData"), hint: "Build output is safe to regenerate." },
  { id: "homebrew", label: "Homebrew cache", target: path.join(home, "Library/Caches/Homebrew"), hint: "Downloaded package archives can be regenerated." },
  { id: "npm", label: "npm cache", target: path.join(home, ".npm"), hint: "Package downloads can be regenerated." },
  { id: "builds", label: "Open Higgsfield builds", target: path.join(home, "open-higgsfield.worktrees/i-have-my-git-connected-in-this-vscode/dist"), hint: "Old DMGs and build output can be regenerated." },
];
const systemDefinitions = [
  { id: "trash", label: "Trash", target: path.join(home, ".Trash"), hint: "Review this before emptying Trash; permanent deletion is not automated.", safe: false },
  { id: "user-logs", label: "User logs", target: path.join(home, "Library/Logs"), hint: "Old application logs are usually safe to regenerate.", safe: true },
  { id: "ios-backups", label: "iPhone/iPad backups", target: path.join(home, "Library/Application Support/MobileSync/Backup"), hint: "Only remove backups you no longer need.", safe: true },
  { id: "private-cache", label: "macOS temporary cache", target: "/private/var/folders", hint: "macOS regenerates temporary cache files; some items may be protected.", safe: true },
  { id: "vm", label: "macOS VM storage", target: "/System/Volumes/VM", hint: "Protected by macOS; shown for visibility only.", safe: false },
  { id: "preboot", label: "APFS Preboot volume", target: "/System/Volumes/Preboot", hint: "Protected boot files; do not delete manually.", safe: false },
];

function resolvePath(value) { return path.resolve(value); }
function display(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes; let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}
async function diskUsage(target) {
  try {
    const { stdout } = await run("du", ["-skx", target], { maxBuffer: 1024 * 1024 });
    const value = Number(stdout.trim().split(/\s+/, 1)[0]);
    return Number.isFinite(value) ? value * 1024 : 0;
  } catch { return 0; }
}
async function childItems(target, canTrash = true) {
  try {
    const { stdout } = await run("du", ["-kx", "-d", "1", target], { maxBuffer: 4 * 1024 * 1024 });
    return stdout.trim().split("\n").map(line => {
      const match = line.match(/^(\d+)\s+(.+)$/);
      if (!match) return null;
      const itemPath = resolvePath(match[2]);
      const bytes = Number(match[1]) * 1024;
      return path.dirname(itemPath) === resolvePath(target) && bytes >= minimumItemBytes ? { path: itemPath, name: path.basename(itemPath), bytes, canTrash } : null;
    }).filter(Boolean).sort((a, b) => b.bytes - a.bytes).slice(0, 40);
  } catch { return []; }
}
async function scan() {
  const categories = await Promise.all(definitions.map(async definition => ({ ...definition, bytes: await diskUsage(definition.target), items: await childItems(definition.target) })));
  const stat = await fs.statfs("/").catch(() => undefined);
  const totalBytes = stat ? Number(stat.blocks) * Number(stat.bsize) : 0;
  const freeBytes = stat ? Number(stat.bavail) * Number(stat.bsize) : 0;
  return { supported: process.platform === "darwin", totalBytes, freeBytes, categories };
}
async function systemScan() {
  const base = await scan();
  const categories = await Promise.all(systemDefinitions.map(async definition => ({ ...definition, bytes: await diskUsage(definition.target), items: await childItems(definition.target, definition.safe) })));
  const dataVolumeBytes = await diskUsage("/System/Volumes/Data");
  const accessLimited = dataVolumeBytes === 0;
  const usedBytes = Math.max(0, dataVolumeBytes);
  const knownBytes = [...base.categories, ...categories].reduce((sum, category) => sum + category.bytes, 0);
  const managedBytes = accessLimited ? 0 : Math.max(0, usedBytes - knownBytes);
  categories.unshift({ id: "managed-system-data", label: "macOS System Data (protected)", target: "/System/Volumes/Data", hint: "The remainder is managed by macOS, APFS, app containers, local databases, purgeable space, and other protected storage.", bytes: managedBytes, safe: false, items: managedBytes ? [{ path: "/System/Volumes/Data", name: "macOS-managed storage", bytes: managedBytes, canTrash: false }] : [] });
  return { ...base, system: true, accessLimited, categories };
}
async function deepScan() {
  const base = await scan();
  let items = [];
  try {
    const { stdout } = await run("du", ["-kx", "-d", "3", home], { maxBuffer: 24 * 1024 * 1024 });
    items = stdout.trim().split("\n").map(line => {
      const match = line.match(/^(\d+)\s+(.+)$/);
      if (!match) return null;
      const itemPath = resolvePath(match[2]);
      const bytes = Number(match[1]) * 1024;
      const protectedPath = ["Library/Keychains", "Library/Accounts", "Library/Mail", "Library/Messages", ".ssh", ".gnupg"].some(part => itemPath === path.join(home, part) || itemPath.startsWith(`${path.join(home, part)}${path.sep}`));
      if (itemPath === home || bytes < deepItemBytes || protectedPath) return protectedPath && bytes >= deepItemBytes ? { path: itemPath, name: path.basename(itemPath), bytes, canTrash: false } : null;
      const canTrash = definitions.some(definition => allowedChild(itemPath, definition.target));
      return { path: itemPath, name: path.basename(itemPath) || itemPath, bytes, canTrash };
    }).filter(Boolean).sort((a, b) => b.bytes - a.bytes).slice(0, 120);
  } catch { /* The regular scan result is still useful if permissions block deep scanning. */ }
  return { ...base, deep: true, categories: [{ id: "deep", label: "Deep scan · large hidden folders", target: home, hint: "Recursive scan of your user folder. Protected credential and personal-data areas are shown but cannot be selected.", bytes: items.reduce((sum, item) => sum + item.bytes, 0), items }, ...base.categories] };
}
async function mountedVolumes() {
  try {
    const { stdout } = await run("df", ["-Pk"]);
    return stdout.trim().split("\n").slice(1).map(line => {
      const match = line.match(/^\S+\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(.+)$/);
      if (!match || !match[4].startsWith("/Volumes/")) return null;
      return { path: match[4], label: path.basename(match[4]), totalBytes: Number(match[1]) * 1024, freeBytes: Number(match[3]) * 1024 };
    }).filter(Boolean);
  } catch { return []; }
}
async function balanceCandidates() {
  const categories = await Promise.all(definitions.filter(definition => ["downloads", "builds", "vscode", "simulators", "xcode", "ios-backups"].includes(definition.id)).map(async definition => ({ ...definition, items: await childItems(definition.target, true) })));
  return categories.flatMap(category => category.items.map(item => ({ ...item, category: category.label }))).sort((a, b) => b.bytes - a.bytes);
}
async function balanceMove(input) {
  const selected = Array.isArray(input?.paths) ? [...new Set(input.paths.map(resolvePath))] : [];
  const destinationRoot = typeof input?.destination === "string" ? resolvePath(input.destination) : "";
  const volumes = await mountedVolumes();
  if (!selected.length || selected.length > 30) throw new Error("Select between 1 and 30 items.");
  if (!volumes.some(volume => resolvePath(volume.path) === destinationRoot)) throw new Error("Choose a mounted external volume.");
  if (selected.some(item => !item.startsWith(`${home}${path.sep}`) || item.includes(`${path.sep}.ssh${path.sep}`) || item.includes(`${path.sep}Library/Keychains${path.sep}`))) throw new Error("One or more selected paths are protected.");
  const folder = path.join(destinationRoot, "MacSweep Storage Balance");
  await fs.mkdir(folder, { recursive: true });
  const moved = [];
  for (const source of selected) {
    const destination = path.join(folder, path.basename(source));
    try {
      await fs.stat(destination).then(() => { throw new Error("Destination already contains an item with this name."); }, () => undefined);
      await fs.cp(source, destination, { recursive: true, preserveTimestamps: true, errorOnExist: true });
      const sourceBytes = await diskUsage(source);
      const destinationBytes = await diskUsage(destination);
      if (!sourceBytes || destinationBytes < sourceBytes) throw new Error("Copied size verification failed.");
      await fs.rm(source, { recursive: true, force: true });
      moved.push({ source, destination });
    } catch (error) { console.warn("Could not balance", source, error.message); }
  }
  return { moved };
}
function allowedChild(candidate, root) {
  const item = resolvePath(candidate); const base = resolvePath(root);
  return item !== base && item.startsWith(`${base}${path.sep}`) && !item.includes(`${path.sep}.git${path.sep}`);
}
async function moveToTrash(paths) {
  const selected = [...new Set(paths.map(resolvePath))];
  const roots = [...definitions, ...systemDefinitions.filter(definition => definition.safe)].map(definition => definition.target);
  if (!selected.length || selected.length > 50 || selected.some(item => !roots.some(root => allowedChild(item, root)))) throw new Error("Some selected paths are not allowed.");
  const trash = path.join(home, ".Trash");
  await fs.mkdir(trash, { recursive: true });
  const moved = [];
  for (const item of selected) {
    try {
      await fs.stat(item);
      const destination = path.join(trash, `${path.basename(item)}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
      await fs.rename(item, destination);
      moved.push(item);
    } catch (error) { console.warn("Could not move", item, error.message); }
  }
  return { moved: moved.length };
}

function createWindow() {
  const window = new BrowserWindow({ width: 1180, height: 820, minWidth: 900, minHeight: 640, backgroundColor: "#0b0d0e", webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: false, nodeIntegration: false } });
  window.webContents.on("did-fail-load", (_event, code, description, url) => console.error(`[renderer] failed to load ${url}: ${code} ${description}`));
  window.webContents.on("console-message", (_event, level, message, line, sourceId) => console.log(`[renderer:${level}] ${sourceId}:${line} ${message}`));
  window.loadFile(path.join(__dirname, "index.html")).catch(error => console.error("[renderer] loadFile failed", error));
  window.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) void shell.openExternal(url); return { action: "deny" }; });
}
ipcMain.handle("storage:scan", scan);
ipcMain.handle("storage:system-scan", systemScan);
ipcMain.handle("storage:open-access", () => shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"));
ipcMain.handle("storage:deep-scan", deepScan);
ipcMain.handle("storage:trash", (_event, paths) => moveToTrash(Array.isArray(paths) ? paths : []));
ipcMain.handle("storage:volumes", mountedVolumes);
ipcMain.handle("storage:balance-candidates", balanceCandidates);
ipcMain.handle("storage:balance-move", (_event, input) => balanceMove(input));
app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
