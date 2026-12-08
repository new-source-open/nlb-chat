/* NLB Liquid Glass
 * WebGL layer that sits BEHIND the main panels and draws real glass in their shape:
 * the wallpaper bends at the rim (refraction), splits slightly into colours (dispersion),
 * is softly frosted, tinted with the theme veil (so text stays readable) and gets a lit rim.
 * If WebGL is missing, or the person switches it off, the normal CSS glass is used instead.
 */
(function () {
  "use strict";

  var TARGETS = ".d-sidebar, .d-list-panel, .d-chat-panel, .app-header, .tab-bar, .mac-dock";
  var STRONG = ".app-header, .tab-bar, .mac-dock";
  var K_ON = "nlb_lg_on", K_LVL = "nlb_lg_level";

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var budget = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
               (navigator.deviceMemory && navigator.deviceMemory <= 4);

  var state = { on: lsGet(K_ON, "1") === "1", level: Math.max(0, Math.min(100, parseInt(lsGet(K_LVL, "55"), 10) || 55)), supported: true, ready: false };

  // ---------- canvas + GL ----------
  var canvas = document.createElement("canvas");
  canvas.id = "lg-canvas";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:-1;";
  document.body.insertBefore(canvas, document.body.firstChild);

  var gl = null, prog = null, tex = null, U = {};
  var texCanvas = document.createElement("canvas");
  var texCtx = texCanvas.getContext("2d");

  var VS = [
    "attribute vec2 a;",
    "uniform vec4 uRect; uniform vec2 uView;",
    "varying vec2 vLocal; varying vec2 vUV;",
    "void main(){",
    "  vec2 px = uRect.xy + a * uRect.zw;",
    "  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);",
    "  vLocal = (a - 0.5) * uRect.zw;",
    "  vUV = px / uView;",
    "}"
  ].join("\n");

  var FS = [
    "precision highp float;",
    "varying vec2 vLocal; varying vec2 vUV;",
    "uniform sampler2D uTex; uniform vec2 uView; uniform vec2 uHalf;",
    "uniform float uRad, uBevel, uRefr, uDisp, uFrost, uSpec, uOpacity;",
    "uniform vec4 uVeil; uniform vec2 uLight;",
    "float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }",
    "uniform float uTexScale;",
    "vec3 tapB(vec2 uv, float lod){ return texture2D(uTex, clamp(uv, vec2(0.001), vec2(0.999)), lod).rgb; }",
    "vec3 soft(vec2 uv, float rpx){",
    "  float lod = max(log2(max(rpx * uTexScale, 1.0)) - 0.6, 0.0);",
    "  vec2 o = vec2(rpx * 0.55) / uView;",
    "  vec3 c = tapB(uv, lod) * 0.36;",
    "  c += tapB(uv + vec2( o.x,  o.y), lod) * 0.16;",
    "  c += tapB(uv + vec2(-o.x,  o.y), lod) * 0.16;",
    "  c += tapB(uv + vec2( o.x, -o.y), lod) * 0.16;",
    "  c += tapB(uv + vec2(-o.x, -o.y), lod) * 0.16;",
    "  return c;",
    "}",
    "void main(){",
    "  vec2 px = uRect.xy + a * uRect.zw;",
    "  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);",
    "  vLocal = (a - 0.5) * uRect.zw;",
    "  vUV = px / uView;",
    "}"
  ].join("\n");

  var FS = [
    "precision highp float;",
    "varying vec2 vLocal; varying vec2 vUV;",
    "uniform sampler2D uTex; uniform vec2 uView; uniform vec2 uHalf;",
    "uniform float uRad, uBevel, uRefr, uDisp, uFrost, uSpec, uOpacity;",
    "uniform vec4 uVeil; uniform vec2 uLight;",
    "float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }",
    "vec3 tap(vec2 uv){ return texture2D(uTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb; }",
    "vec3 soft(vec2 uv, float rpx){",
    "  vec2 o = vec2(rpx) / uView;",
    "  if (rpx < 0.4) return tap(uv);",
    "  vec3 c = tap(uv) * 0.25;",
    "  c += tap(uv + o * vec2( 1.000,  0.000)) * 0.125;",
    "  c += tap(uv + o * vec2( 0.500,  0.866)) * 0.125;",
    "  c += tap(uv + o * vec2(-0.500,  0.866)) * 0.125;",
    "  c += tap(uv + o * vec2(-1.000,  0.000)) * 0.125;",
    "  c += tap(uv + o * vec2(-0.500, -0.866)) * 0.125;",
    "  c += tap(uv + o * vec2( 0.500, -0.866)) * 0.125;",
    "  return c;",
    "}",
    "void main(){",
    "  float d = sdRR(vLocal, uHalf, uRad);",
    "  float aa = 1.0 - smoothstep(-0.75, 0.75, d);",
    "  if (aa <= 0.002) discard;",
    "  float e = max(-d, 0.0);",
    "  float t = clamp(e / uBevel, 0.0, 1.0);",
    "  vec2 g = vec2(sdRR(vLocal + vec2(1.0, 0.0), uHalf, uRad) - sdRR(vLocal - vec2(1.0, 0.0), uHalf, uRad),",
    "                sdRR(vLocal + vec2(0.0, 1.0), uHalf, uRad) - sdRR(vLocal - vec2(0.0, 1.0), uHalf, uRad));",
    "  float gl2 = length(g); g = gl2 > 0.0001 ? g / gl2 : vec2(0.0);",
    "  float prof = pow(1.0 - t, 2.2);",
    "  vec2 off = g * (uRefr * prof) / uView;",
    "  float fr = mix(uFrost * 0.35, uFrost, t);",
    "  vec3 col;",
    "  col.r = soft(vUV + off * (1.0 + uDisp), fr).r;",
    "  col.g = soft(vUV + off, fr).g;",
    "  col.b = soft(vUV + off * (1.0 - uDisp), fr).b;",
    "  col = mix(col, uVeil.rgb, uVeil.a);",
    "  float vy = vLocal.y / max(uHalf.y, 1.0);",
    "  col += (-vy) * 0.014;",
    "  float lit = max(dot(g, uLight), 0.0);",
    "  float unlit = max(dot(g, -uLight), 0.0);",
    "  float rim = pow(1.0 - t, 3.0);",
    "  col += rim * (0.07 + 0.50 * lit + 0.12 * unlit) * uSpec;",
    "  float line = 1.0 - smoothstep(0.0, 1.5, abs(e - 1.0));",
    "  col += line * 0.15 * uSpec * (0.35 + 0.65 * lit);",
    "  float a = aa * uOpacity;",
    "  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * a, a);",
    "}"
  ].join("\n");

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn("[glass] shader:", gl.getShaderInfoLog(s)); return null; }
    return s;
  }

  function initGL() {
    try {
      var opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" };
      gl = canvas.getContext("webgl", opts) || canvas.getContext("experimental-webgl", opts);
    } catch (e) { gl = null; }
    if (!gl) return false;
    var vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return false;
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn("[glass] link:", gl.getProgramInfoLog(prog)); return false; }
    gl.useProgram(prog);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    ["uRect", "uView", "uTexScale", "uTex", "uHalf", "uRad", "uBevel", "uRefr", "uDisp", "uFrost", "uSpec", "uOpacity", "uVeil", "uLight"].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
    return true;
  }

  // ---------- helpers ----------
  var root = document.documentElement;
  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function parseRGBA(str, fb) {
    var m = (str || "").match(/[\d.]+/g);
    if (!m || m.length < 3) return fb;
    return [parseFloat(m[0]) / 255, parseFloat(m[1]) / 255, parseFloat(m[2]) / 255, m.length > 3 ? parseFloat(m[3]) : 1];
  }

  var targets = [];
  function findTargets() {
    targets = Array.prototype.slice.call(document.querySelectorAll(TARGETS));
    targets.forEach(function (el) { el.setAttribute("data-lg", el.matches(STRONG) ? "strong" : "base"); });
  }

  // ---------- wallpaper texture ----------
  var wallImg = null, wallUrl = "";
  var vw = window.innerWidth, vh = window.innerHeight;
  function loadWallpaper() {
    var m = (document.body.style.backgroundImage || "").match(/url\(["']?(.*?)["']?\)/);
    var url = m ? m[1] : "";
    if (url === wallUrl) return;
    wallUrl = url;
    if (!url) { wallImg = null; rebuildTexture(); return; }
    var im = new Image();
    im.onload = function () { if (wallUrl === url) { wallImg = im; rebuildTexture(); } };
    im.onerror = function () { if (wallUrl === url) { wallImg = null; rebuildTexture(); } };
    im.src = url;
  }

  var texScale = 1;
  function pow2(n, max) { var p = 256; while (p < n && p < max) p <<= 1; return p; }
  function rebuildTexture() {
    if (!gl || !state.ready) return;
    var scale = Math.min(window.devicePixelRatio || 1, budget ? 1 : 1.5);
    var maxT = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048, budget ? 1024 : 2048);
    var w = pow2(Math.round(vw * scale), maxT);
    var h = pow2(Math.round(vh * scale), maxT);
    texScale = w / Math.max(vw, 1);
    texCanvas.width = w; texCanvas.height = h;
    texCtx.fillStyle = getComputedStyle(document.body).backgroundColor || "#08080c";
    texCtx.fillRect(0, 0, w, h);
    if (wallImg && wallImg.naturalWidth) {
      // "cover" in viewport space, then stretched onto the power-of-two canvas
      var s = Math.max(vw / wallImg.naturalWidth, vh / wallImg.naturalHeight);
      var dw = wallImg.naturalWidth * s, dh = wallImg.naturalHeight * s;
      var ox = (vw - dw) / 2, oy = (vh - dh) / 2;
      texCtx.drawImage(wallImg, ox * w / vw, oy * h / vh, dw * w / vw, dh * h / vh);
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    wake(300);
  }

  // ---------- drawing ----------
  function params() {
    var L = state.level / 100;
    var frostCss = parseFloat(cssVar("--blur-strength")) || 16;
    return {
      refr: 3 + L * 30,
      bevel: 12 + L * 20,
      disp: 0.02 + L * 0.10,
      frost: Math.max(0, frostCss * 0.45),
      spec: 0.45 + L * 0.55,
      veilBase: lift(parseRGBA(cssVar("--glass-bg"), [0.08, 0.08, 0.11, 0.3]), 0.07),
      veilStrong: lift(parseRGBA(cssVar("--glass-bg-strong"), [0.08, 0.08, 0.11, 0.5]), 0.05)
    };
  }

  // clear glass has no brightness boost like the CSS version, so add a touch of veil to keep text readable
  function lift(v, add) { return [v[0], v[1], v[2], Math.min(0.9, v[3] + add)]; }

  function effectiveOpacity(el) {
    var o = 1, n = el, hops = 0;
    while (n && n !== document.body && hops < 6) {
      var cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return 0;
      o *= parseFloat(cs.opacity);
      n = n.parentElement; hops++;
    }
    return o;
  }

  function draw() {
    if (!gl || !state.ready || !state.on) return;
    var dpr = Math.min(window.devicePixelRatio || 1, budget ? 1.25 : 2);
    var cw = Math.max(2, Math.round(vw * dpr)), ch = Math.max(2, Math.round(vh * dpr));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uTex, 0);
    var p = params();
    gl.uniform2f(U.uView, vw, vh);
    gl.uniform1f(U.uTexScale, texScale);
    gl.uniform1f(U.uDisp, p.disp); gl.uniform1f(U.uFrost, p.frost); gl.uniform1f(U.uSpec, p.spec);
    var ll = Math.sqrt(0.6 * 0.6 + 0.8 * 0.8);
    gl.uniform2f(U.uLight, -0.6 / ll, -0.8 / ll);
    targets.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return;
      if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return;
      var op = effectiveOpacity(el);
      if (op <= 0.01) return;
      var cs = getComputedStyle(el);
      var rad = parseFloat(cs.borderTopLeftRadius) || 0;
      rad = Math.max(0, Math.min(rad, Math.min(r.width, r.height) / 2));
      var minHalf = Math.min(r.width, r.height) / 2;
      var veil = el.getAttribute("data-lg") === "strong" ? p.veilStrong : p.veilBase;
      gl.uniform4f(U.uRect, r.left, r.top, r.width, r.height);
      gl.uniform2f(U.uHalf, r.width / 2, r.height / 2);
      gl.uniform1f(U.uRad, rad);
      gl.uniform1f(U.uBevel, Math.max(6, Math.min(p.bevel, minHalf * 0.9)));
      gl.uniform1f(U.uRefr, p.refr);
      gl.uniform1f(U.uOpacity, op);
      gl.uniform4f(U.uVeil, veil[0], veil[1], veil[2], veil[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    });
  }

  // ---------- frame scheduling (only runs while something moves) ----------
  var raf = 0, activeUntil = 0;
  function frame() {
    raf = 0;
    draw();
    if (performance.now() < activeUntil) raf = requestAnimationFrame(frame);
  }
  function wake(ms) {
    if (!state.on || !state.ready) return;
    activeUntil = Math.max(activeUntil, performance.now() + (ms || 800));
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function setActive(on) {
    var active = !!(on && state.supported && state.ready);
    root.classList.toggle("lg-on", active);
    canvas.style.display = active ? "block" : "none";
    if (active) { loadWallpaper(); rebuildTexture(); wake(900); }
    else if (gl && state.ready) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  }

  // ---------- settings UI ----------
  function syncUI() {
    document.querySelectorAll("[data-lg-toggle]").forEach(function (b) {
      b.textContent = !state.supported ? "Not supported" : (state.on ? "On" : "Off");
      b.disabled = !state.supported;
      b.classList.toggle("secondary", !state.on);
      b.setAttribute("aria-pressed", state.on ? "true" : "false");
    });
    document.querySelectorAll("[data-lg-level]").forEach(function (r) {
      r.value = state.level; r.disabled = !state.supported || !state.on;
    });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-lg-toggle]");
    if (!t || !state.supported) return;
    state.on = !state.on; lsSet(K_ON, state.on ? "1" : "0");
    setActive(state.on); syncUI();
  });
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (!t || !t.matches || !t.matches("[data-lg-level]")) return;
    state.level = parseInt(t.value, 10) || 0; lsSet(K_LVL, String(state.level));
    document.querySelectorAll("[data-lg-level]").forEach(function (r) { if (r !== t) r.value = state.level; });
    wake(400);
  });

  // ---------- wake-up triggers ----------
  window.addEventListener("resize", function () {
    vw = window.innerWidth; vh = window.innerHeight;
    rebuildTexture(); wake(600);
  });
  window.addEventListener("scroll", function () { wake(300); }, true);
  function durationOf(el) {
    try {
      var cs = getComputedStyle(el);
      var parse = function (s) { return Math.max.apply(null, (s || "0s").split(",").map(function (x) { x = x.trim(); return x.indexOf("ms") > -1 ? parseFloat(x) : parseFloat(x) * 1000; })); };
      return parse(cs.transitionDuration) + parse(cs.transitionDelay) + 150;
    } catch (e) { return 900; }
  }
  document.addEventListener("transitionrun", function (e) { wake(durationOf(e.target)); }, true);
  document.addEventListener("transitionend", function () { wake(200); }, true);
  document.addEventListener("animationstart", function (e) {
    if (e.animationName === "auroraFlow" || e.animationName === "gridPulse") return;
    wake(900);
  }, true);

  var mo = new MutationObserver(function (list) {
    var needTex = false;
    list.forEach(function (m) {
      if (m.target === document.body && m.attributeName === "style") { loadWallpaper(); needTex = true; }
      if (m.target === root) needTex = true;
    });
    if (needTex) { rebuildTexture(); setTimeout(rebuildTexture, 560); }
    wake(700);
  });

  // cheap safety net: if any panel moved without an event, notice within half a second
  var lastSig = "";
  setInterval(function () {
    if (!state.on || !state.ready || document.hidden) return;
    var sig = targets.map(function (el) { var r = el.getBoundingClientRect(); return Math.round(r.left) + "," + Math.round(r.top) + "," + Math.round(r.width) + "," + Math.round(r.height); }).join("|");
    if (sig !== lastSig) { lastSig = sig; wake(500); }
  }, 500);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(500); });

  canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); state.ready = false; setActive(false); });
  canvas.addEventListener("webglcontextrestored", function () { state.ready = initGL(); if (state.ready) setActive(state.on); });

  // ---------- start ----------
  function start() {
    findTargets();
    if (reduceMotion && lsGet(K_ON, "") === "") state.on = false;
    state.ready = initGL();
    state.supported = state.ready;
    if (state.ready) {
      mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["class", "style", "hidden"] });
      mo.observe(root, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
      setActive(state.on);
    }
    syncUI();
  }

  window.NLBGlass = {
    syncUI: syncUI,
    refresh: function () { loadWallpaper(); rebuildTexture(); wake(600); },
    state: state
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

