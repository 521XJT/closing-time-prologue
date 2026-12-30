/*
 * 《闭馆之后》· NightStage —— 纯 Canvas 2D 的程序化夜馆（无外部依赖）
 * 固定世界画布 1600 x 1000，按屏幕比例裁切；所有光效/尘埃/镜头运动实时绘制。
 */
(function () {
  "use strict";
  const W = 1600, H = 1000, CX = 800, CY = 500;
  const CASE = { x: 596, y: 282, w: 408, h: 460 };

  function rgbOf(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(hex, a) { const c = rgbOf(hex); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function lin(g, x0, y0, x1, y1, list) { const gr = g.createLinearGradient(x0, y0, x1, y1); for (let i = 0; i < list.length; i++) gr.addColorStop(list[i][0], list[i][1]); return gr; }
  function rad(g, x0, y0, r0, x1, y1, r1, list) { const gr = g.createRadialGradient(x0, y0, r0, x1, y1, r1); for (let i = 0; i < list.length; i++) gr.addColorStop(list[i][0], list[i][1]); return gr; }
  function rr(g, x, y, w, h, r) { const q = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q); g.closePath(); }
  function line(g, x1, y1, x2, y2, style, width) { g.save(); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = style; g.lineWidth = width || 1; g.stroke(); g.restore(); }
  function poly(g, pts) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); }

  class NightStage {
    constructor(canvas, app, options) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.app = app || null;
      this.options = options || {};
      this.reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      this.base = document.createElement("canvas"); this.base.width = W; this.base.height = H;
      this.bg = this.base.getContext("2d");
      this.cw = 1; this.ch = 1; this.dpr = 1; this.baseScale = 1;
      this.cam = { x: 0, y: 0, zoom: 1.015 };
      this.camT = { x: 0, y: 0, zoom: 1.015 };
      this.par = { x: 0, y: 0 }; this.parT = { x: 0, y: 0 };
      this.pointerOK = false;
      this.mode = "cover";
      this.light = 0.14; this.lightT = 0.14;
      this.wake = 0; this.wakeT = 0;
      this.time = 0; this.last = 0; this.frameCount = 0;
      this.running = false; this.started = false; this.raf = 0;
      this.exhibitImage = null; this.exhibitImageReady = false;
      this.particles = this.makeParticles();
      this.noiseTile = this.makeNoiseTile();
      this.frameBound = this.frame.bind(this);
      this.drawBase();
      this.resize();
      document.addEventListener("visibilitychange", () => { if (document.hidden) this.stop(); else if (this.started) this.start(); });
    }

    makeParticles() {
      const out = []; let seed = 1218;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < 78; i++) out.push({ zone: "case", x: 606 + rnd() * 410, y: 140 + rnd() * 630, vx: (rnd() - .5) * 7, vy: -1.5 - rnd() * 5, r: .55 + rnd() * 1.5, a: .22 + rnd() * .55, ph: rnd() * 6.28, f: .35 + rnd() * .95 });
      for (let i = 0; i < 22; i++) out.push({ zone: "hall", x: rnd() * W, y: 110 + rnd() * 760, vx: (rnd() - .5) * 4, vy: -0.6 - rnd() * 1.8, r: .5 + rnd() * 1.1, a: .10 + rnd() * .22, ph: rnd() * 6.28, f: .25 + rnd() * .7 });
      return out;
    }

    makeNoiseTile() {
      const c = document.createElement("canvas"); c.width = 128; c.height = 128;
      const g = c.getContext("2d"); const id = g.createImageData(128, 128); let seed = 77;
      for (let i = 0; i < id.data.length; i += 4) { seed = (seed * 1664525 + 1013904223) >>> 0; const v = seed >>> 24; id.data[i] = v; id.data[i + 1] = v; id.data[i + 2] = v; id.data[i + 3] = 255; }
      g.putImageData(id, 0, 0); return c;
    }

    /* ------------------------- 舞台初始化 ------------------------- */
    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const cw = Math.max(1, Math.round(rect.width)), ch = Math.max(1, Math.round(rect.height));
      this.cw = cw; this.ch = ch;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(cw * this.dpr); this.canvas.height = Math.round(ch * this.dpr);
      this.baseScale = Math.max(cw / W, ch / H) * 1.015;
      this.pointerOK = cw >= 900;
      if (!this.pointerOK) { this.parT.x = 0; this.parT.y = 0; }
      this.updateTargets();
      if (!this.running) this.render();
    }

    updateTargets() {
      let t = { x: 0, y: 0, zoom: 1.015 };
      if (this.mode === "awake") {
        if (this.cw >= 900) { t.zoom = 1.15; t.x = -Math.min(172, this.cw * 0.105); t.y = 0; }
        else if (this.cw > this.ch) { t.zoom = 1.05; t.x = -this.cw * 0.12; t.y = 0; }
        else { t.zoom = 1.035; t.y = -Math.min(this.ch * 0.235, 205); t.x = 0; }
      } else if (this.mode === "cover") { t.zoom = 1.025; t.y = 0; }
      this.camT = t;
    }

    setMode(mode) { this.mode = mode; this.updateTargets(); }
    setLight(v) { this.lightT = v; }
    setWake(v) { this.wakeT = v; }
    snapCamera() { this.cam.x = this.camT.x; this.cam.y = this.camT.y; this.cam.zoom = this.camT.zoom; }
    onPointer(clientX, clientY) {
      if (!this.pointerOK) return;
      this.parT.x = ((clientX / this.cw) - .5) * -16;
      this.parT.y = ((clientY / this.ch) - .5) * -9;
    }
    resetPointer() { this.parT.x = 0; this.parT.y = 0; }

    loadExhibitImage(url) {
      if (!url) return;
      const img = new Image(); img.onload = () => { this.exhibitImage = img; this.exhibitImageReady = true; this.drawBase(); if (!this.running) this.render(); };
      img.onerror = () => { this.exhibitImageReady = false; }; img.src = url;
    }

    start() {
      this.started = true; if (this.running) return; this.running = true; this.last = 0;
      this.raf = requestAnimationFrame(this.frameBound);
    }
    stop() { this.running = false; if (this.raf) cancelAnimationFrame(this.raf); }

    project(wx, wy) {
      const k = this.baseScale * this.cam.zoom;
      return { x: this.cw / 2 + this.cam.x + this.par.x + (wx - CX) * k, y: this.ch / 2 + this.cam.y + this.par.y + (wy - CY) * k };
    }

    /* ------------------------- 建筑背景 ------------------------- */
    drawArchitecture(g) {
      g.fillStyle = "#030706"; g.fillRect(0, 0, W, H);
      // 天花板与暗角
      g.fillStyle = lin(g, 0, 0, 0, 102, [[0, "#050b09"], [.55, "#0b1512"], [1, "#07100d"]]); g.fillRect(0, 0, W, 102);
      g.fillStyle = "rgba(0,0,0,.32)"; g.fillRect(0, 0, 460, 102); g.fillRect(1140, 0, 460, 102);
      // 后墙
      g.fillStyle = lin(g, 0, 98, 0, 606, [[0, "#091512"], [.42, "#11231e"], [1, "#0a1613"]]); g.fillRect(300, 98, 1000, 508);
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "rgba(255,255,255,.012)" : "rgba(0,0,0,.025)"; g.fillRect(300 + i * 125, 100, 125, 506);
        line(g, 300 + i * 125, 104, 300 + i * 125, 604, "rgba(0,0,0,.22)", 1.5);
        line(g, 302 + i * 125, 104, 302 + i * 125, 604, "rgba(190,220,200,.025)", 1);
      }
      // 墙裙与踢脚
      g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(318, 516, 964, 90);
      line(g, 318, 516, 1282, 516, "rgba(224,205,165,.11)", 1.5);
      line(g, 318, 523, 1282, 523, "rgba(0,0,0,.22)", 2);
      g.fillStyle = lin(g, 0, 600, 0, 610, [[0, "#1a2822"], [1, "#060c0a"]]); g.fillRect(300, 600, 1000, 8);
      // 顶部饰线与灯轨
      g.fillStyle = lin(g, 0, 94, 0, 108, [[0, "#1a2b24"], [.5, "#0d1915"], [1, "#050c09"]]); g.fillRect(296, 94, 1008, 12);
      line(g, 300, 104, 1300, 104, "rgba(225,207,165,.10)", 1.2);
      g.fillStyle = "rgba(215,201,170,.17)"; g.fillRect(336, 108, 928, 4);
      for (const fx of [468, 1140]) {
        g.fillStyle = "#0b1613"; g.fillRect(fx - 12, 112, 24, 12); line(g, fx - 10, 123, fx - 3, 154, "rgba(200,190,165,.10)", 2); line(g, fx + 10, 123, fx + 3, 154, "rgba(200,190,165,.10)", 2);
      }
      // 两侧斜墙
      g.fillStyle = lin(g, 0, 0, 300, 0, [[0, "#020605"], [.7, "#07110e"], [1, "#0d1b17"]]); poly(g, [[0, 0], [300, 100], [300, 606], [0, 860]]); g.fill();
      g.fillStyle = lin(g, W, 0, 1300, 0, [[0, "#020605"], [.7, "#07110e"], [1, "#0d1b17"]]); poly(g, [[1600, 0], [1300, 100], [1300, 606], [1600, 860]]); g.fill();
      // 壁柱
      for (const px of [288, 1274]) {
        g.fillStyle = lin(g, px, 0, px + 38, 0, [[0, "#050d0b"], [.35, "#172a23"], [.62, "#0e1c18"], [1, "#040a08"]]); g.fillRect(px, 100, 38, 508);
        line(g, px + 11, 102, px + 11, 606, "rgba(224,205,165,.12)", 1.2);
        g.fillStyle = "#0f1c18"; g.fillRect(px - 4, 100, 46, 9); g.fillRect(px - 3, 590, 44, 18); line(g, px - 3, 590, px + 41, 590, "rgba(224,205,165,.12)", 1);
      }
      // 中央展龛
      g.fillStyle = lin(g, 0, 136, 0, 606, [[0, "rgba(2,8,7,.42)"], [.5, "rgba(3,10,8,.15)"], [1, "rgba(2,7,6,.36)"]]); g.fillRect(540, 136, 520, 470);
      g.strokeStyle = "rgba(224,196,145,.13)"; g.lineWidth = 2; g.strokeRect(540, 136, 520, 470);
      g.strokeStyle = "rgba(224,196,145,.055)"; g.lineWidth = 1.2; g.strokeRect(551, 147, 498, 448);
      g.fillStyle = "rgba(224,196,145,.10)"; g.fillRect(540, 136, 520, 2);
      // 墙面题字
      g.save(); g.textAlign = "center"; g.fillStyle = "rgba(226,207,166,.30)"; g.font = "600 27px \"Songti SC\", \"SimSun\", serif";
      const t = "记忆展厅"; for (let i = 0; i < t.length; i++) g.fillText(t[i], 800 + (i - 1) * 46, 180);
      g.font = "10px Georgia, serif"; g.fillStyle = "rgba(216,200,161,.20)"; g.fillText("M E M O R Y   H A L L", 800, 202); g.restore();
      // 左右墙面展板
      for (const bx of [356, 1092]) {
        g.save(); g.fillStyle = "rgba(4,12,10,.3)"; rr(g, bx, 312, 152, 174, 3); g.fill(); g.strokeStyle = "rgba(180,200,175,.10)"; g.lineWidth = 1.5; g.stroke();
        g.strokeStyle = "rgba(180,200,175,.055)"; rr(g, bx + 9, 321, 134, 156, 2); g.stroke();
        g.fillStyle = "rgba(220,200,160,.11)"; g.fillRect(bx + 22, 343, 62, 6);
        for (let i = 0; i < 5; i++) { g.fillStyle = "rgba(196,196,178,.055)"; g.fillRect(bx + 22, 368 + i * 15, 108 - (i % 2) * 26, 2.5); }
        g.fillStyle = "rgba(120,150,135,.07)"; g.fillRect(bx + 22, 448, 34, 12); g.restore();
      }
      // 老钟：21:30
      g.save(); g.translate(1198, 212);
      g.fillStyle = rad(g, 0, 0, 2, 0, 0, 40, [[0, "rgba(8,17,14,.7)"], [1, "rgba(3,8,6,.9)"]]); g.beginPath(); g.arc(0, 0, 31, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(222,195,142,.42)"; g.lineWidth = 2.2; g.beginPath(); g.arc(0, 0, 28, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "rgba(222,195,142,.20)"; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, 23, 0, Math.PI * 2); g.stroke();
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; const r1 = i % 3 === 0 ? 20 : 22.5; g.strokeStyle = "rgba(222,205,165,.4)"; g.lineWidth = i % 3 === 0 ? 1.6 : 1; g.beginPath(); g.moveTo(Math.sin(a) * r1, -Math.cos(a) * r1); g.lineTo(Math.sin(a) * 24.5, -Math.cos(a) * 24.5); g.stroke(); }
      g.strokeStyle = "rgba(236,221,186,.72)"; g.lineWidth = 2.4; g.lineCap = "round"; g.beginPath(); g.moveTo(0, 0); g.lineTo(-12.5, 6.8); g.stroke(); g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(-2, -19); g.stroke();
      g.fillStyle = "rgba(236,221,186,.85)"; g.beginPath(); g.arc(0, 0, 2.4, 0, Math.PI * 2); g.fill();
      g.font = "9px Georgia, serif"; g.fillStyle = "rgba(224,205,165,.38)"; g.textAlign = "center"; g.fillText("21:30", 0, 45); g.restore();
      // 左侧夜窗
      this.drawWindow(g);
      // 右侧荣誉墙的暗框
      g.save(); g.strokeStyle = "rgba(224,201,157,.11)"; g.lineWidth = 2; g.strokeRect(1326, 276, 150, 110); g.strokeStyle = "rgba(224,201,157,.06)"; g.lineWidth = 1; g.strokeRect(1337, 287, 128, 88); g.fillStyle = "rgba(224,196,145,.05)"; g.fillRect(1362, 356, 78, 5); g.fillRect(1374, 366, 54, 2); g.restore();
      // 地板
      g.save(); poly(g, [[300, 606], [1300, 606], [1600, 880], [1600, 1000], [0, 1000], [0, 880]]); g.clip();
      g.fillStyle = lin(g, 0, 606, 0, 1000, [[0, "#0c1814"], [.36, "#08120f"], [1, "#030807"]]); g.fillRect(0, 600, W, 410);
      // 中轴地毯
      g.fillStyle = lin(g, 500, 606, 1120, 1000, [[0, "rgba(13,31,25,.7)"], [1, "rgba(7,16,13,.55)"]]); poly(g, [[690, 606], [910, 606], [1190, 1000], [410, 1000]]); g.fill();
      line(g, 690, 606, 410, 1000, "rgba(224,178,106,.14)", 2); line(g, 910, 606, 1190, 1000, "rgba(224,178,106,.14)", 2);
      line(g, 698, 606, 428, 1000, "rgba(224,178,106,.045)", 1); line(g, 902, 606, 1172, 1000, "rgba(224,178,106,.045)", 1);
      // 透视地砖缝
      for (let xb = -1200; xb <= 2800; xb += 300) { g.strokeStyle = "rgba(178,208,190,.044)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(800, 500); g.lineTo(xb, 1000); g.stroke(); }
      for (const yy of [632, 670, 722, 790, 878, 986]) { g.strokeStyle = "rgba(178,208,190,.04)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, yy); g.lineTo(W, yy); g.stroke(); }
      // 窗光落在地上的一块冷色
      g.save(); g.globalCompositeOperation = "screen"; g.fillStyle = lin(g, 80, 740, 520, 980, [[0, "rgba(118,183,190,.075)"], [.6, "rgba(92,154,160,.035)"], [1, "rgba(80,140,150,0)"]]); poly(g, [[96, 606], [300, 606], [575, 950], [160, 980]]); g.fill(); g.restore();
      g.restore();
      // 右墙的微光
      g.save(); g.globalCompositeOperation = "screen"; g.fillStyle = rad(g, 1440, 330, 5, 1440, 330, 230, [[0, "rgba(198,164,104,.095)"], [.5, "rgba(190,150,96,.035)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(1240, 80, 400, 560); g.restore();
    }

    drawWindow(g) {
      g.save();
      // 窗框与玻璃
      poly(g, [[52, 148], [280, 176], [280, 502], [52, 548]]); g.fillStyle = "#040c0d"; g.fill(); const glassPath = new Path2D(); glassPath.moveTo(60, 156); glassPath.lineTo(272, 183); glassPath.lineTo(272, 495); glassPath.lineTo(60, 538); glassPath.closePath();
      g.save(); g.clip(glassPath); g.fillStyle = lin(g, 60, 156, 230, 540, [[0, "#1e5262"], [.45, "#0d2933"], [1, "#06141a"]]); g.fillRect(40, 140, 260, 420);
      g.fillStyle = rad(g, 128, 235, 2, 128, 235, 175, [[0, "rgba(177,228,233,.65)"], [.22, "rgba(116,187,199,.30)"], [.55, "rgba(65,132,148,.12)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(40, 140, 260, 420);
      g.fillStyle = "rgba(238,244,225,.82)"; g.beginPath(); g.arc(128, 235, 14, 0, Math.PI * 2); g.fill(); g.fillStyle = "rgba(215,232,222,.35)"; g.beginPath(); g.arc(132, 232, 13, 0, Math.PI * 2); g.fill();
      // 远处树影
      g.fillStyle = "#041214"; g.beginPath(); g.moveTo(52, 485); g.quadraticCurveTo(86, 430, 118, 466); g.quadraticCurveTo(158, 412, 188, 462); g.quadraticCurveTo(230, 430, 290, 476); g.lineTo(290, 560); g.lineTo(52, 560); g.closePath(); g.fill();
      g.fillStyle = "rgba(3,11,13,.75)"; g.beginPath(); g.moveTo(170, 500); g.quadraticCurveTo(195, 455, 221, 472); g.quadraticCurveTo(250, 440, 286, 488); g.lineTo(286, 550); g.lineTo(170, 550); g.closePath(); g.fill();
      // 玻璃反光斜纹
      g.fillStyle = "rgba(192,232,232,.06)"; poly(g, [[64, 430], [136, 160], [168, 164], [92, 468]]); g.fill();
      g.fillStyle = "rgba(192,232,232,.035)"; poly(g, [[134, 470], [200, 178], [220, 180], [154, 483]]); g.fill();
      g.restore();
      // 窗棂
      g.strokeStyle = "#050e0e"; g.lineWidth = 9; g.lineJoin = "round"; poly(g, [[60, 156], [272, 183], [272, 495], [60, 538]]); g.stroke();
      g.strokeStyle = "rgba(162,203,200,.22)"; g.lineWidth = 2; g.beginPath(); g.moveTo(62, 160); g.lineTo(271, 186); g.moveTo(62, 162); g.lineTo(62, 535); g.stroke();
      g.strokeStyle = "#06100f"; g.lineWidth = 8; g.beginPath(); g.moveTo(168, 170); g.lineTo(168, 520); g.stroke(); g.beginPath(); g.moveTo(60, 312); g.lineTo(272, 322); g.stroke();
      g.strokeStyle = "rgba(162,203,200,.18)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(171, 169); g.lineTo(171, 520); g.moveTo(60, 309); g.lineTo(272, 319); g.stroke();
      // 窗台与一侧帘影
      g.fillStyle = "#08120f"; poly(g, [[40, 546], [296, 500], [300, 512], [40, 563]]); g.fill(); line(g, 44, 546, 296, 500, "rgba(218,202,164,.18)", 1.5);
      g.fillStyle = "rgba(2,6,6,.7)"; poly(g, [[22, 142], [74, 150], [58, 262], [72, 400], [54, 552], [22, 580]]); g.fill();
      g.strokeStyle = "rgba(100,135,128,.12)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(48, 160); g.quadraticCurveTo(38, 330, 46, 548); g.stroke();
      g.restore();
    }

    /* ------------------------- 静态底图 ------------------------- */
    drawBase() {
      const g = this.bg;
      g.clearRect(0, 0, W, H);
      this.drawArchitecture(g);
      // 展柜脚下的暖色地面反光
      g.save(); g.translate(800, 862); g.scale(1, .25);
      g.fillStyle = rad(g, 0, 0, 12, 0, 0, 360, [[0, "rgba(248,190,112,.34)"], [.42, "rgba(212,148,80,.11)"], [1, "rgba(0,0,0,0)"]]);
      g.beginPath(); g.arc(0, 0, 360, 0, Math.PI * 2); g.fill(); g.restore();
      this.drawPlinth(g);
      if (this.exhibitImageReady && this.exhibitImage) this.drawPhotoExhibit(g);
      else this.drawProceduralExhibit(g);
      this.drawForegroundRope(g);
    }

    drawPlinth(g) {
      // 台面
      const topGrad = lin(g, 0, 728, 0, 752, [[0, "#26342d"], [.4, "#18231e"], [1, "#0b1411"]]);
      poly(g, [[560, 728], [1040, 728], [1064, 750], [536, 750]]); g.fillStyle = topGrad; g.fill();
      line(g, 560, 728, 1040, 728, "rgba(232,210,168,.22)", 1.5);
      // 底座正面
      g.fillStyle = lin(g, 0, 748, 0, 836, [[0, "#17231e"], [.35, "#0e1915"], [1, "#050b09"]]); g.fillRect(538, 748, 524, 88);
      g.fillStyle = "rgba(232,210,168,.16)"; g.fillRect(538, 748, 524, 2);
      g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(538, 794, 524, 2);
      g.fillStyle = lin(g, 0, 796, 0, 836, [[0, "#0a1511"], [1, "#050b08"]]); g.fillRect(538, 796, 524, 40);
      line(g, 560, 812, 1040, 812, "rgba(185,200,176,.08)", 1);
      line(g, 560, 830, 1040, 830, "rgba(0,0,0,.5)", 2);
      g.fillStyle = lin(g, 0, 826, 0, 850, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,.72)"]]); g.fillRect(500, 826, 600, 24);
      // 展签
      rr(g, 700, 764, 200, 38, 4); g.fillStyle = lin(g, 700, 764, 900, 802, [[0, "#4a3d2b"], [.5, "#2f281d"], [1, "#1c1711"]]); g.fill();
      g.strokeStyle = "rgba(231,201,141,.52)"; g.lineWidth = 1.3; rr(g, 700, 764, 200, 38, 4); g.stroke();
      g.strokeStyle = "rgba(231,201,141,.18)"; g.lineWidth = 1; rr(g, 704, 768, 192, 30, 2); g.stroke();
      g.save(); g.textAlign = "center"; g.fillStyle = "rgba(246,229,192,.9)"; g.font = `600 12px "Songti SC","SimSun",serif`; g.fillText("值 守 员 作 训 服", 800, 782);
      g.font = "7.5px Georgia, serif"; g.fillStyle = "rgba(224,201,157,.62)"; g.fillText("F I C T I O N  ·  2 0 0 8 . 1 2 . 1 8", 800, 793); g.restore();
      // 底座两侧的细金线
      g.fillStyle = "rgba(224,196,145,.25)"; g.fillRect(549, 752, 1.2, 76); g.fillRect(1050, 752, 1.2, 76);
    }

    drawProceduralExhibit(g) {
      // 展柜内暗场
      g.save(); rr(g, CASE.x, CASE.y, CASE.w, CASE.h, 5); g.clip();
      g.fillStyle = lin(g, CASE.x, CASE.y, CASE.x + 60, CASE.y + CASE.h, [[0, "#0d201c"], [.44, "#07130f"], [1, "#020807"]]); g.fillRect(CASE.x, CASE.y, CASE.w, CASE.h);
      g.fillStyle = rad(g, 800, 438, 12, 800, 438, 300, [[0, "rgba(255,210,143,.15)"], [.5, "rgba(229,164,92,.045)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(CASE.x, CASE.y, CASE.w, CASE.h);
      g.fillStyle = lin(g, 0, 676, 0, 742, [[0, "rgba(0,0,0,0)"], [1, "rgba(0,0,0,.62)"]]); g.fillRect(CASE.x, 676, CASE.w, 66);
      line(g, 612, 692, 988, 692, "rgba(183,218,203,.075)", 1);
      g.restore();
      // 人台颈部、肩部与作训服（值守员作训服，虚构造型）
      this.drawSuit(g);
      // 玻璃罩、边框、底轨
      this.drawGlass(g);
    }

    drawPhotoExhibit(g) {
      // 可选：把项目自有的授权图片放进同一个展柜画框；留空时使用程序化制服画面。
      g.save(); rr(g, CASE.x, CASE.y, CASE.w, CASE.h, 5); g.clip();
      g.fillStyle = "#040a09"; g.fillRect(CASE.x, CASE.y, CASE.w, CASE.h);
      const img = this.exhibitImage, tw = 384, th = 440, tx = 608, ty = 292;
      const s = Math.max(tw / img.width, th / img.height), sw = tw / s, sh = th / s;
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, tx, ty, tw, th);
      g.fillStyle = lin(g, 0, 560, 0, 742, [[0, "rgba(3,9,8,0)"], [1, "rgba(3,9,8,.72)"]]); g.fillRect(CASE.x, 560, CASE.w, 182);
      g.restore(); this.drawGlass(g);
    }

    drawSuit(g) {
      // 人台颈部
      g.save(); rr(g, 775, 297, 50, 62, 16); g.fillStyle = lin(g, 775, 297, 825, 357, [[0, "#52665f"], [.45, "#2c3c38"], [1, "#101b18"]]); g.fill();
      g.fillStyle = "rgba(178,202,185,.28)"; g.beginPath(); g.ellipse(800, 300, 23, 7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(4,12,11,.6)"; g.beginPath(); g.ellipse(800, 301, 15, 4, 0, 0, Math.PI * 2); g.fill(); g.restore();

      const suit = new Path2D();
      suit.moveTo(772, 342);
      suit.bezierCurveTo(742, 350, 718, 360, 698, 378);
      suit.bezierCurveTo(684, 410, 668, 468, 648, 528);
      suit.bezierCurveTo(640, 560, 630, 592, 622, 616);
      suit.lineTo(676, 644);
      suit.bezierCurveTo(688, 620, 694, 596, 700, 572);
      suit.bezierCurveTo(708, 610, 714, 650, 722, 690);
      suit.bezierCurveTo(742, 702, 770, 706, 800, 706);
      suit.bezierCurveTo(830, 706, 858, 702, 878, 690);
      suit.bezierCurveTo(886, 650, 892, 610, 900, 572);
      suit.bezierCurveTo(906, 596, 912, 620, 924, 644);
      suit.lineTo(978, 616);
      suit.bezierCurveTo(970, 592, 960, 560, 952, 528);
      suit.bezierCurveTo(932, 468, 916, 410, 902, 378);
      suit.bezierCurveTo(882, 360, 858, 350, 828, 342);
      suit.quadraticCurveTo(800, 356, 772, 342);
      suit.closePath();
      const strokeCurve = (pts, style, width, cap) => {
        g.save(); g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 6) g.bezierCurveTo(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5]);
        g.strokeStyle = style; g.lineWidth = width; g.lineCap = cap || "round"; g.stroke(); g.restore();
      };

      // 柔软投影
      g.save(); g.shadowColor = "rgba(0,0,0,.55)"; g.shadowBlur = 34; g.shadowOffsetY = 24; g.fillStyle = "#16282c"; g.fill(suit); g.restore();

      // 衣身主色
      g.save(); g.clip(suit);
      g.fillStyle = lin(g, 650, 350, 950, 700, [[0, "#315257"], [.4, "#233f44"], [.78, "#162c31"], [1, "#0a171c"]]); g.fillRect(600, 330, 400, 390);
      // 顶光暖亮面与左侧冷亮面
      g.fillStyle = rad(g, 778, 426, 8, 778, 426, 290, [[0, "rgba(132,181,181,.48)"], [.48, "rgba(80,128,134,.16)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(600, 330, 400, 390);
      g.fillStyle = rad(g, 798, 368, 6, 790, 388, 220, [[0, "rgba(250,207,148,.17)"], [.6, "rgba(244,180,110,.04)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(600, 330, 400, 390);
      // 两侧收暗
      g.fillStyle = lin(g, 600, 0, 1000, 0, [[0, "rgba(1,7,8,.7)"], [.25, "rgba(1,7,8,.20)"], [.55, "rgba(1,7,8,0)"], [.82, "rgba(1,7,8,.18)"], [1, "rgba(1,7,8,.68)"]]); g.fillRect(600, 330, 400, 390);
      // 下摆渐暗
      g.fillStyle = lin(g, 0, 590, 0, 712, [[0, "rgba(1,6,8,0)"], [.65, "rgba(1,6,8,.3)"], [1, "rgba(1,6,8,.66)"]]); g.fillRect(600, 590, 400, 125);
      // 腋下阴影
      g.fillStyle = rad(g, 706, 562, 4, 706, 562, 64, [[0, "rgba(1,7,9,.6)"], [1, "rgba(1,7,9,0)"]]); g.fillRect(636, 492, 140, 140);
      g.fillStyle = rad(g, 894, 562, 4, 894, 562, 64, [[0, "rgba(1,7,9,.6)"], [1, "rgba(1,7,9,0)"]]); g.fillRect(824, 492, 140, 140);
      // 肩线
      strokeCurve([706, 381, 730, 369, 756, 359, 788, 352], "rgba(3,13,16,.55)", 3);
      strokeCurve([894, 381, 870, 369, 844, 359, 812, 352], "rgba(3,13,16,.55)", 3);
      strokeCurve([706, 385, 730, 373, 756, 363, 788, 356], "rgba(156,197,193,.14)", 1.6);
      // 袖子与衣身褶皱
      strokeCurve([666, 420, 674, 466, 664, 522, 652, 590], "rgba(3,12,15,.52)", 7);
      strokeCurve([674, 424, 682, 466, 674, 516, 662, 584], "rgba(150,196,194,.11)", 2.5);
      strokeCurve([934, 420, 926, 466, 936, 522, 948, 590], "rgba(3,12,15,.52)", 7);
      strokeCurve([926, 424, 918, 466, 926, 516, 938, 584], "rgba(150,196,194,.09)", 2.5);
      strokeCurve([644, 486, 658, 510, 652, 560, 638, 610], "rgba(4,14,17,.42)", 5);
      strokeCurve([956, 486, 942, 510, 948, 560, 962, 610], "rgba(4,14,17,.42)", 5);
      strokeCurve([716, 552, 726, 592, 736, 644, 746, 690], "rgba(3,12,15,.44)", 8);
      strokeCurve([728, 556, 738, 594, 746, 642, 755, 688], "rgba(150,196,194,.085)", 2.5);
      strokeCurve([884, 552, 874, 592, 864, 644, 854, 690], "rgba(3,12,15,.44)", 8);
      strokeCurve([872, 556, 862, 594, 854, 642, 845, 688], "rgba(150,196,194,.07)", 2.5);
      strokeCurve([742, 614, 770, 628, 830, 628, 864, 610], "rgba(3,12,15,.34)", 4);
      strokeCurve([736, 642, 770, 654, 832, 652, 870, 636], "rgba(3,12,15,.30)", 4);
      strokeCurve([744, 650, 770, 662, 830, 660, 862, 646], "rgba(158,199,196,.075)", 2);
      strokeCurve([754, 670, 775, 680, 825, 680, 848, 668], "rgba(3,12,15,.34)", 5);
      // 反光条：左袖
      strokeCurve([629, 503, 650, 513, 673, 527, 691, 544], "rgba(201,224,212,.27)", 11);
      strokeCurve([629, 503, 650, 513, 673, 527, 691, 544], "rgba(243,248,233,.27)", 2.5);
      strokeCurve([621, 548, 644, 557, 668, 570, 687, 586], "rgba(201,224,212,.19)", 9);
      strokeCurve([621, 548, 644, 557, 668, 570, 687, 586], "rgba(243,248,233,.19)", 2);
      // 反光条：右袖
      strokeCurve([971, 503, 950, 513, 927, 527, 909, 544], "rgba(201,224,212,.25)", 11);
      strokeCurve([971, 503, 950, 513, 927, 527, 909, 544], "rgba(243,248,233,.22)", 2.5);
      strokeCurve([979, 548, 956, 557, 932, 570, 913, 586], "rgba(201,224,212,.17)", 9);
      strokeCurve([979, 548, 956, 557, 932, 570, 913, 586], "rgba(243,248,233,.16)", 2);
      // 反光条：胸前
      g.save(); g.fillStyle = "rgba(198,224,213,.22)"; poly(g, [[706, 574], [748, 584], [800, 585], [800, 597], [748, 596], [702, 585]]); g.fill(); g.fillStyle = "rgba(198,224,213,.20)"; poly(g, [[894, 574], [852, 584], [800, 585], [800, 597], [852, 596], [898, 585]]); g.fill();
      strokeCurve([702, 579, 730, 586, 765, 590, 800, 591], "rgba(243,248,233,.24)", 2.3); strokeCurve([898, 579, 870, 586, 835, 590, 800, 591], "rgba(243,248,233,.20)", 2.3); g.restore();

      // 门襟拉链
      line(g, 800, 360, 800, 704, "rgba(2,9,12,.7)", 6); line(g, 800, 360, 800, 704, "rgba(178,205,196,.42)", 1.6);
      for (let y = 369; y < 704; y += 8) line(g, 797.8, y, 802.2, y, "rgba(222,232,215,.17)", 1);
      g.save(); rr(g, 795, 357, 10, 25, 3); g.fillStyle = "#a2b0a5"; g.fill(); g.strokeStyle = "rgba(2,10,12,.6)"; g.lineWidth = 1.3; g.stroke(); g.fillStyle = "rgba(20,34,32,.7)"; g.fillRect(798.5, 368, 3, 10); g.restore();

      // 肩章
      g.save(); g.translate(705, 378); g.rotate(-.52); rr(g, 0, -9, 58, 17, 5); g.fillStyle = lin(g, 0, -9, 58, 8, [[0, "#31586a"], [1, "#152c38"]]); g.fill(); g.strokeStyle = "rgba(190,220,212,.34)"; g.lineWidth = 1.5; g.stroke(); g.fillStyle = "rgba(231,218,181,.75)"; g.beginPath(); g.arc(48, -.5, 2.6, 0, Math.PI * 2); g.fill(); g.restore();
      g.save(); g.translate(895, 378); g.rotate(3.66); rr(g, 0, -9, 58, 17, 5); g.fillStyle = lin(g, 0, -9, 58, 8, [[0, "#2a4c5c"], [1, "#122731"]]); g.fill(); g.strokeStyle = "rgba(190,220,212,.30)"; g.lineWidth = 1.5; g.stroke(); g.fillStyle = "rgba(231,218,181,.68)"; g.beginPath(); g.arc(48, -.5, 2.6, 0, Math.PI * 2); g.fill(); g.restore();

      // 左胸：深色任务条
      g.save(); rr(g, 727, 430, 50, 35, 4); g.fillStyle = "rgba(8,24,32,.58)"; g.fill(); g.strokeStyle = "rgba(175,214,210,.34)"; g.lineWidth = 1.4; g.stroke(); rr(g, 731, 434, 42, 27, 2); g.strokeStyle = "rgba(175,214,210,.18)"; g.lineWidth = 1; g.stroke();
      g.strokeStyle = "rgba(228,205,154,.72)"; g.lineWidth = 1.6; g.lineCap = "round"; g.beginPath(); g.moveTo(736, 454); g.lineTo(752, 442); g.lineTo(768, 454); g.moveTo(740, 458); g.lineTo(752, 449); g.lineTo(764, 458); g.stroke(); g.fillStyle = "rgba(228,205,154,.8)"; g.beginPath(); g.arc(752, 438, 2, 0, Math.PI * 2); g.fill(); g.restore();
      // 右胸：暖红色织章
      g.save(); rr(g, 835, 420, 54, 46, 5); g.fillStyle = lin(g, 835, 420, 889, 466, [[0, "#aa4f3b"], [.55, "#873225"], [1, "#5e211b"]]); g.fill(); g.strokeStyle = "rgba(240,203,147,.5)"; g.lineWidth = 1.6; g.stroke(); rr(g, 840, 425, 44, 36, 3); g.strokeStyle = "rgba(240,203,147,.24)"; g.lineWidth = 1; g.stroke();
      g.fillStyle = "rgba(238,197,128,.86)"; g.beginPath(); g.arc(862, 438, 5, 0, Math.PI * 2); g.fill(); g.fillStyle = "rgba(98,37,27,.8)"; g.beginPath(); g.arc(862, 438, 2.2, 0, Math.PI * 2); g.fill(); g.fillStyle = "rgba(243,219,171,.55)"; g.fillRect(848, 449, 28, 2.4); g.fillRect(852, 454, 20, 2); g.restore();
      // 左袖：红色织章
      g.save(); g.translate(660, 462); g.rotate(.34); rr(g, 0, 0, 36, 46, 5); g.fillStyle = lin(g, 0, 0, 36, 46, [[0, "#a64a38"], [1, "#69271f"]]); g.fill(); g.strokeStyle = "rgba(238,201,145,.44)"; g.lineWidth = 1.4; g.stroke(); g.fillStyle = "rgba(243,215,164,.65)"; g.beginPath(); g.arc(18, 15, 3.5, 0, Math.PI * 2); g.fill(); g.fillRect(9, 25, 18, 2.4); g.fillRect(12, 30, 12, 2); g.fillStyle = "rgba(238,201,145,.35)"; g.fillRect(8, 37, 20, 1.6); g.restore();
      // 右袖：深蓝切角章
      g.save(); g.translate(922, 436); g.rotate(-.31); rr(g, 0, 0, 40, 28, 4); g.fillStyle = "#1b3642"; g.fill(); g.strokeStyle = "rgba(184,218,212,.38)"; g.lineWidth = 1.4; g.stroke(); g.strokeStyle = "rgba(229,205,154,.7)"; g.lineWidth = 1.6; g.lineCap = "round"; g.beginPath(); g.moveTo(11, 18); g.lineTo(20, 9); g.lineTo(29, 18); g.stroke(); g.restore();
      g.restore(); // 结束衣身 clip

      // 轮廓与受光边
      g.save(); g.strokeStyle = "rgba(168,205,201,.25)"; g.lineWidth = 1.8; g.stroke(suit); g.restore();
      g.save(); g.clip(suit);
      strokeCurve([772, 342, 742, 350, 718, 360, 698, 378, 684, 410, 668, 468, 648, 528], "rgba(220,232,214,.36)", 2.2);
      strokeCurve([648, 528, 640, 560, 630, 592, 622, 616], "rgba(208,228,220,.28)", 1.8);
      strokeCurve([828, 342, 858, 350, 882, 360, 902, 378, 916, 410, 932, 468, 952, 528], "rgba(152,195,194,.16)", 1.6);
      strokeCurve([918, 600, 908, 624, 898, 648, 888, 672], "rgba(234,212,165,.24)", 1.8);
      g.restore();

      // 立领
      g.save(); g.beginPath(); g.moveTo(763, 339); g.quadraticCurveTo(781, 346, 798, 349); g.lineTo(794, 372); g.quadraticCurveTo(780, 370, 768, 363); g.closePath(); g.fillStyle = lin(g, 763, 340, 796, 372, [[0, "#4a7480"], [.5, "#294c58"], [1, "#132a35"]]); g.fill(); g.strokeStyle = "rgba(183,216,210,.38)"; g.lineWidth = 1.3; g.stroke();
      g.beginPath(); g.moveTo(837, 339); g.quadraticCurveTo(819, 346, 802, 349); g.lineTo(806, 372); g.quadraticCurveTo(820, 370, 832, 363); g.closePath(); g.fillStyle = lin(g, 804, 348, 837, 370, [[0, "#3e6571"], [.55, "#234551"], [1, "#112731"]]); g.fill(); g.strokeStyle = "rgba(183,216,210,.30)"; g.lineWidth = 1.3; g.stroke();
      line(g, 780, 350, 779, 365, "rgba(218,232,216,.28)", 1.4); line(g, 820, 350, 821, 365, "rgba(218,232,216,.22)", 1.4);
      g.restore();
    }

    drawGlass(g) {
      // 玻璃反光（静态）
      g.save(); rr(g, CASE.x, CASE.y, CASE.w, CASE.h, 5); g.clip();
      g.fillStyle = lin(g, CASE.x, CASE.y, CASE.x + CASE.w, CASE.y + CASE.h, [[0, "rgba(162,214,208,.10)"], [.22, "rgba(162,214,208,.025)"], [.55, "rgba(162,214,208,0)"], [1, "rgba(255,196,120,.035)"]]); g.fillRect(CASE.x, CASE.y, CASE.w, CASE.h);
      g.fillStyle = "rgba(206,236,226,.05)"; poly(g, [[612, 570], [704, 282], [752, 282], [628, 604]]); g.fill();
      g.fillStyle = "rgba(206,236,226,.028)"; poly(g, [[652, 598], [750, 282], [770, 282], [668, 610]]); g.fill();
      g.fillStyle = "rgba(206,236,226,.022)"; poly(g, [[952, 352], [978, 282], [988, 282], [964, 368]]); g.fill();
      g.restore();
      // 玻璃边框
      g.save(); g.strokeStyle = "rgba(180,218,208,.30)"; g.lineWidth = 2.4; rr(g, CASE.x, CASE.y, CASE.w, CASE.h, 5); g.stroke();
      g.strokeStyle = "rgba(180,218,208,.10)"; g.lineWidth = 1.2; rr(g, CASE.x + 4, CASE.y + 4, CASE.w - 8, CASE.h - 8, 3); g.stroke();
      // 顶部金属盖板
      g.fillStyle = lin(g, 0, 270, 0, 284, [[0, "#293a32"], [.45, "#111e1a"], [1, "#070e0c"]]); rr(g, 590, 270, 420, 13, 4); g.fill();
      line(g, 596, 272, 1004, 272, "rgba(242,214,159,.4)", 1.5); line(g, 600, 283, 1000, 283, "rgba(0,0,0,.55)", 2);
      // 两侧黄铜细框与底轨
      g.fillStyle = "rgba(218,190,135,.30)"; g.fillRect(CASE.x, CASE.y + 2, 1.5, CASE.h - 4); g.fillRect(CASE.x + CASE.w - 1.5, CASE.y + 2, 1.5, CASE.h - 4);
      g.fillStyle = lin(g, 0, 738, 0, 746, [[0, "rgba(170,200,185,.26)"], [1, "rgba(0,0,0,.4)"]]); g.fillRect(CASE.x, 738, CASE.w, 8);
      g.restore();
    }

    drawForegroundRope(g) {
      // 前景隔离柱与绒绳（离镜头更近，形成纵深）
      g.save();
      for (const px of [104, 1488]) {
        g.fillStyle = lin(g, px - 7, 0, px + 7, 0, [[0, "#060c0a"], [.45, "#213128"], [.65, "#14231d"], [1, "#040908"]]); g.fillRect(px - 7, 804, 14, 240);
        g.fillStyle = rad(g, px - 4, 786, 2, px, 792, 21, [[0, "#56604f"], [.35, "#2b332a"], [1, "#0a100d"]]); g.beginPath(); g.arc(px, 792, 17, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(2,5,5,.85)"; g.beginPath(); g.ellipse(px, 1012, 56, 14, 0, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = "#172019"; g.lineWidth = 8; g.lineCap = "round"; g.beginPath(); g.moveTo(104, 810); g.bezierCurveTo(390, 944, 1210, 944, 1488, 810); g.stroke();
      g.strokeStyle = "rgba(210,182,130,.18)"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(104, 807); g.bezierCurveTo(390, 940, 1210, 940, 1488, 807); g.stroke();
      g.restore();
    }

    /* ------------------------- 实时光效与镜头 ------------------------- */
    updateParticles(dt) {
      if (this.reduced) return;
      for (const p of this.particles) {
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.y < 112) { p.y = 780; if (p.zone === "case") p.x = 606 + ((p.x - 606 + 137) % 410); }
        if (p.x < -20) p.x = W + 20; else if (p.x > W + 20) p.x = -20;
      }
    }

    drawDynamic(g) {
      const L = Math.max(0, Math.min(1.25, this.light));
      const Wk = Math.max(0, Math.min(1, this.wake));
      const t = this.time; const ans = (a) => (this.reduced ? 0 : a);
      g.save(); g.globalCompositeOperation = "screen";
      // 射灯灯头
      g.fillStyle = rad(g, 800, 110, 2, 800, 112, 96, [[0, "rgba(255,229,183," + (.78 * L) + ")"], [.25, "rgba(255,209,139," + (.28 * L) + ")"], [1, "rgba(0,0,0,0)"]]); g.fillRect(690, 10, 220, 210);
      // 主光柱
      g.beginPath(); g.moveTo(787, 112); g.lineTo(813, 112); g.lineTo(1034, 744); g.quadraticCurveTo(800, 812, 566, 744); g.closePath();
      g.fillStyle = lin(g, 0, 112, 0, 800, [[0, "rgba(255,226,174," + (.23 * L) + ")"], [.22, "rgba(255,206,137," + (.12 * L) + ")"], [.6, "rgba(244,180,105," + (.055 * L) + ")"], [1, "rgba(240,160,90,0)"]]); g.fill();
      g.beginPath(); g.moveTo(793, 112); g.lineTo(807, 112); g.lineTo(948, 724); g.quadraticCurveTo(800, 776, 652, 724); g.closePath();
      g.fillStyle = lin(g, 0, 112, 0, 780, [[0, "rgba(255,234,191," + (.11 * L) + ")"], [.5, "rgba(255,206,140," + (.04 * L) + ")"], [1, "rgba(240,170,90,0)"]]); g.fill();
      // 展柜周围的暖色空气
      g.fillStyle = rad(g, 800, 430, 16, 800, 435, 450, [[0, "rgba(255,217,154," + ((.15 + .085 * Wk) * L) + ")"], [.42, "rgba(250,184,110," + ((.062 + .03 * Wk) * L) + ")"], [1, "rgba(0,0,0,0)"]]); g.fillRect(310, 30, 980, 900);
      // 地面光斑的呼吸
      g.save(); g.translate(800, 872); g.scale(1, .26); g.fillStyle = rad(g, 0, 0, 8, 0, 0, 330, [[0, "rgba(255,190,112," + ((.11 + .035 * ans(Math.sin(t * 1.05))) * L) + ")"], [.5, "rgba(226,152,84," + (.035 * L) + ")"], [1, "rgba(0,0,0,0)"]]); g.beginPath(); g.arc(0, 0, 330, 0, Math.PI * 2); g.fill(); g.restore();
      // 左侧夜窗的冷色地面反光
      g.save(); g.translate(150, 900); g.scale(1, .42); g.fillStyle = rad(g, 0, 0, 4, 0, 0, 270, [[0, "rgba(112,180,190,.075)"], [.55, "rgba(80,148,162,.03)"], [1, "rgba(0,0,0,0)"]]); g.beginPath(); g.arc(0, 0, 270, 0, Math.PI * 2); g.fill(); g.restore();
      // 作训服自身被唤醒的微光
      if (Wk > .01) { g.fillStyle = rad(g, 800, 468, 8, 800, 468, 230, [[0, "rgba(255,211,144," + (.12 * Wk * L) + ")"], [.55, "rgba(250,180,108," + (.04 * Wk * L) + ")"], [1, "rgba(0,0,0,0)"]]); g.fillRect(560, 240, 480, 480); }
      // 浮尘
      for (const p of this.particles) {
        const a = p.a * L * (.58 + .42 * ans(Math.sin(t * p.f + p.ph))); if (a <= .008) continue;
        g.fillStyle = "rgba(255,223,170," + a + ")"; g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill();
      }
      // 玻璃罩上缓慢扫过的反光
      g.save(); rr(g, CASE.x, CASE.y, CASE.w, CASE.h, 5); g.clip();
      const sweep = 700 + (this.reduced ? 42 : ans(Math.sin(t * .23)) * 82);
      g.fillStyle = lin(g, sweep - 40, 0, sweep + 130, 0, [[0, "rgba(192,234,226,0)"], [.5, "rgba(192,234,226," + ((.065 + .05 * Wk) * L) + ")"], [1, "rgba(192,234,226,0)"]]);
      g.beginPath(); g.moveTo(sweep - 34, 610); g.lineTo(sweep + 62, CASE.y); g.lineTo(sweep + 118, CASE.y); g.lineTo(sweep + 22, 610); g.closePath(); g.fill();
      g.restore();
      g.restore();
    }

    drawScreenFX(g) {
      const cw = this.cw, ch = this.ch;
      const vg = g.createRadialGradient(cw / 2, ch * .46, Math.min(cw, ch) * .22, cw / 2, ch * .5, Math.max(cw, ch) * .74);
      vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(.62, "rgba(1,4,3,.24)"); vg.addColorStop(1, "rgba(1,3,2,.72)");
      g.fillStyle = vg; g.fillRect(0, 0, cw, ch);
      if (this.noiseTile) {
        const ox = this.reduced ? 0 : (this.frameCount * 37) % 128, oy = this.reduced ? 0 : (this.frameCount * 53) % 128;
        g.save(); g.globalAlpha = .05; g.globalCompositeOperation = "screen"; g.fillStyle = g.createPattern(this.noiseTile, "repeat"); g.translate(-ox, -oy); g.fillRect(0, 0, cw + 128, ch + 128); g.restore();
      }
    }

    render() {
      const g = this.ctx, cw = this.cw, ch = this.ch, dpr = this.dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
      g.fillStyle = "#030706"; g.fillRect(0, 0, cw, ch);
      const k = this.baseScale * this.cam.zoom;
      g.save(); g.translate(cw / 2 + this.cam.x + this.par.x, ch / 2 + this.cam.y + this.par.y); g.scale(k, k); g.translate(-CX, -CY);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(this.base, 0, 0);
      this.drawDynamic(g);
      g.restore();
      this.drawScreenFX(g);
    }

    frame(now) {
      if (!this.running) return;
      this.raf = requestAnimationFrame(this.frameBound);
      if (!this.last) this.last = now;
      const dt = Math.min(.05, (now - this.last) / 1000 || 0); this.last = now; this.time = now / 1000; this.frameCount++;
      const k = 1 - Math.exp(-(this.reduced ? 18 : 6.0) * dt);
      this.cam.x += (this.camT.x - this.cam.x) * k; this.cam.y += (this.camT.y - this.cam.y) * k; this.cam.zoom += (this.camT.zoom - this.cam.zoom) * k;
      const kp = 1 - Math.exp(-3.2 * dt); this.par.x += (this.parT.x - this.par.x) * kp; this.par.y += (this.parT.y - this.par.y) * kp;
      const kl = 1 - Math.exp(-(this.reduced ? 8 : 2.1) * dt);
      this.light += (this.lightT - this.light) * kl; this.wake += (this.wakeT - this.wake) * kl;
      this.updateParticles(dt);
      this.render();
      if (typeof this.options.onFrame === "function") this.options.onFrame(this);
    }
  }

  window.NightStage = NightStage;
})();