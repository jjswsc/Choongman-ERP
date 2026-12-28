"use strict";

/**
 * 클라우드 origin 을 유지한 채 POS 화면을 로컬 캐시에서 연다.
 * /api 는 항상 네트워크. 화면 묶음은 기동 시에만 incoming → active 로 교체한다.
 */

const { session } = require("electron");
const cache = require("./local-pos-ui-cache");

const POS_PARTITION = "persist:choongman-pos";

function posSession() {
  return session.fromPartition(POS_PARTITION);
}

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return String(headers.get(name) || "");
  return "";
}

async function fetchNetwork(request) {
  return posSession().fetch(request, { bypassCustomProtocolHandlers: true });
}

function responseFromCache(cached) {
  const headers = new Headers();
  const src = cached.headers || {};
  for (const key of Object.keys(src)) {
    try {
      headers.set(key, src[key]);
    } catch {
      /* ignore invalid header */
    }
  }
  if (!headers.has("content-type") && String(cached.url || "").includes("/_next/static/")) {
    headers.set("content-type", "application/octet-stream");
  }
  headers.set("x-cm-pos-ui-cache", "1");
  return new Response(cached.body, {
    status: cached.status || 200,
    headers,
  });
}

async function storeResponse(rootDir, slot, request, response) {
  if (!response || !response.ok) return;
  const url = request.url;
  if (
    !cache.shouldCachePosUiRequest({
      url,
      method: request.method,
      origin: new URL(url).origin,
    })
  ) {
    return;
  }
  const buf = Buffer.from(await response.clone().arrayBuffer());
  const key = cache.cacheRequestKey(url, request.headers);
  cache.writeCachedResponse(rootDir, slot, key, {
    url,
    status: response.status,
    headers: cache.headersToObject(response.headers),
    body: buf,
  });
  const ct = String(response.headers.get("content-type") || "");
  if (ct.includes("text/html")) {
    const html = buf.toString("utf8");
    return cache.extractStaticAssetPaths(html);
  }
  return [];
}

async function downloadPack(opts) {
  const origin = String(opts.origin || "").replace(/\/+$/, "");
  const rootDir = opts.rootDir;
  const slot = opts.slot || "incoming";
  if (!origin || !rootDir) return { ok: false, reason: "missing" };
  const assetQueue = [];
  const seen = new Set();

  async function grab(url, extraHeaders) {
    const headers = extraHeaders || {};
    const seenKey = headers.RSC || headers.rsc ? `${url}|rsc` : url;
    if (seen.has(seenKey)) return;
    seen.add(seenKey);
    const request = new Request(url, { method: "GET", headers });
    const res = await fetchNetwork(request);
    const assets = (await storeResponse(rootDir, slot, request, res)) || [];
    for (const a of assets) {
      assetQueue.push(a.startsWith("http") ? a : `${origin}${a}`);
    }
  }

  for (const p of cache.POS_UI_SEED_PATHS) {
    try {
      await grab(`${origin}${p}`);
      await grab(`${origin}${p}`, { RSC: "1", Accept: "text/x-component" });
    } catch (e) {
      console.warn("[cm-pos] ui pack seed failed", p, e && e.message ? e.message : e);
    }
  }
  while (assetQueue.length) {
    const next = assetQueue.shift();
    try {
      await grab(next);
    } catch (e) {
      console.warn("[cm-pos] ui pack asset failed", next, e && e.message ? e.message : e);
    }
  }
  const complete = cache.slotHasLoginAndTerminal(rootDir, slot);
  return { ok: complete, complete, fetched: seen.size };
}

function createHandler(opts) {
  const origin = String(opts.origin || "");
  const rootDir = String(opts.rootDir || "");
  const isOnline = typeof opts.isOnline === "function" ? opts.isOnline : () => true;

  return async function handleLocalPosProtocol(request) {
    const url = request.url;
    if (cache.shouldBypassToNetwork({ url, origin })) {
      return fetchNetwork(request);
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return fetchNetwork(request);
    }
    if (parsed.origin !== origin) {
      return fetchNetwork(request);
    }

    const activeHit = cache.readCachedResponseForRequest(rootDir, "active", url, request.headers);
    const online = Boolean(isOnline());

    if (activeHit) {
      if (online) {
        void fetchNetwork(request)
          .then((res) => storeResponse(rootDir, "incoming", request, res))
          .catch(() => {});
      }
      return responseFromCache(activeHit);
    }

    if (!online) {
      return new Response("POS UI cache miss", {
        status: 504,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const res = await fetchNetwork(request);
    try {
      await storeResponse(rootDir, "active", request, res.clone());
      await storeResponse(rootDir, "incoming", request, res.clone());
    } catch (e) {
      console.warn("[cm-pos] cache store failed", e && e.message ? e.message : e);
    }
    return res;
  };
}

async function registerLocalPosProtocol(opts) {
  const ses = session.fromPartition(POS_PARTITION);
  const handler = createHandler(opts);
  ses.protocol.handle("https", handler);
  return { partition: POS_PARTITION };
}

async function warmupLocalPosUi(opts) {
  const promoted = cache.promoteIncomingIfComplete(opts.rootDir);
  let downloaded = { ok: false };
  if (opts.isOnline && opts.isOnline()) {
    const activeReady = cache.slotHasLoginAndTerminal(opts.rootDir, "active");
    downloaded = await downloadPack({
      origin: opts.origin,
      rootDir: opts.rootDir,
      slot: activeReady ? "incoming" : "active",
    });
    if (!activeReady && downloaded.ok) {
      cache.promoteIncomingIfComplete(opts.rootDir);
    }
  }
  return {
    promoted,
    activeReady: cache.slotHasLoginAndTerminal(opts.rootDir, "active"),
    downloaded,
  };
}

module.exports = {
  POS_PARTITION,
  registerLocalPosProtocol,
  warmupLocalPosUi,
  downloadPack,
  createHandler,
};
