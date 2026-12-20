/* 调酒模拟器 - Canvas 2D 渲染：酒杯、液体混色/分层、冰块、气泡、装饰、倒酒与摇和动画 */
(function (global) {
  'use strict';

  const CS = global.CS;
  const mix = CS.mix;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  /* ---------- 杯型几何（局部坐标：原点在杯底中心，y 轴向上为负） ---------- */

  function buildStraight(cfg) {
    const topY = -cfg.height;
    const innerTopY = topY + 6;
    const innerBottomY = -cfg.baseThickness;
    const outerTopHW = cfg.topW / 2;
    const outerBottomHW = cfg.bottomW / 2;
    const innerTopHW = outerTopHW - 6;
    const innerBottomHW = outerBottomHW - 7;

    const outer = new Path2D();
    outer.moveTo(-outerBottomHW, -6);
    outer.lineTo(-outerTopHW, topY);
    outer.lineTo(outerTopHW, topY);
    outer.lineTo(outerBottomHW, -6);
    outer.quadraticCurveTo(outerBottomHW * 0.55, 2, 0, 2);
    outer.quadraticCurveTo(-outerBottomHW * 0.55, 2, -outerBottomHW, -6);
    outer.closePath();

    const inner = new Path2D();
    inner.moveTo(-innerBottomHW, innerBottomY);
    inner.lineTo(-innerTopHW, innerTopY);
    inner.lineTo(innerTopHW, innerTopY);
    inner.lineTo(innerBottomHW, innerBottomY);
    inner.quadraticCurveTo(0, innerBottomY + 5, -innerBottomHW, innerBottomY);
    inner.closePath();

    function halfWidthInner(y) {
      const t = clamp((y - innerBottomY) / (innerTopY - innerBottomY), 0, 1);
      return innerBottomHW + (innerTopHW - innerBottomHW) * t;
    }

    return {
      type: 'straight',
      topY: topY, rimY: topY, rimHalfW: outerTopHW, rimRy: 8,
      innerTopY: innerTopY, innerBottomY: innerBottomY,
      innerH: innerBottomY - innerTopY,
      outer: outer, inner: inner,
      halfWidthInner: halfWidthInner,
      shadowHW: cfg.bottomW / 2 + 16,
      garnishX: outerTopHW * 0.86
    };
  }

  function buildMartini() {
    const topY = -245, topHW = 85, apexY = -138;
    const innerTopY = -239, innerTopHW = 76, innerApexY = -142;

    const outer = new Path2D();
    outer.moveTo(-topHW, topY);
    outer.lineTo(0, apexY);
    outer.lineTo(topHW, topY);
    outer.closePath();

    const inner = new Path2D();
    inner.moveTo(-innerTopHW, innerTopY);
    inner.lineTo(0, innerApexY);
    inner.lineTo(innerTopHW, innerTopY);
    inner.closePath();

    function halfWidthInner(y) {
      const t = clamp((y - innerApexY) / (innerTopY - innerApexY), 0, 1);
      return innerTopHW * t;
    }

    return {
      type: 'martini',
      topY: topY, rimY: topY, rimHalfW: topHW, rimRy: 9,
      innerTopY: innerTopY, innerBottomY: innerApexY,
      innerH: innerApexY - innerTopY,
      outer: outer, inner: inner,
      halfWidthInner: halfWidthInner,
      shadowHW: 60,
      garnishX: topHW * 0.82
    };
  }

  function buildHurricane() {
    const outer = new Path2D();
    outer.moveTo(-38, -4);
    outer.quadraticCurveTo(-66, -28, -82, -120);
    outer.quadraticCurveTo(-80, -195, -66, -235);
    outer.lineTo(66, -235);
    outer.quadraticCurveTo(80, -195, 82, -120);
    outer.quadraticCurveTo(66, -28, 38, -4);
    outer.quadraticCurveTo(0, 4, -38, -4);
    outer.closePath();

    const inner = new Path2D();
    inner.moveTo(-31, -10);
    inner.quadraticCurveTo(-58, -34, -75, -122);
    inner.quadraticCurveTo(-73, -190, -58, -229);
    inner.lineTo(58, -229);
    inner.quadraticCurveTo(73, -190, 75, -122);
    inner.quadraticCurveTo(58, -34, 31, -10);
    inner.quadraticCurveTo(0, -4, -31, -10);
    inner.closePath();

    const innerTopY = -229, innerBottomY = -10, innerMidY = -122;
    function halfWidthInner(y) {
      if (y <= innerMidY) {
        const t = clamp((innerMidY - y) / (innerMidY - innerTopY), 0, 1);
        return 75 + (58 - 75) * t;
      }
      const t = clamp((innerBottomY - y) / (innerBottomY - innerMidY), 0, 1);
      return 31 + (75 - 31) * t;
    }

    return {
      type: 'hurricane',
      topY: -235, rimY: -235, rimHalfW: 66, rimRy: 8,
      innerTopY: innerTopY, innerBottomY: innerBottomY,
      innerH: innerBottomY - innerTopY,
      outer: outer, inner: inner,
      halfWidthInner: halfWidthInner,
      shadowHW: 60,
      garnishX: 66 * 0.86
    };
  }

  const GEOMETRY = {
    highball: buildStraight({ height: 240, topW: 120, bottomW: 100, baseThickness: 10 }),
    rocks: buildStraight({ height: 132, topW: 142, bottomW: 122, baseThickness: 14 }),
    shot: buildStraight({ height: 88, topW: 74, bottomW: 54, baseThickness: 12 }),
    martini: buildMartini(),
    hurricane: buildHurricane()
  };

  function getGeometry(glassId) {
    return GEOMETRY[glassId] || GEOMETRY.highball;
  }

  /* ---------- 渲染器 ---------- */

  function BarRenderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.model = null;
    this.effect = null;
    this._effectResolve = null;
    this.displayFrac = 0;
    this.bubbles = [];
    this._spawnAcc = 0;
    this._time = 0;
    this._last = 0;
    this._raf = null;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    this.reducedMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this._tick = this._tick.bind(this);
    this.resize();
    if (global.ResizeObserver) {
      this._ro = new ResizeObserver(this.resize.bind(this));
      this._ro.observe(canvas);
    } else {
      global.addEventListener('resize', this.resize.bind(this));
    }
  }

  BarRenderer.prototype.resize = function () {
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(200, Math.floor(rect.width || this.canvas.clientWidth || 480));
    this.cssH = Math.max(200, Math.floor(rect.height || this.canvas.clientHeight || 480));
    this.dpr = Math.min(2, global.devicePixelRatio || 1);
    const bw = Math.round(this.cssW * this.dpr);
    const bh = Math.round(this.cssH * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
  };

  BarRenderer.prototype.start = function () {
    if (this._raf) return;
    this._last = performance.now();
    this._raf = global.requestAnimationFrame(this._tick);
  };

  BarRenderer.prototype.stop = function () {
    if (this._raf) {
      global.cancelAnimationFrame(this._raf);
      this._raf = null;
    }
  };

  BarRenderer.prototype.reset = function () {
    this.displayFrac = 0;
    this.bubbles.length = 0;
    this._spawnAcc = 0;
    this.effect = null;
    if (this._effectResolve) {
      const r = this._effectResolve;
      this._effectResolve = null;
      r();
    }
  };

  /**
   * model: { cocktail, streamColor: [r,g,b] | null }
   */
  BarRenderer.prototype.setState = function (model) {
    if (this.model && model && this.model.cocktail && model.cocktail.glassId !== this.model.cocktail.glassId) {
      this.bubbles.length = 0;
      this.displayFrac = 0;
    }
    if (model && model.cocktail && model.cocktail.dilutedVolume <= 0) {
      this.bubbles.length = 0;
    }
    this.model = model;
  };

  /**
   * 播放技法动画，返回 Promise（动画结束后 resolve）
   */
  BarRenderer.prototype.triggerEffect = function (methodId) {
    const durations = { shake: 950, stir: 800, build: 420 };
    const duration = durations[methodId] || 300;
    this.effect = { type: methodId, start: performance.now(), duration: duration };
    return new Promise((resolve) => {
      this._effectResolve = resolve;
    });
  };

  BarRenderer.prototype._tick = function (now) {
    const dt = clamp((now - this._last) / 1000, 0, 0.05);
    this._last = now;
    this._time = now;

    if (this.effect && now - this.effect.start >= this.effect.duration) {
      this.effect = null;
      if (this._effectResolve) {
        const resolve = this._effectResolve;
        this._effectResolve = null;
        resolve();
      }
    }

    this.draw(now, dt);
    this._raf = global.requestAnimationFrame(this._tick);
  };

  /* ---------- 主绘制 ---------- */

  BarRenderer.prototype.draw = function (now, dt) {
    const ctx = this.ctx;
    const w = this.cssW, h = this.cssH;
    if (!w || !h) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const model = this.model;
    const cocktail = model && model.cocktail;
    const glassId = cocktail ? cocktail.glassId : 'highball';
    const geo = getGeometry(glassId);

    const cx = w / 2;
    const counterY = h * 0.83;
    const scale = Math.min(w / 540, h / 600);
    const baseY = counterY - 4 * scale;

    this._drawBackdrop(ctx, w, h, cx, counterY);

    // 液面缓动
    const targetFrac = cocktail && cocktail.capacity > 0
      ? clamp(cocktail.dilutedVolume / cocktail.capacity, 0, 1) : 0;
    if (this.reducedMotion) {
      this.displayFrac = targetFrac;
    } else {
      const k = 1 - Math.exp(-dt * 11);
      this.displayFrac += (targetFrac - this.displayFrac) * k;
      if (Math.abs(targetFrac - this.displayFrac) < 0.0008) this.displayFrac = targetFrac;
    }
    const frac = this.displayFrac;

    // 气泡更新（减少动态偏好下关闭）
    if (!this.reducedMotion) this._updateBubbles(dt, cocktail);

    // 计算液面位置（局部坐标）
    let surfaceY;
    if (geo.type === 'martini') {
      const depth = Math.cbrt(clamp(frac, 0, 1)) * geo.innerH;
      surfaceY = geo.innerBottomY - depth;
    } else {
      surfaceY = geo.innerBottomY - clamp(frac, 0, 1) * geo.innerH;
    }

    // 杯底阴影
    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 4, geo.shadowHW, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 酒杯（带摇和/搅拌动画变换）
    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(scale, scale);

    let shakeOffsetY = 0;
    if (this.effect && this.effect.type === 'shake') {
      const p = clamp((now - this.effect.start) / this.effect.duration, 0, 1);
      const angle = Math.sin(p * Math.PI * 8) * 0.055 * (1 - p * 0.35);
      shakeOffsetY = -Math.sin(p * Math.PI) * 26;
      ctx.translate(0, shakeOffsetY);
      ctx.translate(0, -120);
      ctx.rotate(angle);
      ctx.translate(0, 120);
    }

    this._drawGlassBody(ctx, geo, cocktail, surfaceY, frac, now);
    this._drawGarnish(ctx, geo, cocktail);
    this._drawStream(ctx, geo, cocktail, surfaceY, now);

    if (this.effect && this.effect.type === 'stir') {
      const p = clamp((now - this.effect.start) / this.effect.duration, 0, 1);
      this._drawSpoon(ctx, geo, p, now);
    }
    ctx.restore();

    // 摇和动态线条
    if (this.effect && this.effect.type === 'shake') {
      const p = clamp((now - this.effect.start) / this.effect.duration, 0, 1);
      this._drawShakeLines(ctx, cx, baseY + shakeOffsetY * scale, scale, p);
    }
  };

  BarRenderer.prototype._drawBackdrop = function (ctx, w, h, cx, counterY) {
    // 背景
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#080b15');
    bg.addColorStop(0.55, '#111729');
    bg.addColorStop(1, '#0a0d18');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 顶部暖色射灯
    const spot = ctx.createRadialGradient(cx, h * 0.08, 10, cx, h * 0.28, h * 0.85);
    spot.addColorStop(0, 'rgba(255,176,88,0.20)');
    spot.addColorStop(0.45, 'rgba(255,140,60,0.07)');
    spot.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, w, h);

    // 酒架层板与酒瓶剪影
    const shelfY = h * 0.34;
    const bs = Math.max(0.6, h / 560);
    const shelfGrad = ctx.createLinearGradient(0, shelfY, 0, shelfY + 8 * bs);
    shelfGrad.addColorStop(0, 'rgba(84,64,116,0.85)');
    shelfGrad.addColorStop(1, 'rgba(22,16,36,0.9)');
    ctx.fillStyle = shelfGrad;
    ctx.fillRect(0, shelfY, w, 8 * bs);
    ctx.fillStyle = 'rgba(190,150,255,0.22)';
    ctx.fillRect(0, shelfY, w, 1.5);

    const bottles = [
      { fx: 0.07, bw: 24, bh: 86, color: 'rgba(72,150,96,0.55)', cap: '#d9c27a' },
      { fx: 0.13, bw: 20, bh: 108, color: 'rgba(160,66,44,0.55)', cap: '#3a2a22' },
      { fx: 0.19, bw: 26, bh: 76, color: 'rgba(206,160,48,0.5)', cap: '#2c2c34' },
      { fx: 0.76, bw: 22, bh: 96, color: 'rgba(52,104,160,0.5)', cap: '#d9c27a' },
      { fx: 0.82, bw: 26, bh: 82, color: 'rgba(150,44,70,0.5)', cap: '#2c2c34' },
      { fx: 0.88, bw: 20, bh: 112, color: 'rgba(90,64,140,0.5)', cap: '#d9c27a' }
    ];
    bottles.forEach(function (b) {
      const x = b.fx * w;
      const bw = b.bw * bs, bh = b.bh * bs;
      const y = shelfY;
      ctx.save();
      ctx.globalAlpha = 0.85;
      // 瓶身
      ctx.fillStyle = b.color;
      roundRectPath(ctx, x - bw / 2, y - bh, bw, bh, 6 * bs);
      ctx.fill();
      // 瓶颈
      const neckW = bw * 0.32, neckH = bh * 0.26;
      ctx.fillRect(x - neckW / 2, y - bh - neckH, neckW, neckH);
      // 瓶盖
      ctx.fillStyle = b.cap;
      ctx.fillRect(x - neckW / 2 - 1.5, y - bh - neckH - 6 * bs, neckW + 3, 7 * bs);
      // 高光
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x - bw / 2 + 4 * bs, y - bh + 10 * bs, 3 * bs, bh - 26 * bs);
      ctx.restore();
    });

    // 吧台暖光晕
    const glow = ctx.createRadialGradient(cx, counterY, 10, cx, counterY, w * 0.5);
    glow.addColorStop(0, 'rgba(255,164,74,0.16)');
    glow.addColorStop(1, 'rgba(255,164,74,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, counterY - h * 0.25, w, h * 0.5);

    // 吧台台面
    const cg = ctx.createLinearGradient(0, counterY, 0, h);
    cg.addColorStop(0, '#4b3424');
    cg.addColorStop(0.14, '#32221a');
    cg.addColorStop(1, '#100b09');
    ctx.fillStyle = cg;
    ctx.fillRect(0, counterY, w, h - counterY);

    // 台面高光与木纹
    ctx.fillStyle = 'rgba(255,198,132,0.30)';
    ctx.fillRect(0, counterY, w, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = counterY + (h - counterY) * (i / 4.2);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + 1);
      ctx.stroke();
    }

    // 台面反光
    const refl = ctx.createRadialGradient(cx, counterY + 14, 4, cx, counterY + 14, w * 0.32);
    refl.addColorStop(0, 'rgba(255,190,110,0.14)');
    refl.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.save();
    ctx.translate(cx, counterY + 14);
    ctx.scale(1, 0.26);
    ctx.translate(-cx, -(counterY + 14));
    ctx.fillStyle = refl;
    ctx.beginPath();
    ctx.arc(cx, counterY + 14, w * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  BarRenderer.prototype._drawGlassBody = function (ctx, geo, cocktail, surfaceY, frac, now) {
    const hasLiquid = cocktail && cocktail.ok && frac > 0.004;

    // 杯内壁底色
    ctx.save();
    ctx.fillStyle = 'rgba(176,214,255,0.06)';
    ctx.fill(geo.inner);
    ctx.restore();

    // 液体
    if (hasLiquid) {
      ctx.save();
      ctx.clip(geo.inner);

      const liquidDepth = geo.innerBottomY - surfaceY;
      let surfaceColor = cocktail.color;

      if (cocktail.layers && cocktail.layers.length > 1 && geo.type !== 'martini') {
        let y = geo.innerBottomY;
        for (let i = 0; i < cocktail.layers.length; i++) {
          const layer = cocktail.layers[i];
          const hgt = layer.ratio * liquidDepth;
          const g = ctx.createLinearGradient(0, y - hgt, 0, y);
          const top = mix.shade(layer.color, 0.10);
          const bottom = mix.shade(layer.color, -0.10);
          g.addColorStop(0, mix.rgbToCss(top, 1));
          g.addColorStop(1, mix.rgbToCss(bottom, 1));
          ctx.fillStyle = g;
          ctx.fillRect(-140, y - hgt - 0.6, 280, hgt + 1.4);
          // 层间柔和高光
          ctx.fillStyle = 'rgba(255,255,255,0.10)';
          ctx.fillRect(-140, y - hgt, 280, 1.6);
          y -= hgt;
        }
        surfaceColor = cocktail.layers[cocktail.layers.length - 1].color;
      } else {
        const g = ctx.createLinearGradient(0, surfaceY, 0, geo.innerBottomY);
        g.addColorStop(0, mix.rgbToCss(mix.shade(cocktail.color, 0.20), 1));
        g.addColorStop(1, mix.rgbToCss(mix.shade(cocktail.color, -0.24), 1));
        ctx.fillStyle = g;
        ctx.fillRect(-140, surfaceY - 1, 280, liquidDepth + 4);
      }

      // 液面椭圆
      const surfHW = geo.halfWidthInner(surfaceY);
      if (surfHW > 2) {
        const ry = geo.type === 'martini' ? 4 : 6;
        ctx.beginPath();
        ctx.ellipse(0, surfaceY, Math.max(1, surfHW * 0.98), ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = mix.rgbToCss(mix.shade(surfaceColor, 0.42), 0.55);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // 冰块
      if (cocktail.ice && frac > 0.12) {
        this._drawIce(ctx, geo, surfaceY, now);
      }

      // 气泡
      if (this.bubbles.length) {
        this._drawBubbles(ctx, geo, surfaceY);
      }

      ctx.restore();

      // 杯壁高光（在液体之上）
      ctx.save();
      ctx.clip(geo.inner);
      ctx.lineCap = 'round';
      const topY = geo.innerTopY;
      const h1 = geo.halfWidthInner(topY + 14);
      const y2 = geo.innerTopY + geo.innerH * 0.52;
      const h2 = geo.halfWidthInner(y2);
      ctx.strokeStyle = 'rgba(255,255,255,0.34)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-h1 * 0.74, topY + 16);
      ctx.lineTo(-h2 * 0.76, y2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(h1 * 0.80, topY + 26);
      ctx.lineTo(h2 * 0.84, topY + geo.innerH * 0.3);
      ctx.stroke();
      ctx.restore();
    }

    // 杯身描边
    ctx.save();
    ctx.strokeStyle = 'rgba(214,236,255,0.80)';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(geo.outer);

    // 杯口椭圆
    ctx.beginPath();
    ctx.ellipse(0, geo.rimY, geo.rimHalfW, geo.rimRy, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(214,236,255,0.50)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 马天尼杯的杯柄与杯脚
    if (geo.type === 'martini') {
      ctx.strokeStyle = 'rgba(214,236,255,0.72)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, -138);
      ctx.lineTo(0, -20);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, -9, 48, 8, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(190,220,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(214,236,255,0.70)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    ctx.restore();
  };

  BarRenderer.prototype._drawIce = function (ctx, geo, surfaceY, now) {
    const surfHW = geo.halfWidthInner(surfaceY);
    const cubes = [
      { fx: -0.36, dy: 14, size: 34, rot: -0.28, phase: 0 },
      { fx: 0.28, dy: 22, size: 30, rot: 0.34, phase: 1.7 },
      { fx: -0.02, dy: 34, size: 27, rot: 0.08, phase: 3.1 }
    ];
    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i];
      const bob = Math.sin(now / 620 + c.phase) * 2.2;
      const x = c.fx * surfHW;
      const y = surfaceY + c.dy + bob;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.rot + Math.sin(now / 900 + c.phase) * 0.04);
      roundRectPath(ctx, -c.size / 2, -c.size / 2, c.size, c.size, 7);
      ctx.fillStyle = 'rgba(232,246,255,0.40)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.68)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      roundRectPath(ctx, -c.size / 2 + 4, -c.size / 2 + 4, c.size * 0.34, c.size * 0.2, 3);
      ctx.fill();
      ctx.restore();
    }
  };

  BarRenderer.prototype._updateBubbles = function (dt, cocktail) {
    if (!cocktail || !cocktail.ok) {
      this.bubbles.length = 0;
      this._spawnAcc = 0;
      return;
    }
    const fizz = cocktail.flavor.fizzy || 0;
    if (fizz > 12 && this.displayFrac > 0.08) {
      this._spawnAcc += dt * (fizz / 100) * 26;
      while (this._spawnAcc >= 1) {
        this._spawnAcc -= 1;
        this.bubbles.push({
          fx: (Math.random() * 2 - 1) * 0.62,
          y: Math.random() * 0.12,
          speed: 0.26 + Math.random() * 0.42,
          r: 1.1 + Math.random() * 2.2,
          phase: Math.random() * Math.PI * 2
        });
      }
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y += b.speed * dt;
      if (b.y > 1) this.bubbles.splice(i, 1);
    }
    if (this.bubbles.length > 140) this.bubbles.splice(0, this.bubbles.length - 140);
  };

  BarRenderer.prototype._drawBubbles = function (ctx, geo, surfaceY) {
    const depth = geo.innerBottomY - surfaceY;
    if (depth <= 4) return;
    for (let i = 0; i < this.bubbles.length; i++) {
      const b = this.bubbles[i];
      const y = geo.innerBottomY - b.y * depth;
      const hw = geo.halfWidthInner(y);
      const x = b.fx * hw + Math.sin(this._time / 450 + b.phase) * 2.5;
      ctx.beginPath();
      ctx.arc(x, y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.46)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  };

  BarRenderer.prototype._drawGarnish = function (ctx, geo, cocktail) {
    if (!cocktail || !cocktail.ok) return;
    const g = cocktail.garnish;
    if (!g || g === 'none') return;
    const rx = geo.garnishX;
    const ry = geo.rimY;

    if (g === 'lemon' || g === 'orange') {
      const rind = g === 'lemon' ? '#e8c83a' : '#f08a1a';
      const flesh = g === 'lemon' ? '#f8e37c' : '#ffb347';
      const x = rx + 4, y = ry - 8, r = 23;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = rind;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r - 4.5, 0, Math.PI * 2);
      ctx.fillStyle = flesh;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 5));
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
      ctx.restore();
    } else if (g === 'lime') {
      const x = rx + 2, y = ry + 2;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.3);
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = '#5cae3a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = '#b8de78';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.3;
      for (let i = 1; i <= 3; i++) {
        const a = (i / 4) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21);
        ctx.stroke();
      }
      ctx.restore();
    } else if (g === 'mint') {
      const cx = rx - 2, cy = ry - 12;
      const leaves = [
        { a: -1.15, x: -10, y: -2, s: 1 }, { a: -0.5, x: 4, y: -9, s: 1.1 },
        { a: 0.25, x: 12, y: -2, s: 0.95 }, { a: -0.85, x: -2, y: 4, s: 0.9 },
        { a: 1.1, x: 6, y: 6, s: 0.8 }
      ];
      ctx.save();
      ctx.translate(cx, cy);
      leaves.forEach(function (lf, i) {
        ctx.save();
        ctx.translate(lf.x, lf.y);
        ctx.rotate(lf.a);
        ctx.beginPath();
        ctx.ellipse(0, -14 * lf.s, 9 * lf.s, 17 * lf.s, 0, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 ? '#3fae52' : '#2f8f43';
        ctx.fill();
        ctx.strokeStyle = 'rgba(215,255,220,0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -2 * lf.s);
        ctx.lineTo(0, -26 * lf.s);
        ctx.stroke();
        ctx.restore();
      });
      ctx.restore();
    } else if (g === 'cherry') {
      const x = rx + 2, y = ry - 6;
      ctx.save();
      ctx.strokeStyle = '#7a4a26';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 10);
      ctx.quadraticCurveTo(x + 10, y - 34, x + 26, y - 30);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#d61f3c';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x - 4, y - 4, 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fill();
      ctx.restore();
    } else if (g === 'olive') {
      const x = rx + 2, y = ry - 10;
      ctx.save();
      ctx.strokeStyle = '#d8c8a8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-34, ry + 8);
      ctx.lineTo(x + 30, y - 28);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x, y, 13, 10, -0.6, 0, Math.PI * 2);
      ctx.fillStyle = '#8fa832';
      ctx.fill();
      ctx.strokeStyle = '#5c6e1e';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + 1, y - 1, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#d64541';
      ctx.fill();
      ctx.restore();
    } else if (g === 'salt' || g === 'sugar') {
      ctx.save();
      const color = g === 'salt' ? 'rgba(244,248,252,0.95)' : 'rgba(255,208,228,0.95)';
      const n = 46;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        // 前侧更密：只取下半圈（面向观众）
        if (Math.sin(a) < -0.15) continue;
        const jx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const jy = (Math.sin(i * 78.233) * 12543.123) % 1;
        const x = Math.cos(a) * (geo.rimHalfW + 1) + jx * 3;
        const y = geo.rimY + Math.sin(a) * geo.rimRy + jy * 4 - 1;
        ctx.beginPath();
        ctx.arc(x, y, 1.3 + Math.abs(jx) * 1.8, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
      // 杯口糖/盐霜
      ctx.beginPath();
      ctx.ellipse(0, geo.rimY, geo.rimHalfW + 2, geo.rimRy + 1, 0, 0, Math.PI * 2);
      ctx.strokeStyle = g === 'salt' ? 'rgba(244,248,252,0.55)' : 'rgba(255,208,228,0.55)';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.restore();
    }
  };

  BarRenderer.prototype._drawStream = function (ctx, geo, cocktail, surfaceY, now) {
    const model = this.model;
    if (!model || !model.streamColor) return;

    const color = model.streamColor;
    const mouthX = -geo.rimHalfW + 4;
    const mouthY = geo.rimY - 10;
    const pourX = -4;
    const pourY = (cocktail && cocktail.ok && this.displayFrac > 0.004) ? surfaceY : geo.innerBottomY - 2;

    // 酒瓶（倾斜）
    ctx.save();
    ctx.translate(mouthX - 88, mouthY + 6);
    ctx.rotate(1.42);
    roundRectPath(ctx, -19, -52, 38, 88, 7);
    ctx.fillStyle = 'rgba(30,52,44,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,230,210,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = mix.rgbToCss(color, 0.9);
    roundRectPath(ctx, -12, -30, 24, 48, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(30,52,44,0.95)';
    ctx.fillRect(-7, -86, 14, 38);
    ctx.fillStyle = '#c9a45c';
    ctx.fillRect(-8.5, -94, 17, 9);
    ctx.restore();

    // 液流
    ctx.save();
    ctx.lineCap = 'round';
    const g = ctx.createLinearGradient(mouthX, mouthY, pourX, pourY);
    g.addColorStop(0, mix.rgbToCss(mix.shade(color, 0.15), 0.95));
    g.addColorStop(1, mix.rgbToCss(color, 0.95));
    ctx.strokeStyle = g;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(mouthX, mouthY);
    ctx.bezierCurveTo(mouthX + 34, mouthY - 2, pourX - 8, pourY - 44, pourX, pourY);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mouthX + 6, mouthY + 1);
    ctx.bezierCurveTo(mouthX + 32, mouthY - 1, pourX - 6, pourY - 44, pourX, pourY);
    ctx.stroke();

    // 落点涟漪
    if (cocktail && cocktail.ok && this.displayFrac > 0.004) {
      for (let i = 0; i < 2; i++) {
        const phase = ((now / 520) + i * 0.5) % 1;
        const rx = 5 + phase * 20;
        ctx.beginPath();
        ctx.ellipse(pourX, pourY, rx, rx * 0.3, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - phase)).toFixed(3) + ')';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  BarRenderer.prototype._drawSpoon = function (ctx, geo, p, now) {
    const angle = p * Math.PI * 7;
    const sway = Math.sin(angle) * 16;
    const topY = geo.rimY - 34;
    const bottomY = geo.innerBottomY - 18;
    ctx.save();
    ctx.strokeStyle = 'rgba(224,234,246,0.9)';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sway * 0.35, topY);
    ctx.quadraticCurveTo(sway * 1.1, (topY + bottomY) / 2, sway, bottomY);
    ctx.stroke();
    // 勺头
    ctx.beginPath();
    ctx.ellipse(sway, bottomY, 6, 9, 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(224,234,246,0.9)';
    ctx.fill();
    // 漩涡水纹
    for (let i = 0; i < 2; i++) {
      const a = angle + i * Math.PI;
      ctx.beginPath();
      ctx.ellipse(sway * 0.5, geo.innerBottomY - 26 - i * 14, 22 + i * 6, 5, 0, a, a + Math.PI * 1.1);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  };

  BarRenderer.prototype._drawShakeLines = function (ctx, cx, cy, scale, p) {
    ctx.save();
    ctx.translate(cx, cy - 120 * scale);
    ctx.strokeStyle = 'rgba(255,220,160,' + (0.4 * (1 - p)).toFixed(3) + ')';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    const r = 120 * scale;
    for (let i = 0; i < 3; i++) {
      const start = -1.9 + i * 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + i * 10, start, start + 0.55);
      ctx.stroke();
    }
    ctx.restore();
  };

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  CS.render = {
    BarRenderer: BarRenderer,
    GEOMETRY: GEOMETRY
  };
})(window);
