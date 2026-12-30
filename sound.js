/*
 * 《闭馆之后》· 环境声（Web Audio 程序化合成，无外部音频文件）
 * 用法：NightSound.init() 必须在用户首次点击/触摸后调用；NightSound.sfx("door")；NightSound.setEnabled(false)。
 * 静音偏好保存在 localStorage("closing-time-sound-v1")；声音全部由振荡器与滤波噪声实时合成。
 */
(function () {
  "use strict";
  const STORAGE_KEY = "closing-time-sound-v1";
  let ctx = null, master = null, ambientBus = null, sfxBus = null, started = false;
  let enabled = true;
  try { if (window.localStorage.getItem(STORAGE_KEY) === "off") enabled = false; } catch (e) { /* 忽略隐私模式限制 */ }

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      ambientBus = ctx.createGain(); ambientBus.gain.value = 1; ambientBus.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
      buildAmbience();
      return true;
    } catch (e) { ctx = null; master = null; ambientBus = null; sfxBus = null; return false; }
  }

  function buildAmbience() {
    const now = ctx.currentTime;
    // 1) 低音厅堂底噪：A1 + 五度泛音，经低通柔化
    const droneGain = ctx.createGain(); droneGain.gain.value = 0.05;
    const lowpass = ctx.createBiquadFilter(); lowpass.type = "lowpass"; lowpass.frequency.value = 220; lowpass.Q.value = 0.4;
    lowpass.connect(droneGain); droneGain.connect(ambientBus);
    const oscDefs = [ [55, "sine", 0.62, 0], [82.41, "sine", 0.32, 0.13], [110.2, "triangle", 0.15, -0.2], [164.8, "sine", 0.06, 0.31] ];
    for (const [freq, type, gain, detune] of oscDefs) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune * 14;
      const g = ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(lowpass); o.start(now);
      // 极慢的音量呼吸（每分音独立相位）
      const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 0.055 + Math.abs(detune) * 0.09;
      const lfoGain = ctx.createGain(); lfoGain.gain.value = gain * 0.22; lfo.connect(lfoGain); lfoGain.connect(g.gain); lfo.start(now);
    }
    // 2) 厅内空气：2 秒粉噪循环，低通后很轻的一层
    const len = Math.floor(ctx.sampleRate * 2.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate); const data = buf.getChannelData(0); let last = 0; let seed = 20261218;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0; const white = (seed / 4294967296) * 2 - 1;
      last = (last + 0.018 * white) / 1.018; data[i] = last * 3.2;
    }
    const air = ctx.createBufferSource(); air.buffer = buf; air.loop = true;
    const airLp = ctx.createBiquadFilter(); airLp.type = "lowpass"; airLp.frequency.value = 420; airLp.Q.value = 0.5;
    const airGain = ctx.createGain(); airGain.gain.value = 0.17;
    air.connect(airLp); airLp.connect(airGain); airGain.connect(ambientBus); air.start(now);
    // 空气层的缓慢起伏
    const swell = ctx.createOscillator(); swell.frequency.value = 0.045; const swellGain = ctx.createGain(); swellGain.gain.value = 0.055;
    swell.connect(swellGain); swellGain.connect(airGain.gain); swell.start(now);
    // 3) 若有若无的高频“窗缝风”
    const wind = ctx.createBufferSource(); wind.buffer = buf; wind.loop = true; wind.playbackRate.value = 1.7;
    const windBp = ctx.createBiquadFilter(); windBp.type = "bandpass"; windBp.frequency.value = 1350; windBp.Q.value = 1.1;
    const windGain = ctx.createGain(); windGain.gain.value = 0.018;
    wind.connect(windBp); windBp.connect(windGain); windGain.connect(ambientBus); wind.start(now);
  }

  function setMaster(value, seconds) {
    if (!ctx || !master) return;
    const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(value, t + (seconds == null ? 0.5 : seconds));
  }

  function init() {
    if (!ensure()) return;
    try { if (ctx.state === "suspended") { const p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } } catch (e) { /* 忽略 */ }
    if (!started) { started = true; }
    setMaster(enabled ? 0.92 : 0, 1.4);
  }

  function setEnabled(value) {
    enabled = !!value;
    try { window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch (e) { /* 忽略 */ }
    if (enabled) init(); else setMaster(0, 0.25);
    return enabled;
  }

  function tone(freq, when, dur, gain, type, slideTo, bus) {
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.035, dur * 0.12)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }

  function breath(when, dur, gain, f0, f1, q, bus) {
    if (!ctx) return;
    const t = ctx.currentTime + when; const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const b = ctx.createBuffer(1, len, ctx.sampleRate); const d = b.getChannelData(0); let seed = Math.floor(t * 977) + 31;
    for (let i = 0; i < len; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = (seed / 0x3fffffff) - 1; const k = i / len; d[i] *= Math.sin(Math.PI * k) * (0.35 + 0.65 * (1 - k)); }
    const src = ctx.createBufferSource(); src.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = q || 0.8; f.frequency.setValueAtTime(f0 || 500, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1 || 160), t + dur);
    const g = ctx.createGain(); g.gain.value = gain || 0.03;
    src.connect(f); f.connect(g); g.connect(bus || sfxBus); src.start(t);
  }

  function bell(freq, when, dur, gain, bus) { tone(freq, when, dur, gain, "sine", null, bus); tone(freq * 2, when, dur * 0.55, gain * 0.24, "sine", null, bus); }

  // SFX 全部为合成音，命名对应夜游中的关键动作。
  function sfx(name) {
    if (!enabled || !ctx || !sfxBus) return;
    try {
      if (ctx.state === "suspended") ctx.resume();
      switch (name) {
        case "ui": tone(760, 0, 0.06, 0.018, "sine", 620); break;
        case "tick": tone(1180, 0, 0.035, 0.012, "triangle"); break;
        case "open": tone(392, 0, 0.22, 0.018, "sine", 440); tone(587.33, 0.06, 0.34, 0.015, "sine"); break;
        case "close": tone(329.63, 0, 0.28, 0.02, "sine", 261.63); break;
        case "door":
          tone(72, 0, 0.9, 0.12, "sine", 38); breath(0, 1.1, 0.075, 420, 130, 0.7);
          bell(261.63, 0.2, 2.2, 0.018); bell(392, 0.42, 2.6, 0.013); break;
        case "wake":
          breath(0, 0.9, 0.02, 900, 400, 1.0);
          bell(523.25, 0.04, 2.4, 0.022); bell(659.25, 0.2, 2.8, 0.018); bell(783.99, 0.38, 3.2, 0.016); break;
        case "serve": bell(440, 0, 1.6, 0.016); bell(659.25, 0.12, 1.9, 0.012); break;
        case "shard":
          breath(0, 1.4, 0.022, 2400, 5200, 0.9);
          [587.33, 739.99, 880, 1174.66].forEach(function (f, i) { bell(f, 0.06 + i * 0.12, 3.2 - i * 0.3, 0.027); });
          tone(146.83, 0.05, 2.8, 0.035, "sine"); break;
        case "pass": bell(523.25, 0, 2.0, 0.02); bell(783.99, 0.1, 2.4, 0.018); bell(1046.5, 0.22, 2.8, 0.012); break;
        default: tone(600, 0, 0.05, 0.014, "sine");
      }
    } catch (e) { /* 音频不可用不应影响剧情 */ }
  }

  function setScene(scene) {
    if (!ctx || !ambientBus) return;
    // 不同阶段的底噪层次：封面/片头最轻，进馆与唤醒时稍厚。
    const target = scene === "awake" ? 1.0 : scene === "idle" ? 0.85 : scene === "intro" ? 0.62 : 0.42;
    const t = ctx.currentTime; ambientBus.gain.cancelScheduledValues(t); ambientBus.gain.setValueAtTime(ambientBus.gain.value, t); ambientBus.gain.linearRampToValueAtTime(target, t + 1.4);
  }

  document.addEventListener("visibilitychange", function () {
    if (!ctx) return;
    try { if (document.hidden) ctx.suspend(); else if (enabled) ctx.resume(); } catch (e) { /* 忽略 */ }
  });

  window.NightSound = {
    init: init,
    sfx: sfx,
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    setScene: setScene,
    _debugState: function () { return { hasContext: !!ctx, state: ctx ? ctx.state : "none", started: started, enabled: enabled }; }
  };
})();