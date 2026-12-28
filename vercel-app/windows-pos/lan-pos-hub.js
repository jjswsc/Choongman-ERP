"use strict";

/**
 * 메인 POS LAN 허브.
 * 인터넷이 끊긴 홀 태블릿이 같은 매장 Wi-Fi 로 주문을 넣고,
 * 메인 POS 가 주방/홀 인쇄를 이어받게 한다.
 */

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { session } = require("electron");
const cache = require("./local-pos-ui-cache");

const POS_PARTITION = "persist:choongman-pos";

function posSessionFetch(url, init) {
  return session.fromPartition(POS_PARTITION).fetch(url, {
    ...(init || {}),
    bypassCustomProtocolHandlers: true,
  });
}

const DEFAULT_HUB_PORT = 17881;

function lanIPv4Addresses() {
  const out = [];
  const ifs = os.networkInterfaces() || {};
  for (const name of Object.keys(ifs)) {
    for (const row of ifs[name] || []) {
      if (!row || row.internal) continue;
      if (row.family !== "IPv4" && row.family !== 4) continue;
      if (row.address) out.push(row.address);
    }
  }
  return Array.from(new Set(out));
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}

function syntheticHubOrderId(localOrderNo, createdAt) {
  const h = cache.sha1Hex(`${localOrderNo}|${createdAt}`);
  const n = parseInt(h.slice(0, 6), 16) % 0x3fffff;
  return -1_100_000_000 - n;
}

function stripHubTokenFromPath(pathnameWithSearch) {
  try {
    const u = new URL(String(pathnameWithSearch || "/"), "https://local.invalid");
    u.searchParams.delete("hubToken");
    return `${u.pathname}${u.search}`;
  } catch {
    return String(pathnameWithSearch || "/");
  }
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Idempotency-Key, X-CM-Lan-Hub, X-CM-Offline-Queue-Sync",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  };
}

function sendJson(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...corsHeaders(),
  });
  res.end(raw);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function hubOrderToPosOrder(row) {
  const body = row.body || {};
  const items = Array.isArray(body.items) ? body.items : [];
  let subtotal = 0;
  for (const it of items) {
    subtotal += Number(it.price || 0) * Math.max(1, Number(it.qty ?? it.quantity ?? 1) || 1);
  }
  const discountAmt = Number(body.discountAmt || 0) || 0;
  const total = Math.max(0, subtotal - discountAmt);
  const pay =
    Number(body.paymentCash || 0) +
    Number(body.paymentCard || 0) +
    Number(body.paymentQr || 0) +
    Number(body.paymentOther || 0) +
    Number(body.paymentDeliveryApp || 0);
  const closeRaw = String(body.closeStatus || "").toLowerCase();
  const status =
    closeRaw === "completed" || closeRaw === "paid"
      ? closeRaw
      : pay >= total - 0.02 && pay > 0
        ? "paid"
        : String(row.status || "pending");
  return {
    id: row.serverOrderId > 0 ? row.serverOrderId : row.syntheticId,
    orderNo: row.localOrderNo,
    storeCode: String(body.storeCode || ""),
    orderType: String(body.orderType || "dine_in"),
    dbOrderType: String(body.orderType || "dine_in"),
    tableName: String(body.tableName || ""),
    memo: String(body.memo || ""),
    discountAmt,
    items: items.map((it, idx) => ({
      id: String(it.id || `hub-${idx}`),
      name: String(it.name || ""),
      price: Number(it.price || 0) || 0,
      qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1) || 1),
      ...(it.note ? { note: String(it.note) } : {}),
    })),
    subtotal,
    total,
    status,
    createdAt: new Date(row.createdAt).toISOString(),
    paymentCash: Number(body.paymentCash || 0) || undefined,
    paymentCard: Number(body.paymentCard || 0) || undefined,
    paymentQr: Number(body.paymentQr || 0) || undefined,
    paymentOther: Number(body.paymentOther || 0) || undefined,
    guestCount: body.guestCount,
    hubQueued: !row.synced,
    hubPrinted: Boolean(row.printed),
  };
}

function createLanPosHub(opts) {
  const port = Number(opts.port) > 0 ? Number(opts.port) : DEFAULT_HUB_PORT;
  const dataDir = String(opts.dataDir || "");
  const uiCacheDir = String(opts.uiCacheDir || "");
  const cloudOrigin = String(opts.cloudOrigin || "").replace(/\/+$/, "");
  const isOnline = typeof opts.isOnline === "function" ? opts.isOnline : () => false;
  const secretFile = path.join(dataDir, "lan-hub-secret.json");
  const ordersFile = path.join(dataDir, "lan-hub-orders.json");
  const snapshotFile = path.join(dataDir, "lan-hub-cloud-orders.json");

  let secret = readJson(secretFile, null);
  if (!secret || !secret.token) {
    secret = { token: crypto.randomBytes(16).toString("hex"), createdAt: Date.now() };
    writeJson(secretFile, secret);
  }

  function loadOrders() {
    const parsed = readJson(ordersFile, { orders: [] });
    if (!parsed || !Array.isArray(parsed.orders)) return [];
    return parsed.orders;
  }

  function saveOrders(orders) {
    writeJson(ordersFile, { orders, updatedAt: Date.now() });
  }

  function tokenOk(req) {
    const header = String(req.headers["x-cm-lan-hub"] || "").trim();
    const url = new URL(req.url || "/", "http://hub.local");
    const q = String(url.searchParams.get("hubToken") || "").trim();
    return header === secret.token || q === secret.token;
  }

  async function serveCachedOrCloud(req, res, pathnameWithSearch) {
    const cleanPath = stripHubTokenFromPath(pathnameWithSearch);
    const keyUrl = `${cloudOrigin}${cleanPath}`;
    const fakeHeaders = {
      get: (name) => req.headers[String(name || "").toLowerCase()] || "",
    };
    const hit =
      cache.readCachedResponseForRequest(uiCacheDir, "active", keyUrl, fakeHeaders) ||
      cache.readCachedResponseForRequest(uiCacheDir, "incoming", keyUrl, fakeHeaders);
    if (hit) {
      res.writeHead(hit.status || 200, { ...(hit.headers || {}), ...corsHeaders() });
      res.end(hit.body);
      return;
    }
    if (!isOnline()) {
      res.writeHead(504, { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders() });
      res.end("POS UI cache miss");
      return;
    }
    try {
      const cloudRes = await posSessionFetch(keyUrl);
      const buf = Buffer.from(await cloudRes.arrayBuffer());
      const headers = cache.headersToObject(cloudRes.headers);
      res.writeHead(cloudRes.status, { ...headers, ...corsHeaders() });
      res.end(buf);
    } catch (e) {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders() });
      res.end(String(e && e.message ? e.message : e));
    }
  }

  function upsertSave(body) {
    const localOrderNo =
      String(body.localOrderNo || body.local_order_no || "").trim() || `LOCAL-${Date.now()}`;
    const orders = loadOrders();
    const idx = orders.findIndex((o) => o.localOrderNo === localOrderNo);
    const now = Date.now();
    if (idx >= 0) {
      orders[idx] = {
        ...orders[idx],
        body: { ...orders[idx].body, ...body, localOrderNo },
        updatedAt: now,
        synced: false,
      };
      saveOrders(orders);
      return orders[idx];
    }
    const row = {
      localOrderNo,
      body: { ...body, localOrderNo },
      createdAt: now,
      updatedAt: now,
      syntheticId: syntheticHubOrderId(localOrderNo, now),
      synced: false,
      serverOrderId: null,
      printed: false,
    };
    orders.push(row);
    saveOrders(orders);
    return row;
  }

  function mergeOrderLists(cloudRows, hubRows) {
    const out = [];
    const seen = new Set();
    for (const row of Array.isArray(cloudRows) ? cloudRows : []) {
      const id = Number(row && row.id);
      const no = String((row && row.orderNo) || "").trim();
      if (Number.isFinite(id) && id !== 0) seen.add(`id:${id}`);
      if (no) seen.add(`no:${no}`);
      out.push(row);
    }
    for (const row of hubRows) {
      const id = Number(row && row.id);
      const no = String((row && row.orderNo) || "").trim();
      if ((Number.isFinite(id) && seen.has(`id:${id}`)) || (no && seen.has(`no:${no}`))) continue;
      if (Number.isFinite(id) && id !== 0) seen.add(`id:${id}`);
      if (no) seen.add(`no:${no}`);
      out.push(row);
    }
    return out;
  }

  function snapshotKey(search) {
    const raw = String(search || "");
    return raw.startsWith("?") ? raw : raw ? `?${raw}` : "";
  }

  function readSnapshotOrders(search) {
    const snap = readJson(snapshotFile, { bySearch: {}, last: [] });
    const key = snapshotKey(search);
    const hit = snap && snap.bySearch && snap.bySearch[key];
    if (hit && Array.isArray(hit.orders)) return hit.orders;
    if (Array.isArray(snap.orders)) return snap.orders;
    return Array.isArray(snap.last) ? snap.last : [];
  }

  function writeSnapshotOrders(search, orders) {
    const snap = readJson(snapshotFile, { bySearch: {}, last: [] });
    const bySearch = snap && snap.bySearch && typeof snap.bySearch === "object" ? snap.bySearch : {};
    const key = snapshotKey(search);
    bySearch[key] = { orders, savedAt: Date.now() };
    const keys = Object.keys(bySearch);
    if (keys.length > 24) {
      keys
        .sort((a, b) => Number(bySearch[a].savedAt || 0) - Number(bySearch[b].savedAt || 0))
        .slice(0, keys.length - 24)
        .forEach((old) => {
          delete bySearch[old];
        });
    }
    writeJson(snapshotFile, { bySearch, last: orders, savedAt: Date.now() });
  }

  async function loadCloudOrSnapshotOrders(req, search) {
    if (isOnline()) {
      try {
        const headers = {};
        const auth = String(req.headers.authorization || "").trim();
        if (auth) headers.authorization = auth;
        const cloudRes = await posSessionFetch(`${cloudOrigin}/api/getPosOrders${search || ""}`, {
          method: "GET",
          headers,
        });
        const data = await cloudRes.json().catch(() => null);
        const apiErr = String(cloudRes.headers.get("x-pos-orders-error") || "").trim();
        if (cloudRes.ok && Array.isArray(data) && !apiErr) {
          writeSnapshotOrders(search, data);
          return data;
        }
      } catch (e) {
        console.warn("[cm-pos] hub cloud getPosOrders failed", e && e.message ? e.message : e);
      }
    }
    return readSnapshotOrders(search);
  }

  function applyUpdate(body) {
    const orders = loadOrders();
    const id = Number(body.id);
    const localOrderNo = String(body.localOrderNo || "").trim();
    const idx = orders.findIndex((o) => {
      if (localOrderNo && o.localOrderNo === localOrderNo) return true;
      if (Number.isFinite(id) && (o.syntheticId === id || o.serverOrderId === id)) return true;
      return false;
    });
    if (idx < 0) return null;
    orders[idx] = {
      ...orders[idx],
      body: { ...orders[idx].body, ...body, localOrderNo: orders[idx].localOrderNo },
      updatedAt: Date.now(),
      synced: false,
    };
    saveOrders(orders);
    return orders[idx];
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders());
        res.end();
        return;
      }
      const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      const pathname = url.pathname || "/";

      if (pathname === "/hub/health") {
        sendJson(res, 200, {
          ok: true,
          port,
          addresses: lanIPv4Addresses(),
          token: secret.token,
          online: Boolean(isOnline()),
        });
        return;
      }

      const apiNeedsToken = pathname.startsWith("/api/") || pathname.startsWith("/hub/");
      if (apiNeedsToken && pathname !== "/hub/health" && !tokenOk(req) && req.socket.remoteAddress !== "127.0.0.1" && req.socket.remoteAddress !== "::1" && req.socket.remoteAddress !== "::ffff:127.0.0.1") {
        sendJson(res, 401, { success: false, message: "lan hub token required" });
        return;
      }

      if (pathname === "/hub/orders" && req.method === "GET") {
        sendJson(res, 200, { success: true, orders: loadOrders().map(hubOrderToPosOrder) });
        return;
      }
      if (pathname === "/hub/pending-sync" && req.method === "GET") {
        sendJson(res, 200, {
          success: true,
          orders: loadOrders().filter((o) => !o.synced),
        });
        return;
      }
      if (pathname === "/hub/mark-synced" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const localOrderNo = String(body.localOrderNo || "").trim();
        const serverOrderId = Number(body.serverOrderId);
        const orders = loadOrders();
        const idx = orders.findIndex((o) => o.localOrderNo === localOrderNo);
        if (idx >= 0) {
          orders[idx].synced = true;
          if (Number.isFinite(serverOrderId) && serverOrderId > 0) orders[idx].serverOrderId = serverOrderId;
          saveOrders(orders);
        }
        sendJson(res, 200, { success: true });
        return;
      }
      if (pathname === "/hub/mark-printed" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const localOrderNo = String(body.localOrderNo || "").trim();
        const orders = loadOrders();
        const idx = orders.findIndex((o) => o.localOrderNo === localOrderNo);
        if (idx >= 0) {
          orders[idx].printed = true;
          saveOrders(orders);
        }
        sendJson(res, 200, { success: true });
        return;
      }
      if (pathname === "/hub/pending-print" && req.method === "GET") {
        sendJson(res, 200, {
          success: true,
          orders: loadOrders().filter((o) => !o.printed).map(hubOrderToPosOrder),
        });
        return;
      }

      if (pathname === "/api/savePosOrder" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const row = upsertSave(body);
        sendJson(res, 200, {
          success: true,
          queued: true,
          hub: true,
          orderNo: row.localOrderNo,
          orderId: row.syntheticId,
        });
        return;
      }
      if (pathname === "/api/updatePosOrder" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const row = applyUpdate(body);
        if (!row) {
          sendJson(res, 200, { success: false, message: "hub order not found" });
          return;
        }
        sendJson(res, 200, { success: true, queued: true, hub: true, orderNo: row.localOrderNo });
        return;
      }
      if (pathname === "/api/updatePosOrderStatus" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const row = applyUpdate({
          id: body.id,
          localOrderNo: body.localOrderNo,
          closeStatus: body.status,
          status: body.status,
        });
        if (!row) {
          sendJson(res, 200, { success: false, message: "hub order not found" });
          return;
        }
        sendJson(res, 200, { success: true, queued: true, hub: true });
        return;
      }
      if (pathname === "/api/getPosOrders" && req.method === "GET") {
        const orderId = Number(url.searchParams.get("orderId") || 0);
        const storeCode = String(url.searchParams.get("storeCode") || "").trim();
        const cloudQuery = new URLSearchParams(url.search);
        cloudQuery.delete("hubToken");
        const cloudSearch = cloudQuery.toString() ? `?${cloudQuery.toString()}` : "";
        const cloudRows = await loadCloudOrSnapshotOrders(req, cloudSearch);
        let hubRows = loadOrders()
          .filter((o) => !o.synced)
          .map(hubOrderToPosOrder);
        let rows = mergeOrderLists(cloudRows, hubRows);
        if (Number.isFinite(orderId) && orderId !== 0) {
          rows = rows.filter((r) => Number(r.id) === orderId);
        }
        if (storeCode) rows = rows.filter((r) => !r.storeCode || r.storeCode === storeCode);
        sendJson(res, 200, rows);
        return;
      }

      if (pathname.startsWith("/api/")) {
        if (!isOnline()) {
          sendJson(res, 503, { success: false, message: "offline", retryAfterQueue: true });
          return;
        }
        const cloudUrl = `${cloudOrigin}${stripHubTokenFromPath(`${pathname}${url.search}`)}`;
        const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
        const headers = { ...req.headers };
        delete headers.host;
        const cloudRes = await posSessionFetch(cloudUrl, {
          method: req.method,
          headers,
          body,
        });
        const buf = Buffer.from(await cloudRes.arrayBuffer());
        res.writeHead(cloudRes.status, { ...cache.headersToObject(cloudRes.headers), ...corsHeaders() });
        res.end(buf);
        return;
      }

      await serveCachedOrCloud(req, res, `${pathname}${url.search}`);
    } catch (e) {
      sendJson(res, 500, { success: false, message: String(e && e.message ? e.message : e) });
    }
  });

  function start() {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "0.0.0.0", () => {
        resolve(getStatus());
      });
    });
  }

  function stop() {
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  function getStatus() {
    const addresses = lanIPv4Addresses();
    return {
      running: server.listening,
      port,
      token: secret.token,
      addresses,
      urls: addresses.map((ip) => `http://${ip}:${port}/pos/login?hubToken=${encodeURIComponent(secret.token)}`),
    };
  }

  function listOrders() {
    return loadOrders().map(hubOrderToPosOrder);
  }

  function listPendingPrint() {
    return loadOrders().filter((o) => !o.printed).map(hubOrderToPosOrder);
  }

  function listPendingSync() {
    return loadOrders().filter((o) => !o.synced);
  }

  function markSynced(localOrderNo, serverOrderId) {
    const orders = loadOrders();
    const idx = orders.findIndex((o) => o.localOrderNo === String(localOrderNo || "").trim());
    if (idx < 0) return false;
    orders[idx].synced = true;
    if (Number(serverOrderId) > 0) orders[idx].serverOrderId = Number(serverOrderId);
    saveOrders(orders);
    return true;
  }

  function markPrinted(localOrderNo) {
    const orders = loadOrders();
    const idx = orders.findIndex((o) => o.localOrderNo === String(localOrderNo || "").trim());
    if (idx < 0) return false;
    orders[idx].printed = true;
    saveOrders(orders);
    return true;
  }

  return {
    start,
    stop,
    getStatus,
    listOrders,
    listPendingPrint,
    listPendingSync,
    markSynced,
    markPrinted,
    port,
  };
}

module.exports = {
  DEFAULT_HUB_PORT,
  lanIPv4Addresses,
  createLanPosHub,
  syntheticHubOrderId,
};
