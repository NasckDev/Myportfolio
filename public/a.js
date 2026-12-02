/*
 * nasck-analytics: visitas anônimas do portfólio e dos apps, enviadas para nasck.vercel.app/api/a/collect.
 * Guarda no aparelho só ids aleatórios (visitante e sessão) e a etiqueta do link (?de=).
 * Sem cookies, sem IP, sem impressão digital. ?nasck-off=1 desliga neste aparelho; ?nasck-off=0 religa.
 * Uso: <script src="https://nasck.vercel.app/a.js" data-site="garrafao" defer></script>
 */
(function () {
  "use strict";
  var script = document.currentScript;
  var cfg = (script && script.dataset) || {};
  var SITE = cfg.site || "portfolio";
  var ENDPOINT = cfg.endpoint || "https://nasck.vercel.app/api/a/collect";
  var HASH_ROUTES = cfg.hash === "1";
  var IDLE_MS = 30 * 60 * 1000;
  var HEARTBEAT_MS = 60 * 1000;
  var MAX_DELTA = 1800;
  var ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var TAG = /^[a-z0-9-]{1,40}$/;
  var noop = function () {};
  window.nasck = { track: noop };

  var storage = null;
  try {
    storage = window.localStorage;
  } catch (e) {
    storage = null;
  }
  var memory = {};
  function get(key) {
    try {
      return storage ? storage.getItem(key) : memory[key] || null;
    } catch (e) {
      return memory[key] || null;
    }
  }
  function set(key, value) {
    memory[key] = value;
    try {
      if (storage) storage.setItem(key, value);
    } catch (e) {
      /* aba anônima ou cota cheia: vale só nesta visita */
    }
  }
  function remove(key) {
    delete memory[key];
    try {
      if (storage) storage.removeItem(key);
    } catch (e) {
      /* idem */
    }
  }

  var params = new URLSearchParams(location.search);
  if (params.get("nasck-off") === "1") set("nasck:a:off", "1");
  if (params.get("nasck-off") === "0") remove("nasck:a:off");
  if (get("nasck:a:off") === "1" || navigator.webdriver) return;

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) {
      return (x + 256).toString(16).slice(1);
    }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  var visitor = get("nasck:a:v");
  if (!ID.test(visitor || "")) {
    visitor = uuid();
    set("nasck:a:v", visitor);
  }
  var tag = params.get("de");
  if (tag && TAG.test(tag)) set("nasck:a:de", tag);
  else tag = get("nasck:a:de");
  if (tag && !TAG.test(tag)) tag = null;

  var SESSION_KEY = "nasck:a:s:" + SITE;
  var sessionId = null;
  /** Renova a sessão; depois de 30 min parado, começa outra. Devolve true quando a sessão é nova. */
  function touch() {
    var now = Date.now();
    var saved = null;
    try {
      saved = JSON.parse(get(SESSION_KEY) || "null");
    } catch (e) {
      saved = null;
    }
    var fresh = !saved || !ID.test(saved.id || "") || now - saved.at > IDLE_MS;
    sessionId = fresh ? uuid() : saved.id;
    set(SESSION_KEY, JSON.stringify({ id: sessionId, at: now }));
    return fresh;
  }

  var MAX_SENDS = 300;
  var sends = 0;
  function send(body) {
    if (++sends > MAX_SENDS) return;
    body.site = SITE;
    body.v = visitor;
    body.s = sessionId;
    var data = JSON.stringify(body);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([data], { type: "text/plain" }))) return;
    } catch (e) {
      /* cai para o fetch */
    }
    try {
      fetch(ENDPOINT, { method: "POST", body: data, keepalive: true, mode: "no-cors", headers: { "Content-Type": "text/plain" } }).catch(noop);
    } catch (e) {
      /* sem rede: a visita não é contada, o site segue normal */
    }
  }

  var current = null;
  var pendingMs = 0;
  var visibleSince = document.visibilityState === "visible" ? Date.now() : 0;

  function accumulate() {
    var now = Date.now();
    if (visibleSince) pendingMs += now - visibleSince;
    visibleSince = document.visibilityState === "visible" ? now : 0;
  }

  /** Manda o tempo visível acumulado na página atual (em segundos inteiros, o resto fica para o próximo envio). */
  function flush() {
    accumulate();
    var seconds = Math.floor(pendingMs / 1000);
    if (!current || seconds < 1) return;
    pendingMs -= seconds * 1000;
    send({ t: "ping", id: current.id, e: Math.min(seconds, MAX_DELTA) });
  }

  function path() {
    return location.pathname + (HASH_ROUTES ? location.hash : "");
  }

  function page() {
    var p = path();
    if (current && current.path === p) return;
    flush();
    pendingMs = 0;
    var fresh = touch();
    var body = { t: "pv", id: uuid(), p: p };
    if (tag) body.de = tag;
    if (fresh) {
      if (document.referrer) body.r = document.referrer;
      var utm = { source: params.get("utm_source"), medium: params.get("utm_medium"), campaign: params.get("utm_campaign") };
      if (utm.source || utm.medium || utm.campaign) body.u = utm;
    }
    current = { id: body.id, path: p };
    send(body);
  }

  function wrap(method) {
    var original = history[method];
    history[method] = function () {
      var result = original.apply(this, arguments);
      setTimeout(page, 0);
      return result;
    };
  }
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", page);
  if (HASH_ROUTES) window.addEventListener("hashchange", page);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") return flush();
    var saved = null;
    try {
      saved = JSON.parse(get(SESSION_KEY) || "null");
    } catch (e) {
      saved = null;
    }
    if (!saved || Date.now() - saved.at > IDLE_MS) {
      current = null;
      page();
    } else {
      touch();
    }
    visibleSince = Date.now();
  });
  window.addEventListener("pagehide", flush);
  /** Sessão expirada no meio do caminho: abre uma visita nova antes de mandar qualquer outra coisa. */
  function ensureSession() {
    if (!touch()) return;
    current = null;
    pendingMs = 0;
    page();
  }

  setInterval(function () {
    if (document.visibilityState !== "visible" || !current) return;
    flush();
    ensureSession();
  }, HEARTBEAT_MS);

  window.nasck = {
    track: function (name, props) {
      if (!current) return;
      ensureSession();
      send({ t: "ev", n: name, d: props || {} });
    },
  };

  page();
})();
