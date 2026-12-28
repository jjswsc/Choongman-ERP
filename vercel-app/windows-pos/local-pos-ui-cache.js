"use strict";

/**
 * Windows POS 화면 묶음 캐시.
 * origin 은 클라우드와 같게 유지하고, HTML/_next 자산만 디스크에 둔다.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const POS_UI_SEED_PATHS = [
  "/pos/login",
  "/pos",
  "/pos/home",
  "/pos/terminal",
  "/pos/order",
  "/pos/customer-display",
  "/pos/receipts",
  "/pos/settlement",
  "/pos/sales",
  "/pos/attendance",
  "/pos/member-points",
  "/pos/menu-sold-out",
  "/pos/table-settings",
  "/pos/table-order",
  "/pos/local",
  "/pos/local/cash",
  "/pos/local/petty-cash",
  "/pos/qr-open",
  "/pos/payment/return",
];

function sha1Hex(value) {
  return crypto.createHash("sha1").update(String(value || ""), "utf8").digest("hex");
}

function normalizePathname(urlLike) {
  try {
    const u = new URL(String(urlLike || ""), "https://local.invalid");
    return u.pathname || "/";
  } catch {
    return "/";
  }
}

function isPosUiDocumentPath(pathname) {
  const p = String(pathname || "");
  return p === "/pos" || p.startsWith("/pos/");
}

function isNextStaticPath(pathname) {
  return String(pathname || "").startsWith("/_next/");
}

function isPublicAssetPath(pathname) {
  const p = String(pathname || "");
  if (p === "/favicon.ico" || p === "/manifest.json" || p === "/sw.js") return true;
  if (p.startsWith("/icons/") || p.startsWith("/pos-icons/")) return true;
  return /\.(?:js|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|ttf)$/i.test(p);
}

function shouldCachePosUiRequest(opts) {
  const method = String(opts && opts.method ? opts.method : "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  const origin = String(opts && opts.origin ? opts.origin : "");
  let url;
  try {
    url = new URL(String(opts && opts.url ? opts.url : ""));
  } catch {
    return false;
  }
  if (origin && url.origin !== origin) return false;
  const pathname = url.pathname || "/";
  if (pathname.startsWith("/api/")) return false;
  if (pathname.startsWith("/admin")) return false;
  if (pathname.startsWith("/downloads/")) return false;
  return isPosUiDocumentPath(pathname) || isNextStaticPath(pathname) || isPublicAssetPath(pathname);
}

function shouldBypassToNetwork(opts) {
  const origin = String(opts && opts.origin ? opts.origin : "");
  let url;
  try {
    url = new URL(String(opts && opts.url ? opts.url : ""));
  } catch {
    return true;
  }
  if (origin && url.origin !== origin) return true;
  const pathname = url.pathname || "/";
  if (pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/admin")) return true;
  if (pathname.startsWith("/downloads/")) return true;
  if (pathname.startsWith("/m/")) return true;
  return false;
}

const CACHE_SEARCH_DROP = new Set(["offlineBootV2", "offlinePhaseB", "hubToken", "_rsc"]);

function normalizedCacheSearch(url) {
  const kept = [];
  url.searchParams.forEach((value, key) => {
    if (CACHE_SEARCH_DROP.has(String(key))) return;
    kept.push([key, value]);
  });
  kept.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  if (!kept.length) return "";
  return `?${kept.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`;
}

function cacheRequestKey(urlLike, headers) {
  let url;
  try {
    url = new URL(String(urlLike || ""));
  } catch {
    return sha1Hex(String(urlLike || ""));
  }
  const h = headers || {};
  const get = (name) => {
    if (typeof h.get === "function") return String(h.get(name) || h.get(name.toLowerCase()) || "");
    const lower = name.toLowerCase();
    for (const key of Object.keys(h)) {
      if (String(key).toLowerCase() === lower) return String(h[key] || "");
    }
    return "";
  };
  const rsc = get("rsc") || get("RSC") || "";
  const accept = get("accept") || "";
  const rscQuery = url.searchParams.get("_rsc") || "";
  return sha1Hex(
    `${url.pathname}${normalizedCacheSearch(url)}|rsc=${rsc || rscQuery ? "1" : ""}|accept=${accept.includes("text/x-component") ? "rsc" : ""}`
  );
}

function headerGetter(headers) {
  const h = headers || {};
  return (name) => {
    if (typeof h.get === "function") return String(h.get(name) || h.get(name.toLowerCase()) || "");
    const lower = name.toLowerCase();
    for (const key of Object.keys(h)) {
      if (String(key).toLowerCase() === lower) return String(h[key] || "");
    }
    return "";
  };
}

function requestWantsRsc(urlLike, headers) {
  try {
    const url = new URL(String(urlLike || ""), "https://local.invalid");
    const get = headerGetter(headers);
    if (get("rsc") || get("RSC") || url.searchParams.get("_rsc")) return true;
    return String(get("accept") || "").includes("text/x-component");
  } catch {
    return false;
  }
}

function entryLooksRsc(entry) {
  const headers = (entry && entry.headers) || {};
  const ct = String(headers["content-type"] || headers["Content-Type"] || "").toLowerCase();
  if (ct.includes("text/x-component")) return true;
  try {
    const u = new URL(String(entry && entry.url ? entry.url : ""), "https://local.invalid");
    return Boolean(u.searchParams.get("_rsc"));
  } catch {
    return false;
  }
}

function extractStaticAssetPaths(html) {
  const text = String(html || "");
  const found = new Set();
  const re = /(?:src|href)=["'](\/_next\/[^"']+)["']/gi;
  let m;
  while ((m = re.exec(text))) {
    const raw = String(m[1] || "").split("#")[0];
    if (raw) found.add(raw);
  }
  const re2 = /["'](\/_next\/static\/[^"']+)["']/gi;
  while ((m = re2.exec(text))) {
    const raw = String(m[1] || "").split("#")[0];
    if (raw) found.add(raw);
  }
  return Array.from(found);
}

function slotDir(rootDir, slot) {
  return path.join(rootDir, slot === "incoming" ? "incoming" : "active");
}

function indexPath(rootDir, slot) {
  return path.join(slotDir(rootDir, slot), "index.json");
}

function readIndex(rootDir, slot) {
  try {
    const raw = fs.readFileSync(indexPath(rootDir, slot), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { entries: {}, updatedAt: 0 };
    if (!parsed.entries || typeof parsed.entries !== "object") parsed.entries = {};
    return parsed;
  } catch {
    return { entries: {}, updatedAt: 0 };
  }
}

function writeIndex(rootDir, slot, index) {
  const dir = slotDir(rootDir, slot);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, "bodies"), { recursive: true });
  const next = {
    entries: index.entries || {},
    updatedAt: Date.now(),
    complete: Boolean(index.complete),
    origin: index.origin || "",
  };
  fs.writeFileSync(indexPath(rootDir, slot), JSON.stringify(next), "utf8");
  return next;
}

function writeCachedResponse(rootDir, slot, key, payload) {
  const dir = slotDir(rootDir, slot);
  fs.mkdirSync(path.join(dir, "bodies"), { recursive: true });
  const bodyFile = `${key}.bin`;
  fs.writeFileSync(path.join(dir, "bodies", bodyFile), payload.body || Buffer.alloc(0));
  const index = readIndex(rootDir, slot);
  index.entries[key] = {
    url: payload.url || "",
    status: Number(payload.status) || 200,
    headers: payload.headers || {},
    bodyFile,
    savedAt: Date.now(),
  };
  writeIndex(rootDir, slot, index);
}

function readCachedResponse(rootDir, slot, key) {
  const index = readIndex(rootDir, slot);
  const entry = index.entries[key];
  if (!entry || !entry.bodyFile) return null;
  const bodyPath = path.join(slotDir(rootDir, slot), "bodies", entry.bodyFile);
  if (!fs.existsSync(bodyPath)) return null;
  return {
    status: Number(entry.status) || 200,
    headers: entry.headers || {},
    body: fs.readFileSync(bodyPath),
    url: entry.url || "",
  };
}

function readCachedResponseForRequest(rootDir, slot, urlLike, headers) {
  const key = cacheRequestKey(urlLike, headers);
  const hit = readCachedResponse(rootDir, slot, key);
  if (hit) return hit;
  let wantPath = "";
  let wantSearch = "";
  try {
    const wantUrl = new URL(String(urlLike || ""), "https://local.invalid");
    wantPath = wantUrl.pathname;
    wantSearch = normalizedCacheSearch(wantUrl);
  } catch {
    return null;
  }
  const wantRsc = requestWantsRsc(urlLike, headers);
  const index = readIndex(rootDir, slot);
  for (const [entryKey, entry] of Object.entries(index.entries || {})) {
    if (!entry || !entry.url) continue;
    try {
      const cachedUrl = new URL(String(entry.url), "https://local.invalid");
      if (cachedUrl.pathname !== wantPath) continue;
      if (normalizedCacheSearch(cachedUrl) !== wantSearch) continue;
    } catch {
      continue;
    }
    if (entryLooksRsc(entry) !== wantRsc) continue;
    const fallback = readCachedResponse(rootDir, slot, entryKey);
    if (fallback) return fallback;
  }
  return null;
}

function slotHasLoginAndTerminal(rootDir, slot) {
  const index = readIndex(rootDir, slot);
  const urls = Object.values(index.entries || {}).map((e) => String(e && e.url ? e.url : ""));
  const hasLogin = urls.some((u) => u.includes("/pos/login"));
  const hasTerminal = urls.some((u) => u.includes("/pos/terminal"));
  const hasStatic = urls.some((u) => u.includes("/_next/static/"));
  return hasLogin && hasTerminal && hasStatic;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    const to = path.join(dest, name);
    const st = fs.statSync(from);
    if (st.isDirectory()) copyDirRecursive(from, to);
    else fs.copyFileSync(from, to);
  }
}

function promoteIncomingIfComplete(rootDir) {
  if (!slotHasLoginAndTerminal(rootDir, "incoming")) return false;
  const incoming = slotDir(rootDir, "incoming");
  const active = slotDir(rootDir, "active");
  const bak = path.join(rootDir, "active.bak");
  try {
    if (fs.existsSync(bak)) fs.rmSync(bak, { recursive: true, force: true });
    if (fs.existsSync(active)) fs.renameSync(active, bak);
    copyDirRecursive(incoming, active);
    const index = readIndex(rootDir, "active");
    index.complete = true;
    writeIndex(rootDir, "active", index);
    if (fs.existsSync(bak)) fs.rmSync(bak, { recursive: true, force: true });
    return true;
  } catch (e) {
    try {
      if (!fs.existsSync(active) && fs.existsSync(bak)) fs.renameSync(bak, active);
    } catch {
      /* ignore */
    }
    console.warn("[cm-pos] promoteIncomingIfComplete failed", e && e.message ? e.message : e);
    return false;
  }
}

function headersToObject(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === "function") {
    headers.forEach((value, key) => {
      const k = String(key || "").toLowerCase();
      if (!k || k === "set-cookie" || k === "content-encoding" || k === "transfer-encoding") return;
      out[k] = String(value);
    });
    return out;
  }
  for (const key of Object.keys(headers)) {
    const k = String(key || "").toLowerCase();
    if (!k || k === "set-cookie" || k === "content-encoding" || k === "transfer-encoding") continue;
    out[k] = String(headers[key]);
  }
  return out;
}

module.exports = {
  POS_UI_SEED_PATHS,
  sha1Hex,
  normalizePathname,
  shouldCachePosUiRequest,
  shouldBypassToNetwork,
  cacheRequestKey,
  normalizedCacheSearch,
  requestWantsRsc,
  extractStaticAssetPaths,
  readIndex,
  writeCachedResponse,
  readCachedResponse,
  readCachedResponseForRequest,
  slotHasLoginAndTerminal,
  promoteIncomingIfComplete,
  headersToObject,
};
