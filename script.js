/*
 * 《闭馆之后》· 第一夜序章 —— 交互编排
 * 依赖：config.js（所有可编辑内容）、scene.js（window.NightStage）、sound.js（window.NightSound）
 * 本文件只负责状态机、对话、设定卡、星图、夜游证与无障碍交互；文案请改 config.js。
 */
(function () {
  "use strict";
  const C = window.NIGHT_CONFIG;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pad2 = (n) => String(n).padStart(2, "0");
  const todayStamp = (d) => { d = d || new Date(); return d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()); };
  const clampText = (s, n) => Array.from(String(s == null ? "" : s)).slice(0, n).join("");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
  const STAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.5 6.4 6.8.5-5.2 4.4 1.7 6.6L12 17l-5.8 3.7 1.7-6.6L2.7 9.7l6.8-.5L12 2.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

  /* ------------------------- DOM ------------------------- */
  const app = $("#app"), canvas = $("#stage"), hotspot = $("#hotspot");
  const panel = $("#panel"), log = $("#log"), suggest = $("#suggest"), askForm = $("#askForm"), askInput = $("#askInput"), askSend = $("#askSend");
  const panelClose = $("#panelClose"), factBtn = $("#factBtn"), panelEyebrow = $("#panelEyebrow"), panelTitle = $("#panelTitle");
  const cover = $("#cover"), coverConstellation = $("#coverConstellation"), coverProgress = $("#coverProgress"), enterBtn = $("#enterBtn"), enterBtnText = $("#enterBtnText"), coverMapBtn = $("#coverMapBtn");
  const intertitles = $("#intertitles"), intertitleLines = $("#intertitleLines"), introBar = $("#introBar"), introSkip = $("#introSkip"), introVideo = $("#introVideo");
  const factModal = $("#factModal"), factKicker = $("#factKicker"), factTitle = $("#factTitle"), factLead = $("#factLead"), factRows = $("#factRows"), factNote = $("#factNote"), factSource = $("#factSource"), factClose = $("#factClose"), factToPass = $("#factToPass");
  const starModal = $("#starModal"), starTitle = $("#starTitle"), starLead = $("#starLead"), starmap = $("#starmap"), starLegend = $("#starLegend"), mapPrimary = $("#mapPrimary"), mapFactBtn = $("#mapFactBtn"), resetBtn = $("#resetBtn");
  const passModal = $("#passModal"), passTitle = $("#passTitle"), passCanvas = $("#passCanvas"), passName = $("#passName"), savePass = $("#savePass"), copyPass = $("#copyPass"), passBack = $("#passBack");
  const ceremony = $("#ceremony"), ceremonyStars = $("#ceremonyStars"), ceremonyQuote = $("#ceremonyQuote"), ceremonySkip = $("#ceremonySkip");
  const toastEl = $("#toast"), liveEl = $("#live"), soundBtn = $("#soundBtn"), mapBtn = $("#mapBtn"), mapDot = $("#mapDot"), brandHome = $("#brandHome");
  const topbar = $("#topbar"), stageMeta = $("#stageMeta");

  /* ------------------------- 状态 ------------------------- */
  const state = {
    shard: false, name: "", issueDate: "",
    asked: new Set(), turns: 0, openingStarted: false, offerShown: false, doneOfferAdded: false,
    panelOpen: false, typing: false, opening: false,
    phase: "cover", transitioning: false, inCeremony: false, resetArmed: false, enteredOnce: false
  };
  const modalStack = [];
  let modalOpener = null;
  let stage = null;
  let audioReady = false;
  let toastTimer = 0;
  let sessionId = 0;
  let activeTypeCancel = null;
  let introRun = 0, introWaiting = null, introSkipped = false;
  let ceremonyFinish = null;
  const convHistory = [];

  function loadSaved() {
    try {
      const raw = window.localStorage.getItem(C.meta.storageKey); if (!raw) return;
      const d = JSON.parse(raw); if (!d || typeof d !== "object") return;
      if (d.shard === true) { state.shard = true; state.issueDate = (typeof d.issueDate === "string" && d.issueDate) ? d.issueDate : todayStamp(); }
      if (typeof d.name === "string") state.name = clampText(d.name.trim(), 10);
    } catch (e) { /* localStorage 不可用时保持本次会话状态 */ }
  }
  function persistState() {
    try { window.localStorage.setItem(C.meta.storageKey, JSON.stringify({ shard: state.shard, name: state.name, issueDate: state.issueDate })); } catch (e) { /* 忽略 */ }
  }

  /* ------------------------- 小工具 ------------------------- */
  function toast(msg, ms) {
    if (!toastEl) return; toastEl.textContent = msg; toastEl.classList.add("is-on");
    window.clearTimeout(toastTimer); toastTimer = window.setTimeout(() => toastEl.classList.remove("is-on"), ms || 2600);
  }
  function hideToast() { if (!toastEl) return; window.clearTimeout(toastTimer); toastEl.classList.remove("is-on"); }
  function announce(msg) { if (liveEl) liveEl.textContent = ""; window.setTimeout(() => { if (liveEl) liveEl.textContent = msg; }, 30); }
  function safeFocus(el) {
    if (!el || !el.isConnected || el.hidden || el.disabled) return false;
    try { if (el.getClientRects().length === 0) return false; el.focus({ preventScroll: true }); return document.activeElement === el; } catch (e) { return false; }
  }
  function getFocusable(root) {
    if (!root) return [];
    return $$('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])', root).filter((el) => !el.disabled && !el.hidden && !el.closest("[hidden]") && el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== "hidden");
  }
  function trapFocus(e, root) {
    const f = getFocusable(root); if (!f.length) return;
    const first = f[0], last = f[f.length - 1], active = document.activeElement;
    if (!root.contains(active)) { e.preventDefault(); first.focus({ preventScroll: true }); return; }
    if (e.shiftKey && active === first) { e.preventDefault(); last.focus({ preventScroll: true }); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus({ preventScroll: true }); }
  }

  /* ------------------------- 声音 ------------------------- */
  function syncSoundButton() {
    if (!window.NightSound) return;
    const on = window.NightSound.isEnabled();
    soundBtn.classList.toggle("is-muted", !on);
    soundBtn.setAttribute("aria-pressed", String(on));
    soundBtn.setAttribute("aria-label", on ? "关闭环境音" : "开启环境音");
  }
  function sceneNameFor(phase) { return phase === "awake" ? "awake" : phase === "intro" ? "intro" : phase === "idle" ? "idle" : "cover"; }
  function ensureAudio() {
    if (audioReady || !window.NightSound) return;
    audioReady = true; window.NightSound.init(); window.NightSound.setScene(sceneNameFor(state.phase)); syncSoundButton();
  }
  function sfx(name) { if (window.NightSound) window.NightSound.sfx(name); }
  function tone(name) { sfx(name); }

  /* ------------------------- 阶段与热点 ------------------------- */
  function setPhase(phase) {
    state.phase = phase;
    ["cover", "intro", "idle", "awake"].forEach((p) => document.body.classList.toggle("phase-" + p, p === phase));
    updateHotspot();
    if (window.NightSound) window.NightSound.setScene(sceneNameFor(phase));
  }
  function positionHotspot() {
    if (!stage || hotspot.hidden) return;
    const p = stage.project(856, 470); hotspot.style.left = p.x.toFixed(1) + "px"; hotspot.style.top = p.y.toFixed(1) + "px";
  }
  function updateHotspot() {
    const visible = state.phase === "idle" && !state.panelOpen && modalStack.length === 0;
    hotspot.hidden = !visible; if (visible) positionHotspot();
  }
  function updateAppHeight() {
    const vh = (window.visualViewport && window.visualViewport.height) ? window.visualViewport.height : window.innerHeight;
    document.documentElement.style.setProperty("--app-h", Math.round(vh) + "px");
    window.requestAnimationFrame(() => { if (stage) stage.resize(); positionHotspot(); });
  }

  /* ------------------------- 弹窗栈与焦点 ------------------------- */
  function modalEl(id) { return document.getElementById(id); }
  function updateMapAria() { mapBtn.setAttribute("aria-expanded", String(modalStack.includes("starModal"))); }
  function pushModal(id) {
    if (modalStack.includes(id)) return;
    const el = modalEl(id); if (!el) return;
    if (modalStack.length === 0) modalOpener = document.activeElement;
    el.hidden = false; modalStack.push(id); updateHotspot(); updateMapAria();
  }
  function focusTopModal() {
    const id = modalStack[modalStack.length - 1]; if (!id) return;
    const el = modalEl(id); if (!el) return;
    const f = el.querySelector(".modal__x") || getFocusable(el)[0]; safeFocus(f);
  }
  function restoreModalFocus() {
    const el = modalOpener; modalOpener = null;
    if (safeFocus(el)) return;
    if (state.panelOpen) { safeFocus(panel); if (!safeFocus(askInput)) safeFocus(panelClose); }
    else if (state.phase === "idle") safeFocus(hotspot);
    else if (state.phase === "cover") safeFocus(enterBtn);
  }
  function popModal(id) {
    const idx = modalStack.lastIndexOf(id);
    const el = modalEl(id);
    if (idx < 0) { if (el) el.hidden = true; return; }
    modalStack.splice(idx, 1); if (el) el.hidden = true;
    if (id === "factModal") { factToPass.hidden = true; }
    updateHotspot(); updateMapAria();
    if (modalStack.length) focusTopModal(); else restoreModalFocus();
  }
  function resetResetButton() { state.resetArmed = false; resetBtn.textContent = "重新开始今晚"; }

  /* ------------------------- 星图绘制 ------------------------- */
  function getStars() {
    return C.stars.map((s, i) => {
      const lit = i === 0 ? !!state.shard : false;
      const detail = i === 0 ? (lit ? "已唤醒" : "待唤醒") : s.detail;
      return { no: s.no, name: s.name, date: s.date, lit: lit, detail: detail };
    });
  }
  function buildConstellation(prefix) {
    const stars = getStars(); const P = [[112, 238], [262, 110], [412, 214]];
    const L = [];
    L.push('<svg class="constellation" viewBox="0 0 520 390" aria-hidden="true" focusable="false">');
    L.push('<defs><radialGradient id="' + prefix + '-halo" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe2a6" stop-opacity=".78"/><stop offset=".35" stop-color="#efbb77" stop-opacity=".28"/><stop offset="1" stop-color="#efbb77" stop-opacity="0"/></radialGradient><filter id="' + prefix + '-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>');
    L.push('<ellipse class="cs-orbit" cx="262" cy="196" rx="230" ry="138" transform="rotate(-10 262 196)"/><ellipse class="cs-orbit cs-orbit--inner" cx="262" cy="188" rx="150" ry="82" transform="rotate(10 262 188)"/>');
    const bg = [[36, 74, 1.1, .5], [70, 318, .9, .35], [96, 46, .8, .3], [166, 132, 1.2, .4], [188, 46, .7, .3], [224, 318, 1, .35], [310, 354, .9, .3], [352, 182, .8, .28], [388, 44, 1, .32], [468, 68, 1.1, .4], [488, 286, .8, .32], [448, 348, 1.2, .36], [168, 286, .8, .3], [336, 300, .7, .28], [498, 154, .8, .25], [24, 184, .7, .25]];
    for (const b of bg) L.push('<circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + b[2] + '" fill="#f2dfb7" opacity="' + b[3] + '"/>');
    for (const m of [[54, 152], [334, 54], [464, 96], [200, 338], [460, 326]]) {
      L.push('<path class="cs-plus" d="M' + (m[0] - 5) + ' ' + m[1] + 'h10M' + m[0] + ' ' + (m[1] - 5) + 'v10"/>');
    }
    for (const pair of [[0, 1], [0, 2], [1, 2]]) {
      const a = P[pair[0]], b = P[pair[1]];
      L.push('<line class="cs-link' + ((stars[pair[0]].lit && stars[pair[1]].lit) ? " cs-link--lit" : "") + '" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"/>');
    }
    const labels = [
      { x: 112, y: 270, sy: 286, label: stars[0].name, sub: stars[0].lit ? (stars[0].date + " · 已点亮") : "待唤醒" },
      { x: 262, y: 78, sy: 94, label: "第二夜", sub: stars[1].lit ? "已点亮" : "尚未启封" },
      { x: 412, y: 244, sy: 260, label: "第三夜", sub: stars[2].lit ? "已点亮" : "尚未启封" }
    ];
    for (let i = 0; i < 3; i++) {
      const s = stars[i], p = P[i], l = labels[i];
      if (s.lit) {
        L.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="46" fill="url(#' + prefix + '-halo)"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="19" fill="none" stroke="rgba(244,216,164,.38)" stroke-width="1"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="10" fill="#f4d8a4" filter="url(#' + prefix + '-glow)"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="#fff4da"/>');
      } else {
        L.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="19" fill="none" stroke="rgba(224,196,144,.13)" stroke-width="1" stroke-dasharray="2 4"/><circle class="cs-star-core" cx="' + p[0] + '" cy="' + p[1] + '" r="10"/><path class="cs-plus" d="M' + (p[0] - 8) + ' ' + p[1] + 'h16M' + p[0] + ' ' + (p[1] - 8) + 'v16"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.8" fill="rgba(242,221,186,.55)"/>');
      }
      L.push('<text class="cs-label' + (s.lit ? " cs-label--lit" : "") + '" x="' + l.x + '" y="' + l.y + '" text-anchor="middle">' + esc(l.label) + '</text>');
      L.push('<text class="cs-sub" x="' + l.x + '" y="' + l.sy + '" text-anchor="middle">' + esc(l.sub) + '</text>');
    }
    L.push("</svg>"); return L.join("");
  }
  function renderConstellations() {
    coverConstellation.innerHTML = buildConstellation("cover");
    starmap.innerHTML = buildConstellation("map");
  }
  function renderStarLegend() {
    const stars = getStars();
    starLegend.innerHTML = stars.map((s) => '<li class="' + (s.lit ? "is-lit" : "") + '"><span class="legend-no">' + esc(s.no) + '</span><span>' + esc(s.name) + '</span><span class="legend-state">' + esc(s.lit ? s.detail : "待唤醒") + '</span></li>').join("");
  }
  function updateStarModalCopy() {
    starLead.textContent = state.shard ? "第一颗星已经亮了。还有两夜，在等着被想起。" : "星图上现在还是暗的。靠近醒着的展品，收下第一枚记忆碎片。";
    mapPrimary.textContent = state.shard ? "生成我的夜游证" : (state.phase === "cover" ? "推门入馆，靠近展品" : (state.panelOpen ? "回到展柜前" : "回到展厅，靠近展品"));
    renderStarLegend();
  }
  function updateProgressUI() {
    if (state.shard) {
      coverProgress.textContent = "已唤醒 1 / 3 颗星 · 进度保存在本机";
      enterBtnText.textContent = "回到夜馆"; coverMapBtn.textContent = "查看我的星图"; mapDot.hidden = false;
    } else {
      coverProgress.textContent = "进度只保存在本机";
      enterBtnText.textContent = "推开夜馆的门"; coverMapBtn.textContent = "先看看星图"; mapDot.hidden = true;
    }
  }
  function refreshStarViews() { renderConstellations(); renderStarLegend(); updateStarModalCopy(); updateProgressUI(); }

  /* ------------------------- 对话面板 ------------------------- */
  let pendingThinking = null;
  let activeAbort = null;

  function scrollLog(smooth) {
    if (!log) return;
    if (smooth && !REDUCED && log.scrollTo) { try { log.scrollTo({ top: log.scrollHeight, behavior: "smooth" }); return; } catch (e) { /* fallthrough */ } }
    log.scrollTop = log.scrollHeight;
  }
  function syncAskState() { askSend.disabled = state.typing || !askInput.value.trim(); }
  function setTyping(v) {
    state.typing = !!v; syncAskState();
    $$(".chip", suggest).forEach((b) => { b.disabled = state.typing; });
  }
  function renderSuggestions() {
    suggest.innerHTML = "";
    if (state.typing || !state.panelOpen) { suggest.hidden = true; return; }
    const remaining = C.suggestions.filter((s) => !state.asked.has(s.id)).slice(0, 3);
    if (!remaining.length) { suggest.hidden = true; return; }
    remaining.forEach((s) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.dataset.id = s.id; b.textContent = s.label;
      b.addEventListener("click", () => { if (state.typing) return; sfx("ui"); handleAsk(s.label, s.id); });
      suggest.appendChild(b);
    });
    suggest.hidden = false;
  }

  function typeMessage(p, text) {
    return new Promise((resolve) => {
      const pref = C.typewriter || {};
      const intervalMs = pref.intervalMs == null ? 24 : Number(pref.intervalMs);
      const stepChars = Math.max(1, Number(pref.charsPerTick) || 1);
      const pauseMs = pref.punctuationPauseMs == null ? 110 : Number(pref.punctuationPauseMs);
      if (REDUCED || !(intervalMs > 0)) { p.textContent = text; scrollLog(true); resolve(); return; }
      const tn = document.createTextNode(""); const caret = document.createElement("span"); caret.className = "caret"; caret.setAttribute("aria-hidden", "true");
      p.textContent = ""; p.appendChild(tn); p.appendChild(caret);
      let i = 0, timer = 0, done = false;
      const finish = () => {
        if (done) return; done = true; window.clearTimeout(timer); if (activeTypeCancel === cancel) activeTypeCancel = null;
        caret.remove(); p.textContent = text; scrollLog(true); resolve();
      };
      const cancel = () => {
        if (done) return; done = true; window.clearTimeout(timer); if (activeTypeCancel === cancel) activeTypeCancel = null;
        caret.remove(); p.textContent = text; resolve();
      };
      activeTypeCancel = cancel;
      const step = () => {
        if (done) return;
        if (i >= text.length) { finish(); return; }
        const chunk = text.slice(i, i + stepChars); i += chunk.length; tn.data = text.slice(0, i); scrollLog(false);
        const last = chunk[chunk.length - 1]; let delay = intervalMs;
        if ("。！？…".indexOf(last) !== -1) delay += pauseMs * 1.4;
        else if ("，；：、".indexOf(last) !== -1) delay += pauseMs * 0.6;
        else if (last === "\n") delay += 70;
        timer = window.setTimeout(step, delay);
      };
      timer = window.setTimeout(step, 180);
    });
  }

  function addExhibitMessage(text, opts) {
    opts = opts || {};
    const msg = document.createElement("div"); msg.className = "msg msg--exhibit";
    const rail = document.createElement("div"); rail.className = "msg__rail"; rail.setAttribute("aria-hidden", "true");
    const body = document.createElement("div"); body.className = "msg__body";
    const name = document.createElement("div"); name.className = "msg__name";
    const dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true"); name.appendChild(dot); name.appendChild(document.createTextNode(opts.name || C.exhibit.name));
    const p = document.createElement("p"); p.className = "msg__text";
    body.appendChild(name); body.appendChild(p); msg.appendChild(rail); msg.appendChild(body);
    log.appendChild(msg); scrollLog(true);
    if (opts.animate) return typeMessage(p, String(text));
    p.textContent = text; scrollLog(); return Promise.resolve();
  }
  function addUserMessage(text) {
    const msg = document.createElement("div"); msg.className = "msg msg--user";
    const body = document.createElement("div"); body.className = "msg__body"; body.textContent = text;
    msg.appendChild(body); log.appendChild(msg); scrollLog(); return msg;
  }
  function addThinking() {
    const msg = document.createElement("div"); msg.className = "msg msg--thinking";
    const rail = document.createElement("div"); rail.className = "msg__rail"; rail.setAttribute("aria-hidden", "true");
    const body = document.createElement("div"); body.className = "msg__body";
    const p = document.createElement("p"); p.className = "msg__text"; p.textContent = "它正在想……";
    body.appendChild(p); msg.appendChild(rail); msg.appendChild(body); log.appendChild(msg); return msg;
  }

  function createShardCard(done) {
    const wrap = document.createElement("div"); wrap.className = "shard-offer" + (done ? " shard-offer--done" : "");
    const icon = document.createElement("div"); icon.className = "shard-offer__icon"; icon.setAttribute("aria-hidden", "true"); icon.innerHTML = STAR_ICON;
    const body = document.createElement("div"); body.className = "shard-offer__body";
    const eb = document.createElement("p"); eb.className = "shard-offer__eyebrow";
    const h = document.createElement("h3"); const p = document.createElement("p"); p.className = "shard-offer__text";
    const actions = document.createElement("div"); actions.className = "shard-offer__actions";
    body.appendChild(eb); body.appendChild(h); body.appendChild(p); body.appendChild(actions); wrap.appendChild(icon); wrap.appendChild(body);
    if (done) {
      eb.textContent = "MEMORY FRAGMENT · 01 · 已收下";
      h.textContent = C.exhibit.shardTitle;
      p.textContent = "记忆碎片 01「" + C.exhibit.shardMark + "」已经放进你的星图。";
      const mapB = document.createElement("button"); mapB.type = "button"; mapB.className = "btn btn--ghost btn--small"; mapB.textContent = "查看星图";
      mapB.addEventListener("click", () => { sfx("ui"); openStarModal("panel"); }); actions.appendChild(mapB);
    } else {
      eb.textContent = "MEMORY FRAGMENT · 01";
      h.textContent = "它想把一枚记忆碎片交给你。";
      p.textContent = "「" + C.exhibit.shardMark + "」——" + stateSafeQuote() + "收下后，星图上的第一颗星会亮起。";
      const accept = document.createElement("button"); accept.type = "button"; accept.className = "btn btn--primary btn--small"; accept.textContent = "收下记忆碎片";
      const check = document.createElement("button"); check.type = "button"; check.className = "btn btn--ghost btn--small"; check.textContent = "先核对设定卡";
      accept.addEventListener("click", () => { if (state.shard) return; accept.disabled = true; check.disabled = true; sfx("ui"); acceptShard(wrap); });
      check.addEventListener("click", () => { sfx("ui"); openFactModal("offer"); });
      actions.appendChild(accept); actions.appendChild(check);
    }
    return wrap;
  }
  function stateSafeQuote() {
    const raw = C.pass && C.pass.quote ? C.pass.quote : C.exhibit.shardTitle;
    return raw;
  }
  function offerShard() {
    if (state.shard || state.offerShown || !state.panelOpen) return;
    state.offerShown = true;
    log.appendChild(createShardCard(false)); scrollLog(true); announce("展品想把一枚记忆碎片交给你。");
  }
  function appendDoneOffer() {
    if (!state.shard || state.doneOfferAdded) return;
    state.doneOfferAdded = true;
    log.appendChild(createShardCard(true)); scrollLog();
  }
  function acceptShard(el) {
    if (state.shard) return;
    state.shard = true; state.doneOfferAdded = true;
    if (!state.issueDate) state.issueDate = todayStamp();
    persistState(); refreshStarViews();
    if (el) {
      el.classList.add("shard-offer--done");
      const eb = el.querySelector(".shard-offer__eyebrow"); if (eb) eb.textContent = "MEMORY FRAGMENT · 01 · 已收下";
      const h = el.querySelector("h3"); if (h) h.textContent = C.exhibit.shardTitle;
      const p = el.querySelector(".shard-offer__text"); if (p) p.textContent = "记忆碎片 01「" + C.exhibit.shardMark + "」已经放进你的星图。";
      const actions = el.querySelector(".shard-offer__actions"); if (actions) {
        actions.innerHTML = "";
        const mapB = document.createElement("button"); mapB.type = "button"; mapB.className = "btn btn--ghost btn--small"; mapB.textContent = "查看星图";
        mapB.addEventListener("click", () => { sfx("ui"); openStarModal("panel"); }); actions.appendChild(mapB);
      }
    }
    sfx("shard");
    window.setTimeout(async () => {
      await playCeremony();
      openStarModal("ceremony");
    }, 120);
  }

  function openPanel() {
    if (state.panelOpen || state.phase !== "idle" || modalStack.length) return;
    ensureAudio(); hideToast();
    const sid = ++sessionId; state.panelOpen = true;
    setPhase("awake"); document.body.classList.add("panel-open");
    panel.classList.add("is-open"); panel.removeAttribute("inert"); panel.setAttribute("aria-hidden", "false");
    if (stage) { stage.setMode("awake"); stage.setLight(1); stage.setWake(1); }
    sfx("wake"); updateHotspot();
    if (window.matchMedia("(min-width: 900px) and (pointer: fine)").matches) {
      window.setTimeout(() => { if (state.panelOpen && sid === sessionId) safeFocus(askInput); }, 480);
    }
    if (!state.openingStarted) {
      state.openingStarted = true; state.opening = true; setTyping(true); syncAskState(); renderSuggestions(); scrollLog(true);
      (async () => {
        await addExhibitMessage(C.exhibit.opening, { animate: true });
        if (sid !== sessionId || !state.panelOpen) return;
        state.opening = false; setTyping(false); syncAskState(); renderSuggestions(); scrollLog(true);
        if (state.shard) appendDoneOffer();
      })();
    } else {
      state.opening = false; setTyping(false); syncAskState(); renderSuggestions(); scrollLog(true);
      if (state.shard) appendDoneOffer();
    }
  }
  function closePanel(opts) {
    opts = opts || {};
    if (!state.panelOpen) return;
    sessionId++;
    if (activeTypeCancel) activeTypeCancel();
    if (activeAbort) { try { activeAbort.abort(); } catch (e) { /* 忽略 */ } activeAbort = null; }
    if (pendingThinking) { pendingThinking.remove(); pendingThinking = null; }
    state.opening = false; setTyping(false); suggest.hidden = true;
    state.panelOpen = false;
    document.body.classList.remove("panel-open");
    panel.classList.remove("is-open"); panel.setAttribute("aria-hidden", "true"); panel.setAttribute("inert", "");
    if (stage) { stage.setMode(opts.toCover ? "cover" : "idle"); stage.setWake(0); if (!opts.toCover) stage.setLight(1); }
    if (!opts.toCover) setPhase("idle");
    if (!opts.noSound) sfx("close");
    if (!opts.toCover) {
      updateHotspot();
      window.setTimeout(() => { if (!state.panelOpen && state.phase === "idle" && modalStack.length === 0) safeFocus(hotspot); }, 60);
    }
  }

  function normalizeQuestion(q) { return String(q == null ? "" : q).toLowerCase().replace(/\s+/g, ""); }
  function matchIntent(q) {
    const s = normalizeQuestion(q); let best = null, bestScore = 0;
    for (const item of C.qa) {
      for (const raw of item.keywords) {
        const kw = normalizeQuestion(raw); if (!kw) continue;
        let hit = false;
        if (/^[a-z0-9]+$/.test(kw)) { const re = new RegExp("(^|[^a-z0-9])" + kw + "([^a-z0-9]|$)"); hit = re.test(s); }
        else { hit = s.indexOf(kw) !== -1; }
        if (hit && kw.length > bestScore) { best = item; bestScore = kw.length; }
      }
    }
    return best;
  }
  async function requestAiReply(question, history) {
    const endpoint = C.ai && C.ai.endpoint ? String(C.ai.endpoint).trim() : ""; if (!endpoint) return null;
    const ctrl = new AbortController(); activeAbort = ctrl;
    const timer = window.setTimeout(() => { try { ctrl.abort(); } catch (e) { /* 忽略 */ } }, (C.ai && C.ai.timeoutMs) || 12000);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ exhibitId: C.exhibit.id, question: question, history: history }), signal: ctrl.signal });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data.reply === "string" && data.reply.trim()) return clampText(data.reply.trim(), 1200);
      return null;
    } catch (e) { return null; }
    finally { window.clearTimeout(timer); if (activeAbort === ctrl) activeAbort = null; }
  }

  async function handleAsk(rawText, forcedId) {
    const text = String(rawText == null ? "" : rawText).trim();
    if (!text || state.typing || !state.panelOpen) return;
    const sid = sessionId;
    setTyping(true); suggest.hidden = true;
    addUserMessage(text); askInput.value = ""; syncAskState();
    const forced = forcedId ? C.qa.find((item) => item.id === forcedId) : null;
    const matched = forced || matchIntent(text);
    const history = convHistory.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    pendingThinking = addThinking(); scrollLog();
    await sleep(REDUCED ? 160 : 420);
    if (sid !== sessionId || !state.panelOpen) return;
    let reply = null;
    if (C.ai && C.ai.endpoint && String(C.ai.endpoint).trim()) reply = await requestAiReply(text, history);
    if (sid !== sessionId || !state.panelOpen) return;
    if (!reply) reply = matched ? matched.reply : C.fallback;
    if (pendingThinking) { pendingThinking.remove(); pendingThinking = null; }
    convHistory.push({ role: "user", content: text }); convHistory.push({ role: "assistant", content: reply });
    if (convHistory.length > 16) convHistory.splice(0, convHistory.length - 16);
    await addExhibitMessage(reply, { animate: true });
    if (sid !== sessionId || !state.panelOpen) return;
    state.turns += 1; if (matched) state.asked.add(matched.id);
    setTyping(false); syncAskState(); renderSuggestions(); scrollLog(true);
    if (state.turns >= (C.shardAfterTurns || 3) && !state.shard) offerShard();
    else if (state.shard) appendDoneOffer();
  }

  /* ------------------------- 设定卡 ------------------------- */
  function openFactModal(source) {
    const fc = C.factCard || {};
    if (factKicker) factKicker.textContent = fc.kicker || "";
    factTitle.textContent = fc.title || C.exhibit.name;
    factLead.textContent = fc.lead || "";
    factRows.innerHTML = "";
    (fc.rows || []).forEach((row) => {
      const wrap = document.createElement("div"); wrap.className = "factcard__row";
      const dt = document.createElement("dt"); dt.textContent = row.label || "";
      const dd = document.createElement("dd"); dd.textContent = row.text || "";
      wrap.appendChild(dt); wrap.appendChild(dd); factRows.appendChild(wrap);
    });
    factNote.textContent = fc.note || "";
    factSource.textContent = fc.source || "";
    factClose.textContent = source === "offer" ? "我再想想" : "收好设定卡";
    factToPass.hidden = !state.shard;
    if (!modalStack.includes("factModal")) pushModal("factModal");
    window.setTimeout(() => { if (modalStack[modalStack.length - 1] === "factModal") safeFocus(factClose); }, 40);
    announce("已打开馆藏设定卡。");
  }

  /* ------------------------- 星图 ------------------------- */
  let resetArmTimer = 0;
  function openStarModal(source) {
    if (modalStack.includes("starModal")) { focusTopModal(); return; }
    renderConstellations(); updateStarModalCopy(); resetResetButton();
    pushModal("starModal");
    window.setTimeout(() => { if (modalStack[modalStack.length - 1] === "starModal") focusTopModal(); }, 40);
  }
  function handleMapPrimary() {
    if (state.shard) { openPassModal("map"); return; }
    popModal("starModal");
    if (state.phase === "cover") { enterFromCover(); }
    else if (state.panelOpen) { window.setTimeout(() => safeFocus(askInput), 40); }
    else if (state.phase === "idle") { safeFocus(hotspot); }
  }
  function handleResetClick() {
    if (!state.resetArmed) {
      state.resetArmed = true; resetBtn.textContent = "再点一次，确认重置";
      window.clearTimeout(resetArmTimer);
      resetArmTimer = window.setTimeout(() => { if (state.resetArmed) resetResetButton(); }, 5000);
      announce("再点一次，将清空保存在本机的夜游进度。");
      return;
    }
    window.clearTimeout(resetArmTimer); resetResetButton();
    try { window.localStorage.removeItem(C.meta.storageKey); } catch (e) { /* 忽略 */ }
    window.location.reload();
  }

  /* ------------------------- 夜游证 ------------------------- */
  const PASS_SERIF = "\"STZhongsong\",\"FangSong\",\"SimSun\",\"Songti SC\",\"Noto Serif SC\",serif";
  const PASS_SERIF_DISPLAY = "\"STZhongsong\",\"SimSun\",\"Songti SC\",\"Noto Serif SC\",serif";
  const PASS_SANS = "\"Microsoft YaHei\",\"PingFang SC\",\"Noto Sans SC\",sans-serif";
  function passSpaced(g, text, x, y, spacing, align) {
    const chars = Array.from(String(text == null ? "" : text));
    const widths = []; let total = 0;
    chars.forEach((ch) => { const w = g.measureText(ch).width; widths.push(w); total += w; });
    total += spacing * Math.max(0, chars.length - 1);
    let cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
    const prev = g.textAlign; g.textAlign = "left";
    chars.forEach((ch, i) => { g.fillText(ch, cx, y); cx += widths[i] + spacing; });
    g.textAlign = prev; return total;
  }
  function passSpark(g, x, y, r, color) {
    g.save(); g.translate(x, y); g.beginPath();
    g.moveTo(0, -r); g.quadraticCurveTo(r * 0.14, -r * 0.14, r, 0); g.quadraticCurveTo(r * 0.14, r * 0.14, 0, r);
    g.quadraticCurveTo(-r * 0.14, r * 0.14, -r, 0); g.quadraticCurveTo(-r * 0.14, -r * 0.14, 0, -r);
    g.closePath(); g.fillStyle = color; g.fill(); g.restore();
  }
  function passRoundRect(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath(); g.moveTo(x + rr, y); g.lineTo(x + w - rr, y); g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr); g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h); g.quadraticCurveTo(x, y + h, x, y + h - rr); g.lineTo(x, y + rr); g.quadraticCurveTo(x, y, x + rr, y); g.closePath();
  }
  function passEllipse(g, cx, cy, rx, ry, angle) { g.beginPath(); g.ellipse(cx, cy, rx, ry, angle, 0, Math.PI * 2); g.stroke(); }
  function passKeeperName() {
    const P = C.pass || {};
    const raw = state.name && state.name.trim() ? state.name.trim() : (P.defaultName || "无名守夜人");
    return clampText(raw, 10);
  }

  function drawPass() {
    const g = passCanvas.getContext("2d"); if (!g) return;
    const W = 1080, H = 1500;
    const P = C.pass || {};
    const name = passKeeperName();
    const issue = state.issueDate || todayStamp();
    const quote = P.quote || "一件衣服，记住了一个日子。";
    const shardLine = P.shardLine || "记忆碎片 01 ·「1218」";
    const exhibitLine = P.exhibitLine || "01 · 值守员作训服";
    const serialPrefix = P.serialPrefix || "NO. 1218";
    const museum = P.museum || C.meta.school;
    g.save();
    g.clearRect(0, 0, W, H);
    /* 背景 */
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0a1d18"); bg.addColorStop(0.48, "#06130f"); bg.addColorStop(1, "#030907");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(540, 250, 20, 540, 320, 760);
    glow.addColorStop(0, "rgba(34,87,72,.45)"); glow.addColorStop(0.55, "rgba(15,45,36,.18)"); glow.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    /* 星尘：固定种子，保证每次导出同一张图 */
    let seed = 1218;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 190; i++) {
      const x = rnd() * W, y = rnd() * H, r = 0.5 + rnd() * 1.5, a = 0.08 + rnd() * 0.34;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = "rgba(244,224,188," + a.toFixed(3) + ")"; g.fill();
    }
    for (let i = 0; i < 10; i++) { passSpark(g, 90 + rnd() * 900, 90 + rnd() * 1320, 4 + rnd() * 5, "rgba(244,224,188," + (0.18 + rnd() * 0.25).toFixed(2) + ")"); }
    /* 边框与四角 */
    g.strokeStyle = "rgba(217,182,120,.72)"; g.lineWidth = 2.4; passRoundRect(g, 40, 40, 1000, 1420, 28); g.stroke();
    g.strokeStyle = "rgba(217,182,120,.24)"; g.lineWidth = 1.2; passRoundRect(g, 56, 56, 968, 1388, 18); g.stroke();
    [[74, 74], [1006, 74], [74, 1426], [1006, 1426]].forEach((p) => { g.save(); g.translate(p[0], p[1]); g.rotate(Math.PI / 4); g.fillStyle = "rgba(217,182,120,.7)"; g.fillRect(-4, -4, 8, 8); g.restore(); });

    /* 刊头 */
    g.textBaseline = "alphabetic"; g.textAlign = "center";
    g.fillStyle = "rgba(224,190,132,.78)"; g.font = "500 23px " + PASS_SANS;
    passSpaced(g, P.kicker || "AFTER HOURS · NIGHT PASS", 540, 142, 7, "center");
    g.strokeStyle = "rgba(217,182,120,.3)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(378, 177); g.lineTo(510, 177); g.moveTo(570, 177); g.lineTo(702, 177); g.stroke();
    passSpark(g, 540, 177, 9, "rgba(236,206,154,.9)");

    /* 大标题 */
    g.save();
    const titleGrad = g.createLinearGradient(0, 205, 0, 348);
    titleGrad.addColorStop(0, "#fff8e9"); titleGrad.addColorStop(0.55, "#efd7aa"); titleGrad.addColorStop(1, "#c99d5e");
    g.fillStyle = titleGrad; g.font = "700 154px " + PASS_SERIF_DISPLAY; g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 24; g.shadowOffsetY = 8;
    passSpaced(g, P.title || "闭馆之后", 540, 335, 20, "center");
    g.restore();
    g.fillStyle = "rgba(244,232,211,.92)"; g.font = "500 42px " + PASS_SERIF; g.textAlign = "center";
    passSpaced(g, P.label || "夜游证", 540, 414, 46, "center");
    g.strokeStyle = "rgba(217,182,120,.3)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(166, 474); g.lineTo(494, 474); g.moveTo(586, 474); g.lineTo(914, 474); g.stroke();
    passSpark(g, 540, 474, 11, "rgba(230,196,141,.92)");

    /* 星图 */
    const A = [314, 752], B = [540, 592], Cc = [766, 746];
    g.save();
    g.strokeStyle = "rgba(217,182,120,.16)"; g.lineWidth = 1.2; g.setLineDash([3, 9]);
    passEllipse(g, 540, 704, 276, 150, -0.18); passEllipse(g, 540, 696, 185, 92, 0.14);
    g.setLineDash([5, 7]); g.strokeStyle = "rgba(230,202,151,.34)"; g.lineWidth = 1.6;
    [[A, B], [A, Cc], [B, Cc]].forEach((pair) => { g.beginPath(); g.moveTo(pair[0][0], pair[0][1]); g.lineTo(pair[1][0], pair[1][1]); g.stroke(); });
    g.setLineDash([]);
    [B, Cc].forEach((p) => {
      g.beginPath(); g.arc(p[0], p[1], 21, 0, Math.PI * 2); g.strokeStyle = "rgba(224,196,144,.22)"; g.lineWidth = 1.3; g.stroke();
      g.beginPath(); g.moveTo(p[0] - 10, p[1]); g.lineTo(p[0] + 10, p[1]); g.moveTo(p[0], p[1] - 10); g.lineTo(p[0], p[1] + 10); g.strokeStyle = "rgba(224,196,144,.38)"; g.lineWidth = 1.6; g.stroke();
      g.beginPath(); g.arc(p[0], p[1], 2.5, 0, Math.PI * 2); g.fillStyle = "rgba(240,222,190,.6)"; g.fill();
    });
    const hg = g.createRadialGradient(A[0], A[1], 4, A[0], A[1], 120);
    hg.addColorStop(0, "rgba(255,226,166,.62)"); hg.addColorStop(0.35, "rgba(239,187,119,.22)"); hg.addColorStop(1, "rgba(239,187,119,0)");
    g.fillStyle = hg; g.beginPath(); g.arc(A[0], A[1], 120, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(A[0], A[1], 36, 0, Math.PI * 2); g.strokeStyle = "rgba(244,216,164,.4)"; g.lineWidth = 1.4; g.stroke();
    g.beginPath(); g.arc(A[0], A[1], 23, 0, Math.PI * 2); g.fillStyle = "rgba(239,187,119,.16)"; g.fill();
    g.beginPath(); g.arc(A[0], A[1], 14, 0, Math.PI * 2); g.fillStyle = "#f1d194"; g.shadowColor = "rgba(255,220,150,.9)"; g.shadowBlur = 26; g.fill();
    g.shadowBlur = 0; g.shadowColor = "transparent";
    g.beginPath(); g.arc(A[0], A[1], 4.5, 0, Math.PI * 2); g.fillStyle = "#fff7e4"; g.fill();
    g.strokeStyle = "rgba(255,231,190,.6)"; g.lineWidth = 1.2; g.beginPath();
    g.moveTo(A[0] - 46, A[1]); g.lineTo(A[0] - 26, A[1]); g.moveTo(A[0] + 26, A[1]); g.lineTo(A[0] + 46, A[1]);
    g.moveTo(A[0], A[1] - 46); g.lineTo(A[0], A[1] - 26); g.moveTo(A[0], A[1] + 26); g.lineTo(A[0], A[1] + 46); g.stroke();
    g.restore();
    g.textAlign = "center";
    g.fillStyle = "#ebd9b8"; g.font = "500 28px " + PASS_SANS; g.fillText(exhibitLine, A[0], 838);
    g.fillStyle = "rgba(224,190,132,.86)"; g.font = "500 22px " + PASS_SANS; passSpaced(g, "12.18", A[0], 872, 4, "center");
    g.fillStyle = "rgba(212,203,184,.42)"; g.font = "500 25px " + PASS_SERIF; g.fillText("第二夜", B[0], 552); g.fillText("第三夜", Cc[0], 808);

    /* 题记（过长时自动缩小） */
    const quoteText = "「" + quote + "」";
    let qSize = 40; g.font = "500 " + qSize + "px " + PASS_SERIF;
    const qWidth = g.measureText(quoteText).width;
    if (qWidth > 850) { qSize = Math.max(22, Math.floor(qSize * 850 / qWidth)); g.font = "500 " + qSize + "px " + PASS_SERIF; }
    g.fillStyle = "#eaddc6"; g.textAlign = "center"; g.fillText(quoteText, 540, 958);

    /* 落款信息框 */
    g.save();
    passRoundRect(g, 112, 1024, 856, 182, 18);
    g.fillStyle = "rgba(255,255,255,.028)"; g.fill();
    g.strokeStyle = "rgba(217,182,120,.2)"; g.lineWidth = 1.3; g.stroke();
    g.textAlign = "left";
    g.fillStyle = "rgba(224,190,132,.82)"; g.font = "500 22px " + PASS_SANS; passSpaced(g, P.keeperLabel || "守夜人", 148, 1072, 5, "left");
    g.fillStyle = "#f6ebd8"; g.font = "600 48px " + PASS_SERIF; g.fillText(name, 146, 1152);
    g.fillStyle = "rgba(218,204,177,.5)"; g.font = "400 21px " + PASS_SANS; g.fillText("第一夜 · 序章", 148, 1186);
    g.textAlign = "right";
    g.fillStyle = "rgba(224,190,132,.72)"; g.font = "500 19px " + PASS_SANS; passSpaced(g, "MEMORY FRAGMENT 01", 932, 1068, 3.5, "right");
    g.fillStyle = "#ecdfc7"; g.font = "500 27px " + PASS_SERIF; g.fillText(shardLine, 932, 1132);
    g.fillStyle = "rgba(218,204,177,.55)"; g.font = "400 23px " + PASS_SANS; g.fillText(issue, 932, 1172);
    g.restore();

    /* 馆名与暗纹 */
    g.textAlign = "center"; g.fillStyle = "rgba(218,204,177,.5)"; g.font = "400 21px " + PASS_SANS; g.fillText(museum, 540, 1248);
    g.save();
    g.textAlign = "center"; g.fillStyle = "rgba(217,182,120,.07)"; g.font = "700 196px " + PASS_SERIF_DISPLAY;
    passSpaced(g, C.exhibit.shardMark || "1218", 540, 1372, 12, "center");
    g.restore();
    /* 底部编号 */
    g.strokeStyle = "rgba(217,182,120,.24)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(118, 1394); g.lineTo(962, 1394); g.stroke();
    g.textAlign = "left"; g.fillStyle = "rgba(231,206,162,.84)"; g.font = "500 22px " + PASS_SANS; g.fillText(serialPrefix + " · " + issue, 118, 1430);
    g.textAlign = "right"; g.fillStyle = "rgba(218,204,177,.6)"; g.font = "400 22px " + PASS_SANS; g.fillText("第一夜 · 序章", 962, 1430);
    g.restore();
  }

  function openPassModal(source) {
    if (!state.shard) { toast("先靠近展品，收下一枚记忆碎片。"); return; }
    ensureAudio();
    passName.value = state.name || "";
    drawPass();
    const already = modalStack.includes("passModal");
    if (!already) { pushModal("passModal"); sfx("pass"); }
    passModal.scrollTop = 0;
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(() => { if (!passModal.hidden) drawPass(); }).catch(() => {}); }
    window.setTimeout(() => { if (modalStack[modalStack.length - 1] === "passModal") { const f = passModal.querySelector(".modal__x") || savePass; safeFocus(f); } }, 40);
  }
  function savePassImage() {
    drawPass();
    const failMsg = "导出失败了，可以长按或截图保存夜游证。";
    try {
      if (passCanvas.toBlob) {
        passCanvas.toBlob((blob) => {
          if (!blob) { toast(failMsg, 3200); return; }
          try {
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a"); a.href = url; a.download = "闭馆之后-夜游证.png"; a.rel = "noopener";
            document.body.appendChild(a); a.click(); a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 5000);
            sfx("pass"); toast("夜游证已保存为图片"); announce("夜游证图片已开始下载。");
          } catch (e) { toast(failMsg, 3200); }
        }, "image/png");
      } else {
        const a = document.createElement("a"); a.href = passCanvas.toDataURL("image/png"); a.download = "闭馆之后-夜游证.png";
        document.body.appendChild(a); a.click(); a.remove(); sfx("pass"); toast("夜游证已保存为图片"); announce("夜游证图片已开始下载。");
      }
    } catch (e) { toast(failMsg, 3200); }
  }
  function buildPassText() {
    const P = C.pass || {};
    const issue = state.issueDate || todayStamp();
    const quote = P.quote || "一件衣服，记住了一个日子。";
    return [
      "【闭馆之后｜夜游证】",
      "守夜人：" + passKeeperName(),
      P.museum || C.meta.school,
      "已点亮：" + (P.exhibitLine || "01 · 值守员作训服"),
      P.shardLine || "记忆碎片 01 ·「1218」",
      "「" + quote + "」",
      (P.serialPrefix || "NO. 1218") + " · " + issue
    ].join("\n");
  }
  async function copyPassText() {
    const text = buildPassText(); let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
        ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.left = "0"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand("copy"); ta.remove();
      } catch (e) { ok = false; }
    }
    if (ok) { toast("夜游话已复制，去分享今晚吧。"); announce("夜游话已复制。"); }
    else { toast("复制失败了，可以长按或截图分享夜游证。", 3200); }
  }

  /* ------------------------- 记忆碎片仪式 ------------------------- */
  function fillCeremonyStars() {
    ceremonyStars.innerHTML = "";
    let seed = 9182;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 64; i++) {
      const el = document.createElement("i");
      el.style.left = (rnd() * 100).toFixed(2) + "%"; el.style.top = (rnd() * 100).toFixed(2) + "%";
      const size = (0.7 + rnd() * 2.2).toFixed(2); el.style.width = size + "px"; el.style.height = size + "px";
      el.style.opacity = (0.22 + rnd() * 0.68).toFixed(2);
      el.style.animationDuration = (2.4 + rnd() * 3.2).toFixed(2) + "s"; el.style.animationDelay = "-" + (rnd() * 5).toFixed(2) + "s";
      ceremonyStars.appendChild(el);
    }
  }
  function playCeremony() {
    return new Promise((resolve) => {
      if (state.inCeremony) { resolve(false); return; }
      state.inCeremony = true; ensureAudio();
      ceremonyQuote.textContent = C.exhibit.ceremonyQuote || ("「" + (C.pass && C.pass.quote ? C.pass.quote : C.exhibit.shardTitle) + "」");
      const mark = $("#ceremony .ceremony__mark"); if (mark) mark.textContent = C.exhibit.shardMark || "1218";
      fillCeremonyStars();
      ceremony.hidden = false;
      window.setTimeout(() => { if (state.inCeremony) safeFocus(ceremonySkip); }, 40);
      let done = false, timer = 0;
      const finish = () => {
        if (done) return; done = true; window.clearTimeout(timer); ceremonyFinish = null; state.inCeremony = false;
        ceremony.hidden = true; ceremonyStars.innerHTML = "";
        if (state.panelOpen) { if (!safeFocus(askInput)) safeFocus(panelClose); }
        else if (state.phase === "idle") { safeFocus(hotspot); }
        announce("第一颗星亮了。记忆碎片 01 已收进星图。");
        resolve(true);
      };
      ceremonyFinish = finish;
      timer = window.setTimeout(finish, REDUCED ? 900 : 3400);
    });
  }

  /* ------------------------- 封面 · 片头 · 入场 ------------------------- */
  let introFinish = null;
  function playIntro() {
    return new Promise((resolve) => {
      ++introRun; introSkipped = false;
      const introCfg = C.intro || {};
      const lines = Array.isArray(introCfg.lines) ? introCfg.lines : [];
      const durations = lines.map((ln, i) => Math.max(600, Number((introCfg.lineDurations || [])[i]) || 1600));
      intertitleLines.innerHTML = "";
      lines.forEach((ln) => {
        const d = document.createElement("div"); d.className = "interline" + (ln.wide ? " interline--wide" : "");
        if (ln.kicker) { const k = document.createElement("p"); k.className = "interline__kicker"; k.textContent = ln.kicker; d.appendChild(k); }
        const p = document.createElement("p"); p.className = "interline__text"; p.textContent = ln.text || ""; d.appendChild(p);
        intertitleLines.appendChild(d);
      });
      intertitles.hidden = false; intertitles.classList.remove("is-leaving");
      setPhase("intro"); if (stage) { stage.setMode("intro"); stage.setWake(0); stage.setLight(0.22); }
      if (C.media && C.media.introVideo) {
        try { introVideo.src = C.media.introVideo; introVideo.muted = true; introVideo.loop = true; introVideo.playsInline = true; const p = introVideo.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 忽略视频错误 */ }
      }
      introBar.style.transition = "none"; introBar.style.width = "0%";
      void introBar.offsetWidth;
      const els = Array.from(intertitleLines.children); const n = els.length;
      const timers = []; let done = false;
      const finish = (skipped) => {
        if (done) return; done = true; timers.forEach((t) => window.clearTimeout(t)); introFinish = null; introSkipped = !!skipped;
        if (skipped) { introBar.style.transition = "none"; introBar.style.width = "100%"; }
        resolve(true);
      };
      introFinish = finish;
      window.setTimeout(() => { if (!done && state.phase === "intro") safeFocus(introSkip); }, 40);
      if (!n) { timers.push(window.setTimeout(() => finish(false), 700)); return; }
      let cursor = 0;
      lines.forEach((ln, i) => {
        timers.push(window.setTimeout(() => { if (done) return; els.forEach((el, k) => { el.classList.toggle("is-on", k === i); el.classList.toggle("is-past", k < i); }); }, cursor));
        cursor += durations[i];
      });
      const total = cursor;
      window.requestAnimationFrame(() => { if (done) return; introBar.style.transition = "width " + total + "ms linear"; introBar.style.width = "100%"; });
      timers.push(window.setTimeout(() => finish(false), total));
    });
  }
  async function hideIntroOverlay() {
    intertitles.classList.add("is-leaving");
    const wait = REDUCED ? 60 : (introSkipped ? 280 : ((C.intro && C.intro.fadeOut) || 620));
    await sleep(wait);
    try { introVideo.pause(); } catch (e) { /* 忽略 */ }
    intertitles.hidden = true; intertitles.classList.remove("is-leaving"); intertitleLines.innerHTML = "";
    introBar.style.transition = "none"; introBar.style.width = "0%"; introFinish = null;
  }
  function enterIdle() {
    state.enteredOnce = true;
    if (stage) { stage.setMode("idle"); stage.setWake(0); stage.setLight(1); }
    setPhase("idle"); updateAppHeight();
    window.setTimeout(() => { if (state.phase === "idle" && !state.panelOpen && modalStack.length === 0) safeFocus(hotspot); }, 80);
    announce("你走进了闭馆后的记忆展厅。有一件展品还醒着。");
    toast("靠近那一点微光，听它开口。", 3600);
  }
  async function enterFromCover() {
    if (state.transitioning || state.phase !== "cover") return;
    state.transitioning = true; ensureAudio(); sfx("door"); announce("门开了。");
    cover.classList.add("is-leaving");
    try {
      await sleep(REDUCED ? 200 : 760);
      cover.hidden = true; cover.classList.remove("is-leaving");
      if (!state.enteredOnce && !state.shard) {
        await playIntro();
        if (state.phase !== "intro") return;
        await hideIntroOverlay();
      }
      if (state.phase === "cover" || state.phase === "intro") enterIdle();
    } finally { state.transitioning = false; }
  }
  function goCover() {
    if (state.phase === "cover" || state.inCeremony) return;
    while (modalStack.length) popModal(modalStack[modalStack.length - 1]);
    if (state.panelOpen) closePanel({ toCover: true, noSound: true });
    if (!intertitles.hidden) {
      if (typeof introFinish === "function") introFinish(true); introFinish = null;
      intertitleLines.innerHTML = ""; intertitles.classList.remove("is-leaving"); intertitles.hidden = true;
      try { introVideo.pause(); } catch (e) { /* 忽略 */ }
    }
    if (stage) { stage.setMode("cover"); stage.setWake(0); stage.setLight(0.14); }
    cover.hidden = false; cover.classList.remove("is-leaving");
    setPhase("cover"); refreshStarViews(); resetResetButton();
    window.setTimeout(() => { if (state.phase === "cover") safeFocus(enterBtn); }, 80);
  }

  /* ------------------------- 全局事件 ------------------------- */
  function onGlobalKeydown(e) {
    const key = e.key;
    if (state.inCeremony) {
      if (key === "Escape") { e.preventDefault(); if (typeof ceremonyFinish === "function") ceremonyFinish(); return; }
      if (key === "Tab") { e.preventDefault(); safeFocus(ceremonySkip); }
      return;
    }
    if (key === "Escape") {
      if (modalStack.length) { e.preventDefault(); const id = modalStack[modalStack.length - 1]; popModal(id); if (id === "starModal") resetResetButton(); return; }
      if (state.panelOpen) { e.preventDefault(); closePanel(); return; }
    }
    if (key === "Tab") {
      if (modalStack.length) { trapFocus(e, modalEl(modalStack[modalStack.length - 1])); return; }
      if (state.phase === "intro") { e.preventDefault(); safeFocus(introSkip); return; }
      if (state.panelOpen) { trapFocus(e, panel); return; }
    }
  }
  function bindEvents() {
    enterBtn.addEventListener("click", () => { if (state.phase !== "cover" || state.transitioning) return; enterFromCover(); });
    coverMapBtn.addEventListener("click", () => { if (state.phase !== "cover" || state.transitioning) return; ensureAudio(); sfx("ui"); openStarModal("cover"); });
    mapBtn.addEventListener("click", () => {
      if (state.transitioning || state.phase === "cover" || state.phase === "intro") return;
      ensureAudio();
      const top = modalStack[modalStack.length - 1];
      if (top === "starModal") { sfx("close"); popModal("starModal"); resetResetButton(); return; }
      if (modalStack.length === 0) { sfx("ui"); openStarModal("topbar"); }
    });
    soundBtn.addEventListener("click", () => {
      ensureAudio();
      const next = !(window.NightSound && window.NightSound.isEnabled());
      if (window.NightSound) window.NightSound.setEnabled(next);
      syncSoundButton(); if (next) { sfx("ui"); toast("环境音已开启"); } else { toast("环境音已关闭"); }
    });
    hotspot.addEventListener("click", openPanel);
    panelClose.addEventListener("click", () => { sfx("close"); closePanel(); });
    factBtn.addEventListener("click", () => { ensureAudio(); sfx("ui"); openFactModal("panel"); });
    askForm.addEventListener("submit", (e) => { e.preventDefault(); if (state.typing || state.opening) return; handleAsk(askInput.value); });
    askInput.addEventListener("input", syncAskState);
    factClose.addEventListener("click", () => { sfx("close"); popModal("factModal"); });
    factToPass.addEventListener("click", () => { if (!state.shard) return; ensureAudio(); sfx("ui"); popModal("factModal"); openPassModal("fact"); });
    mapPrimary.addEventListener("click", () => { ensureAudio(); sfx("ui"); handleMapPrimary(); });
    mapFactBtn.addEventListener("click", () => { ensureAudio(); sfx("ui"); openFactModal("star"); });
    resetBtn.addEventListener("click", handleResetClick);
    passBack.addEventListener("click", () => { sfx("close"); popModal("passModal"); if (!modalStack.includes("starModal")) openStarModal("passBack"); else focusTopModal(); });
    savePass.addEventListener("click", savePassImage);
    copyPass.addEventListener("click", () => { ensureAudio(); sfx("ui"); copyPassText(); });
    passName.addEventListener("input", () => { state.name = clampText(passName.value.trim(), 10); persistState(); drawPass(); });
    passName.addEventListener("blur", () => { passName.value = state.name || ""; });
    ceremonySkip.addEventListener("click", () => { sfx("ui"); if (typeof ceremonyFinish === "function") ceremonyFinish(); });
    introSkip.addEventListener("click", () => { sfx("ui"); if (typeof introFinish === "function") introFinish(true); });
    brandHome.addEventListener("click", () => { if (state.phase === "idle" || state.phase === "awake") { ensureAudio(); sfx("ui"); goCover(); } });
    $$("[data-close]").forEach((btn) => { btn.addEventListener("click", () => { const id = btn.getAttribute("data-close"); sfx("close"); popModal(id); if (id === "starModal") resetResetButton(); }); });
    document.addEventListener("keydown", onGlobalKeydown);
    window.addEventListener("resize", updateAppHeight);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", updateAppHeight);
    window.addEventListener("orientationchange", () => window.setTimeout(updateAppHeight, 150));
    window.addEventListener("pointermove", (e) => { if (stage && (state.phase === "idle" || state.phase === "awake") && modalStack.length === 0 && !state.inCeremony) stage.onPointer(e.clientX, e.clientY); });
    window.addEventListener("blur", () => { if (stage) stage.resetPointer(); });
  }

  /* ------------------------- 启动 ------------------------- */
  function init() {
    loadSaved();
    if (C.exhibit) {
      if (C.exhibit.eyebrow) panelEyebrow.textContent = C.exhibit.eyebrow;
      panelTitle.textContent = C.exhibit.name || "值守员作训服";
    }
    if (C.pass) passTitle.textContent = "你的" + (C.pass.label || "夜游证");
    if (C.media && C.media.introVideo) { introVideo.src = C.media.introVideo; introVideo.muted = true; introVideo.loop = true; introVideo.setAttribute("playsinline", ""); }
    if (window.NightStage) {
      stage = new window.NightStage(canvas, app, { onFrame: positionHotspot });
      stage.setMode("cover"); stage.setWake(0); stage.setLight(0.14); stage.start();
      if (C.media && C.media.exhibitImage) stage.loadExhibitImage(C.media.exhibitImage);
    }
    refreshStarViews();
    setPhase("cover");
    syncSoundButton();
    bindEvents();
    updateAppHeight();
  }

  window.__nightDebug = {
    state: function () {
      const r = hotspot.getBoundingClientRect();
      return { phase: state.phase, shard: state.shard, panelOpen: state.panelOpen, typing: state.typing, opening: state.opening, turns: state.turns, asked: Array.from(state.asked), modalStack: modalStack.slice(), name: state.name, issueDate: state.issueDate, inCeremony: state.inCeremony, transitioning: state.transitioning, introHidden: intertitles.hidden, coverHidden: cover.hidden, hotspotHidden: hotspot.hidden, hotspotRect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, logCount: log.children.length, suggestions: $$(".chip", suggest).map((c) => c.dataset.id) };
    },
    openPanel: openPanel, closePanel: closePanel, openStarModal: openStarModal, openPassModal: openPassModal, openFactModal: openFactModal, drawPass: drawPass, goCover: goCover,
    skipIntro: function () { if (typeof introFinish === "function") introFinish(true); },
    skipCeremony: function () { if (typeof ceremonyFinish === "function") ceremonyFinish(); },
    snapshotPass: function () { try { return passCanvas.toDataURL("image/png"); } catch (e) { return ""; } }
  };
  init();
})();