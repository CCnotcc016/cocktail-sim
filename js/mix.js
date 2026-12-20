/* 调酒模拟器 - 混合计算 / 评分 / 风味分析（纯函数，无 DOM 依赖） */
(function (global) {
  'use strict';

  const CS = global.CS;
  const WATER_COLOR = [226, 240, 248];
  const FLAVOR_KEYS = ['sweet', 'sour', 'bitter', 'fizzy', 'fruity'];

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function round(v, digits) {
    const p = Math.pow(10, digits == null ? 1 : digits);
    return Math.round(v * p) / p;
  }
  function fmt(v) {
    return Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1);
  }

  function rgbToCss(rgb, alpha) {
    return 'rgba(' + Math.round(rgb[0]) + ',' + Math.round(rgb[1]) + ',' + Math.round(rgb[2]) + ',' + (alpha == null ? 1 : alpha) + ')';
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (c) {
      return clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0');
    }).join('');
  }
  function mixColor(a, b, t) {
    return [0, 1, 2].map(function (i) { return a[i] + (b[i] - a[i]) * t; });
  }
  function shade(rgb, amount) {
    // amount > 0 变亮（向白），< 0 变暗（向黑）
    const target = amount > 0 ? [255, 255, 255] : [0, 0, 0];
    return mixColor(rgb, target, Math.abs(amount));
  }

  /**
   * 根据当前调酒状态计算成品属性
   * opts: { glassId, pours: [{id, ml}], method, ice, garnish }
   */
  function computeCocktail(opts) {
    opts = opts || {};
    const glass = CS.GLASS_BY_ID[opts.glassId] || CS.GLASS_LIST[0];
    const method = CS.METHOD_BY_ID[opts.method] || CS.METHOD_BY_ID.build;
    const ice = !!opts.ice;
    const garnish = CS.GARNISH_BY_ID[opts.garnish] ? opts.garnish : 'none';

    const pours = (opts.pours || [])
      .filter(function (p) { return p && p.ml > 0.01 && CS.INGREDIENT_BY_ID[p.id]; })
      .map(function (p) { return { id: p.id, ml: p.ml }; });

    const volume = pours.reduce(function (s, p) { return s + p.ml; }, 0);

    let dilutionRate;
    if (method.id === 'build') dilutionRate = ice ? 0.05 : 0;
    else dilutionRate = method.dilution;
    const dilutionMl = volume * dilutionRate;
    const dilutedVolume = volume + dilutionMl;

    let alcoholMl = 0;
    pours.forEach(function (p) {
      alcoholMl += p.ml * CS.INGREDIENT_BY_ID[p.id].abv / 100;
    });
    const abv = dilutedVolume > 0 ? alcoholMl / dilutedVolume * 100 : 0;

    // 颜色：按 ml 加权混合，再与融水混合
    let color = [0, 0, 0];
    if (dilutedVolume > 0 && volume > 0) {
      let r = 0, g = 0, b = 0;
      pours.forEach(function (p) {
        const c = CS.INGREDIENT_BY_ID[p.id].color;
        r += c[0] * p.ml; g += c[1] * p.ml; b += c[2] * p.ml;
      });
      r = r / volume; g = g / volume; b = b / volume;
      const waterRatio = dilutionMl / dilutedVolume;
      color = [
        r + (WATER_COLOR[0] - r) * waterRatio,
        g + (WATER_COLOR[1] - g) * waterRatio,
        b + (WATER_COLOR[2] - b) * waterRatio
      ];
    } else {
      color = WATER_COLOR.slice();
    }
    color = color.map(function (c) { return Math.round(clamp(c, 0, 255)); });

    // 风味向量（0~100），按含融水的总体积稀释
    const flavor = {};
    FLAVOR_KEYS.forEach(function (key) {
      let sum = 0;
      pours.forEach(function (p) {
        const f = CS.INGREDIENT_BY_ID[p.id].flavor;
        sum += p.ml * (f && f[key] ? f[key] : 0);
      });
      flavor[key] = dilutedVolume > 0 ? round(clamp(sum / dilutedVolume * 100, 0, 100), 1) : 0;
    });
    flavor.strong = round(clamp(abv / 40 * 100, 0, 100), 1);

    // 分层：仅直调且存在高密度沉底原料（如红石榴糖浆）时
    let layers = null;
    if (method.id === 'build' && pours.length >= 2 && volume > 0) {
      let hasSinker = false;
      let hasLight = false;
      pours.forEach(function (p) {
        const d = CS.INGREDIENT_BY_ID[p.id].density;
        if (d >= 1.13 && p.ml >= 5) hasSinker = true;
        if (d <= 1.01) hasLight = true;
      });
      if (hasSinker && hasLight) {
        const sorted = pours.slice().sort(function (a, b) {
          return CS.INGREDIENT_BY_ID[b.id].density - CS.INGREDIENT_BY_ID[a.id].density;
        });
        const groups = [];
        sorted.forEach(function (p) {
          const ing = CS.INGREDIENT_BY_ID[p.id];
          const last = groups[groups.length - 1];
          if (last && Math.abs(last.density - ing.density) < 0.05) {
            last.ml += p.ml;
            last.r += ing.color[0] * p.ml;
            last.g += ing.color[1] * p.ml;
            last.b += ing.color[2] * p.ml;
          } else {
            groups.push({
              density: ing.density, ml: p.ml,
              r: ing.color[0] * p.ml, g: ing.color[1] * p.ml, b: ing.color[2] * p.ml
            });
          }
        });
        layers = groups.map(function (g) {
          return {
            color: [Math.round(g.r / g.ml), Math.round(g.g / g.ml), Math.round(g.b / g.ml)],
            ratio: g.ml / volume
          };
        });
      }
    }

    const overflow = volume > glass.capacity + 0.5;

    return {
      glassId: glass.id,
      methodId: method.id,
      ice: ice,
      garnish: garnish,
      pours: pours,
      volume: round(volume, 1),
      dilutionMl: round(dilutionMl, 1),
      dilutedVolume: round(dilutedVolume, 1),
      capacity: glass.capacity,
      abv: round(abv, 1),
      color: color,
      colorCss: rgbToCss(color, 1),
      colorHex: rgbToHex(color),
      layers: layers,
      flavor: flavor,
      overflow: overflow,
      ok: volume > 0
    };
  }

  function gradeFromScore(score) {
    const passed = score >= 60;
    let stars = 0;
    if (passed) {
      if (score >= 95) stars = 5;
      else if (score >= 85) stars = 4;
      else if (score >= 75) stars = 3;
      else stars = 2;
    }
    return { passed: passed, stars: stars };
  }

  /**
   * 经典配方评分（满分 100）
   */
  function evaluateRecipe(cocktail, recipe) {
    const actual = {};
    cocktail.pours.forEach(function (p) { actual[p.id] = (actual[p.id] || 0) + p.ml; });

    const targetIds = recipe.ingredients.map(function (i) { return i.id; });
    const missing = [];
    const extra = [];

    // 1. 原料匹配 35 分
    let presentCount = 0;
    targetIds.forEach(function (id) {
      if ((actual[id] || 0) > 0.5) presentCount++;
      else missing.push(CS.INGREDIENT_BY_ID[id].name);
    });
    Object.keys(actual).forEach(function (id) {
      if (actual[id] > 0.5 && targetIds.indexOf(id) === -1) extra.push(CS.INGREDIENT_BY_ID[id].name);
    });
    const presenceRatio = targetIds.length ? presentCount / targetIds.length : 0;
    const presenceScore = Math.max(0, round(presenceRatio * 35 - extra.length * 7, 1));
    const presenceNotes = [];
    if (missing.length) presenceNotes.push('缺少原料：' + missing.join('、'));
    if (extra.length) presenceNotes.push('多余原料：' + extra.join('、'));
    if (!presenceNotes.length) presenceNotes.push('原料完全正确');

    // 2. 配比精度 30 分（误差 8% 内满分，之后线性扣分，误差 58% 归零）
    let ratioSum = 0;
    const ratioNotes = [];
    recipe.ingredients.forEach(function (t) {
      const a = actual[t.id] || 0;
      if (a <= 0.5) return;
      const error = Math.abs(a - t.ml) / t.ml;
      let acc;
      if (error <= 0.08) acc = 1;
      else acc = clamp(1 - (error - 0.08) / 0.5, 0, 1);
      ratioSum += acc;
      if (error > 0.2) {
        ratioNotes.push(CS.INGREDIENT_BY_ID[t.id].name + '：' + fmt(a) + 'ml（目标 ' + t.ml + 'ml）');
      }
    });
    const ratioAvg = recipe.ingredients.length ? ratioSum / recipe.ingredients.length : 0;
    const ratioScore = round(ratioAvg * 30, 1);
    if (!ratioNotes.length && ratioAvg > 0) ratioNotes.push('倒酒量很精准');
    if (ratioAvg === 0) ratioNotes.push('还没有倒入目标原料');

    const breakdown = [
      { key: 'presence', label: '原料匹配', score: presenceScore, max: 35, notes: presenceNotes },
      { key: 'ratio', label: '配比精度', score: ratioScore, max: 30, notes: ratioNotes }
    ];

    // 3. 技法 15 分
    const methodOk = cocktail.methodId === recipe.method;
    breakdown.push({
      key: 'method', label: '调酒技法', score: methodOk ? 15 : 0, max: 15,
      notes: [methodOk ? '技法正确' : '应使用「' + CS.METHOD_BY_ID[recipe.method].name + '」']
    });

    // 4. 杯型 10 分
    const glassOk = cocktail.glassId === recipe.glass;
    breakdown.push({
      key: 'glass', label: '杯型', score: glassOk ? 10 : 0, max: 10,
      notes: [glassOk ? '杯型正确' : '应使用「' + CS.GLASS_BY_ID[recipe.glass].name + '」']
    });

    // 5. 冰块 5 分
    const iceOk = cocktail.ice === recipe.ice;
    breakdown.push({
      key: 'ice', label: '冰块', score: iceOk ? 5 : 0, max: 5,
      notes: [iceOk ? '冰块正确' : (recipe.ice ? '这杯需要加冰' : '这杯不要加冰')]
    });

    // 6. 装饰 5 分
    const garnishOk = cocktail.garnish === recipe.garnish;
    breakdown.push({
      key: 'garnish', label: '装饰', score: garnishOk ? 5 : 0, max: 5,
      notes: [garnishOk ? '装饰正确' : '应使用「' + CS.GARNISH_BY_ID[recipe.garnish].name + '」']
    });

    const rawScore = breakdown.reduce(function (s, b) { return s + b.score; }, 0);
    const score = cocktail.volume > 0 ? round(rawScore, 0) : 0;
    const grade = gradeFromScore(score);

    return {
      type: 'recipe',
      recipeId: recipe.id,
      score: score,
      stars: grade.stars,
      passed: grade.passed,
      breakdown: breakdown
    };
  }

  /**
   * 模糊需求（vibe）订单评分：按风味/酒精度/容量区间打分
   */
  function evaluateVibe(cocktail, order) {
    const criteria = order.criteria || [];
    const weight = criteria.length ? 100 / criteria.length : 0;
    let accSum = 0;

    const breakdown = criteria.map(function (c) {
      let actual;
      if (c.key === 'abv') actual = cocktail.abv;
      else if (c.key === 'volume') actual = cocktail.volume;
      else actual = cocktail.flavor[c.key] || 0;

      const inRange = actual >= c.min && actual <= c.max;
      let acc = 1;
      if (!inRange) {
        const dist = actual < c.min ? c.min - actual : actual - c.max;
        const span = Math.max(c.max - c.min, 15);
        acc = clamp(1 - dist / (span * 1.2), 0, 1);
      }
      if (cocktail.volume <= 0) acc = 0;
      accSum += acc;
      const unit = c.unit || '';
      const state = inRange ? '达标' : (actual < c.min ? '偏低' : '偏高');
      return {
        key: c.key,
        label: c.label,
        score: round(acc * weight, 1),
        max: round(weight, 1),
        ratio: acc,
        notes: [state + '：当前 ' + fmt(actual) + unit + '，要求 ' + c.min + '~' + c.max + unit]
      };
    });

    const score = cocktail.volume > 0 ? round(round(accSum / criteria.length * 100, 1), 0) : 0;
    const grade = gradeFromScore(score);

    return {
      type: 'vibe',
      orderId: order.id,
      score: score,
      stars: grade.stars,
      passed: grade.passed,
      breakdown: breakdown
    };
  }

  /**
   * 自由创作：生成风味报告与命名建议
   */
  function describeCocktail(cocktail) {
    if (!cocktail || !cocktail.ok) {
      return {
        name: '空杯子',
        tags: [],
        strengthLabel: '—',
        summary: '先往杯子里倒点什么吧。',
        colorHex: '#e8f0f8'
      };
    }

    const f = cocktail.flavor;
    const abv = cocktail.abv;
    let strengthLabel;
    if (abv < 0.5) strengthLabel = '无酒精';
    else if (abv < 8) strengthLabel = '低度';
    else if (abv < 16) strengthLabel = '中度';
    else if (abv < 25) strengthLabel = '偏高';
    else strengthLabel = '烈性';

    const shortLong = cocktail.volume < 120 ? '短饮' : '长饮';

    const tags = [];
    if (f.sour >= 50) tags.push('清爽酸香');
    if (f.fizzy >= 45) tags.push('气泡十足');
    if (f.fruity >= 55) tags.push('果香浓郁');
    if (f.sweet >= 60) tags.push('甜蜜顺口');
    if (f.bitter >= 40) tags.push('微苦回甘');
    if (f.strong >= 75 && f.sweet < 30) tags.push('干烈有劲');
    if (!tags.length) tags.push('柔和易饮');

    const tagText = tags.slice(0, 2).join('·');
    const name = tagText + '的' + strengthLabel + shortLong;

    const parts = [];
    if (f.sweet >= 60) parts.push('甜感突出');
    else if (f.sweet >= 30) parts.push('甜度适中');
    else parts.push('甜度克制');
    if (f.sour >= 50) parts.push('酸味明亮');
    else if (f.sour >= 20) parts.push('微酸开胃');
    if (f.bitter >= 35) parts.push('带有明显苦韵');
    else if (f.bitter >= 15) parts.push('尾韵微苦');
    if (f.fizzy >= 40) parts.push('气泡活跃');
    else if (f.fizzy >= 15) parts.push('有轻微气泡感');
    if (f.fruity >= 50) parts.push('果香饱满');
    else if (f.fruity >= 20) parts.push('透着淡淡果香');
    if (layersText(cocktail)) parts.push('呈现漂亮的分层色泽');

    const summary = '这杯' + shortLong + '酒精度约 ' + abv.toFixed(1) + '%，' + parts.join('，') + '。';

    return {
      name: name,
      tags: tags.slice(0, 4),
      strengthLabel: strengthLabel,
      shortLong: shortLong,
      summary: summary,
      colorHex: cocktail.colorHex
    };
  }

  function layersText(cocktail) {
    return !!(cocktail.layers && cocktail.layers.length > 1);
  }

  function computeTip(baseReward, score, comboBefore) {
    if (score < 60) return 0;
    const comboMult = 1 + Math.min(comboBefore || 0, 10) * 0.1;
    return Math.round(baseReward * (score / 100) * comboMult);
  }

  CS.mix = {
    FLAVOR_KEYS: FLAVOR_KEYS,
    computeCocktail: computeCocktail,
    evaluateRecipe: evaluateRecipe,
    evaluateVibe: evaluateVibe,
    describeCocktail: describeCocktail,
    computeTip: computeTip,
    gradeFromScore: gradeFromScore,
    rgbToCss: rgbToCss,
    rgbToHex: rgbToHex,
    mixColor: mixColor,
    shade: shade,
    formatMl: fmt
  };
})(window);
