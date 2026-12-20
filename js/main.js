/* 调酒模拟器 - 主逻辑：状态机 / 订单挑战 / 自由创作 / 弹窗 / 渲染同步 */
(function (global) {
  'use strict';

  const CS = global.CS;
  const mix = CS.mix;
  const ui = CS.ui;
  const el = ui.el;

  const POUR_RATE = 60;        // 按住倒酒：ml/秒
  const HOLD_REFRESH_MS = 80;  // 按住倒酒时界面刷新间隔

  const FLAVOR_ROWS = [
    { key: 'sweet', label: '甜度', cls: 'sweet' },
    { key: 'sour', label: '酸度', cls: 'sour' },
    { key: 'bitter', label: '苦度', cls: 'bitter' },
    { key: 'fizzy', label: '气泡', cls: 'fizzy' },
    { key: 'fruity', label: '果香', cls: 'fruity' },
    { key: 'strong', label: '烈度', cls: 'strong' }
  ];

  const state = {
    mode: 'order',
    save: null,
    drink: null,
    selectedIngredientId: null,
    category: 'all',
    holding: false,
    holdIngredientId: null,
    holdAccum: 0,
    holdLast: 0,
    holdRaf: null,
    lastHoldRefresh: 0,
    flash: null,
    busy: false,
    leftBuilt: null,
    sbRefs: null,
    orderLiveRefs: null,
    dom: {},
    renderer: null
  };

  let lastToastAt = 0;
  let lastToastMsg = '';

  /* ================= 工具函数 ================= */

  function defaultDrink() {
    return { glassId: 'highball', pours: [], method: 'build', ice: false, garnish: 'none' };
  }

  function cloneDrink(d) {
    d = d || {};
    return {
      glassId: CS.GLASS_BY_ID[d.glassId] ? d.glassId : 'highball',
      pours: Array.isArray(d.pours)
        ? d.pours.filter(function (p) { return p && CS.INGREDIENT_BY_ID[p.id] && p.ml > 0.05; })
          .map(function (p) { return { id: p.id, ml: Number(p.ml) || 0 }; })
        : [],
      method: CS.METHOD_BY_ID[d.method] ? d.method : 'build',
      ice: !!d.ice,
      garnish: CS.GARNISH_BY_ID[d.garnish] ? d.garnish : 'none'
    };
  }

  function currentCocktail() {
    return mix.computeCocktail(state.drink);
  }

  function activeOrder() {
    return CS.ORDER_LIST[state.save.currentOrderIndex] || CS.ORDER_LIST[0];
  }

  function orderDisplayTitle(order) {
    if (!order) return '';
    if (order.type === 'recipe') {
      const r = CS.RECIPE_BY_ID[order.recipeId];
      return r ? r.name : '经典配方';
    }
    return order.title || '风味特调';
  }

  function totalPoured() {
    return state.drink.pours.reduce(function (s, p) { return s + p.ml; }, 0);
  }

  function persist() {
    CS.storage.save(state.save);
  }

  function toastOnce(msg, type) {
    const now = performance.now();
    if (msg === lastToastMsg && now - lastToastAt < 1500) return;
    lastToastAt = now;
    lastToastMsg = msg;
    ui.toast(msg, type);
  }

  function formatTime(ts) {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function round1(v) { return Math.round(v * 10) / 10; }

  /* ================= 初始化 ================= */

  function cacheDom() {
    const dom = state.dom;
    dom.canvas = document.getElementById('bar-canvas');
    dom.statCoins = document.getElementById('stat-coins');
    dom.statCombo = document.getElementById('stat-combo');
    dom.statServed = document.getElementById('stat-served');
    dom.modeSwitch = document.getElementById('mode-switch');
    dom.btnRecipes = document.getElementById('btn-recipes');
    dom.btnReset = document.getElementById('btn-reset');
    dom.leftPanel = document.getElementById('left-panel');
    dom.glassPicker = document.getElementById('glass-picker');
    dom.hudVolume = document.getElementById('hud-volume');
    dom.hudAbv = document.getElementById('hud-abv');
    dom.hudStatus = document.getElementById('hud-status');
    dom.methodRow = document.getElementById('method-row');
    dom.btnIce = document.getElementById('btn-ice');
    dom.garnishRow = document.getElementById('garnish-row');
    dom.btnClear = document.getElementById('btn-clear');
    dom.btnServe = document.getElementById('btn-serve');
    dom.categoryTabs = document.getElementById('category-tabs');
    dom.ingredientGrid = document.getElementById('ingredient-grid');
    dom.ingredientCount = document.getElementById('ingredient-count');
    dom.pourSelected = document.getElementById('pour-selected');
    dom.quickRow = document.getElementById('quick-pour-row');
    dom.btnHoldPour = document.getElementById('btn-hold-pour');
    dom.trayTotal = document.getElementById('tray-total');
    dom.tray = document.getElementById('tray');
  }

  function bindEvents() {
    const dom = state.dom;

    dom.modeSwitch.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      setMode(btn.dataset.mode);
    });

    dom.btnRecipes.addEventListener('click', function () {
      if (state.busy) return;
      openRecipeBook();
    });

    dom.btnReset.addEventListener('click', function () {
      if (state.busy) return;
      resetAll();
    });

    dom.btnIce.addEventListener('click', function () {
      if (state.busy) return;
      stopHold();
      state.drink.ice = !state.drink.ice;
      renderIceButton();
      refreshLive();
    });

    dom.btnClear.addEventListener('click', function () {
      if (state.busy) return;
      clearPours(true);
    });

    dom.btnServe.addEventListener('click', function () {
      serve();
    });

    dom.quickRow.addEventListener('click', function (e) {
      const btn = e.target.closest('.quick-btn');
      if (!btn || btn.disabled) return;
      quickPour(Number(btn.dataset.ml));
    });

    dom.btnHoldPour.addEventListener('pointerdown', startHold);
    global.addEventListener('pointerup', stopHold);
    global.addEventListener('pointercancel', stopHold);
    global.addEventListener('blur', stopHold);

    dom.btnHoldPour.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    dom.categoryTabs.addEventListener('click', function (e) {
      const tab = e.target.closest('.category-tab');
      if (!tab || state.busy) return;
      state.category = tab.dataset.cat;
      renderCategoryTabs();
      buildIngredientGrid();
      refreshLive();
    });

    dom.ingredientGrid.addEventListener('click', function (e) {
      const card = e.target.closest('.ing-card');
      if (!card || state.busy) return;
      selectIngredient(card.dataset.id);
    });

    dom.glassPicker.addEventListener('click', function (e) {
      const btn = e.target.closest('.glass-btn');
      if (!btn || state.busy) return;
      changeGlass(btn.dataset.id);
    });

    dom.methodRow.addEventListener('click', function (e) {
      const chip = e.target.closest('.chip');
      if (!chip || chip.disabled || state.busy) return;
      stopHold();
      state.drink.method = chip.dataset.method;
      renderMethodRow();
      refreshLive();
    });

    dom.garnishRow.addEventListener('click', function (e) {
      const chip = e.target.closest('.chip');
      if (!chip || chip.disabled || state.busy) return;
      stopHold();
      state.drink.garnish = chip.dataset.garnish;
      renderGarnishRow();
      refreshLive();
    });

    dom.tray.addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-action]');
      if (!btn || state.busy) return;
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      if (action === 'minus') adjustPour(id, -15);
      else if (action === 'plus') adjustPour(id, 15);
      else if (action === 'remove') removePour(id);
    });

    global.addEventListener('beforeunload', persist);
  }

  /* ================= 倒酒逻辑 ================= */

  function selectIngredient(id) {
    if (!CS.INGREDIENT_BY_ID[id]) return;
    if (state.selectedIngredientId === id) state.selectedIngredientId = null;
    else state.selectedIngredientId = id;
    updateIngredientStates(currentCocktail());
    renderPourSelected();
  }

  function quickPour(ml) {
    if (state.busy) return;
    const id = state.selectedIngredientId;
    if (!id) {
      ui.toast('先在酒柜里点选一种原料', 'warn');
      return;
    }
    const added = addPour(id, ml, false);
    if (added > 0) {
      state.flash = { ingredientId: id, until: performance.now() + 380 };
    }
  }

  /**
   * 向酒杯加入 ml 毫升原料，自动按杯容量截断。
   * 返回实际加入量。
   */
  function addPour(id, ml, silent) {
    const ing = CS.INGREDIENT_BY_ID[id];
    if (!ing || !(ml > 0)) return 0;
    const glass = CS.GLASS_BY_ID[state.drink.glassId];
    const room = glass.capacity - totalPoured();
    if (room <= 0.05) {
      toastOnce('杯子已经满了，请先出杯或清空酒杯', 'warn');
      stopHold();
      return 0;
    }
    let add = ml;
    let clamped = false;
    if (add > room) {
      add = room;
      clamped = true;
    }
    add = round1(add);
    if (add <= 0.05) {
      stopHold();
      return 0;
    }
    const existing = state.drink.pours.find(function (p) { return p.id === id; });
    if (existing) existing.ml = round1(existing.ml + add);
    else state.drink.pours.push({ id: id, ml: add });
    if (clamped) {
      toastOnce('已达杯容量上限 ' + glass.capacity + ' ml', 'warn');
    }
    if (!silent) refreshLive();
    return add;
  }

  function adjustPour(id, delta) {
    const p = state.drink.pours.find(function (x) { return x.id === id; });
    if (!p) return;
    if (delta > 0) {
      quickPourTo(id, delta);
      return;
    }
    p.ml = round1(p.ml + delta);
    if (p.ml <= 0.05) removePour(id);
    else refreshLive();
  }

  function quickPourTo(id, ml) {
    const added = addPour(id, ml, false);
    if (added > 0) state.flash = { ingredientId: id, until: performance.now() + 380 };
  }

  function removePour(id) {
    stopHold();
    state.drink.pours = state.drink.pours.filter(function (p) { return p.id !== id; });
    refreshLive();
  }

  function clearPours(showMsg) {
    stopHold();
    if (!state.drink.pours.length) {
      if (showMsg) ui.toast('酒杯已经是空的了', 'warn');
      return;
    }
    state.drink.pours = [];
    state.flash = null;
    refreshLive();
    if (showMsg) ui.toast('已清空酒杯', 'success');
  }

  function startHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (state.busy || state.holding) return;
    const id = state.selectedIngredientId;
    if (!id) {
      ui.toast('先在酒柜里点选一种原料，再按住倒酒', 'warn');
      return;
    }
    const glass = CS.GLASS_BY_ID[state.drink.glassId];
    if (totalPoured() >= glass.capacity - 0.05) {
      ui.toast('杯子已经满了，请先出杯或清空酒杯', 'warn');
      return;
    }
    state.holding = true;
    state.holdIngredientId = id;
    state.holdAccum = 0;
    state.holdLast = performance.now();
    state.lastHoldRefresh = 0;
    state.flash = null;
    state.dom.btnHoldPour.classList.add('pouring');
    state.dom.btnHoldPour.textContent = '🍶 倒酒中…';
    renderHud(currentCocktail());
    state.holdRaf = global.requestAnimationFrame(holdTick);
  }

  function holdTick(now) {
    if (!state.holding) return;
    const dt = Math.min(0.1, (now - state.holdLast) / 1000);
    state.holdLast = now;
    state.holdAccum += POUR_RATE * dt;
    if (state.holdAccum >= 1) {
      const chunk = Math.floor(state.holdAccum);
      state.holdAccum -= chunk;
      const added = addPour(state.holdIngredientId, chunk, true);
      if (added <= 0) return; // addPour 内部已调用 stopHold
    }
    if (now - state.lastHoldRefresh >= HOLD_REFRESH_MS) {
      state.lastHoldRefresh = now;
      refreshLive();
    }
    if (state.holding) {
      state.holdRaf = global.requestAnimationFrame(holdTick);
    }
  }

  function stopHold() {
    if (!state.holding) return;
    state.holding = false;
    state.holdIngredientId = null;
    if (state.holdRaf) {
      global.cancelAnimationFrame(state.holdRaf);
      state.holdRaf = null;
    }
    if (state.dom.btnHoldPour) {
      state.dom.btnHoldPour.classList.remove('pouring');
      state.dom.btnHoldPour.textContent = '🍶 按住倒酒';
    }
    refreshLive();
  }

  /* ================= 状态修改 ================= */

  function changeGlass(id) {
    if (!CS.GLASS_BY_ID[id] || state.drink.glassId === id) return;
    stopHold();
    state.drink.glassId = id;
    renderGlassPicker();
    refreshLive();
    const cocktail = currentCocktail();
    if (cocktail.overflow) {
      ui.toast('酒液超过了「' + CS.GLASS_BY_ID[id].name + '」的容量，请减少用量', 'warn');
    }
  }

  function setMode(mode) {
    if (state.busy || (mode !== 'order' && mode !== 'sandbox') || state.mode === mode) return;
    stopHold();
    state.mode = mode;
    state.leftBuilt = null;
    state.orderLiveRefs = null;
    state.sbRefs = null;
    state.flash = null;
    refreshAll();
  }

  function goToOrder(index) {
    if (state.busy) return;
    const save = state.save;
    if (index < 0 || index >= CS.ORDER_LIST.length) return;
    if (index > save.maxUnlockedOrder) {
      ui.toast('先完成当前订单，才能解锁后面的顾客哦', 'warn');
      return;
    }
    if (index === save.currentOrderIndex) return;
    stopHold();
    save.currentOrderIndex = index;
    persist();
    clearPours(false);
    refreshAll();
  }

  function resetAll() {
    ui.confirmDialog({
      title: '重置存档',
      message: '将清空金币、连击、订单进度与「我的作品」，且无法恢复。确定要重置吗？',
      confirmText: '确认重置',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      stopHold();
      state.save = CS.storage.reset();
      state.mode = 'order';
      state.drink = defaultDrink();
      state.selectedIngredientId = null;
      state.category = 'all';
      state.leftBuilt = null;
      state.sbRefs = null;
      state.orderLiveRefs = null;
      CS.storage.save(state.save);
      refreshAll();
      ui.toast('存档已重置，从头开始吧！', 'success');
    });
  }

  /* ================= 渲染：顶栏 / 舞台 ================= */

  function renderStats() {
    state.dom.statCoins.textContent = state.save.coins;
    state.dom.statCombo.textContent = state.save.combo;
    state.dom.statServed.textContent = state.save.totalServed;
  }

  function syncModeSwitch() {
    const buttons = state.dom.modeSwitch.querySelectorAll('button[data-mode]');
    Array.prototype.forEach.call(buttons, function (b) {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
  }

  function renderGlassPicker() {
    const wrap = ui.clear(state.dom.glassPicker);
    CS.GLASS_LIST.forEach(function (g) {
      wrap.appendChild(el('button', {
        type: 'button',
        className: 'glass-btn' + (state.drink.glassId === g.id ? ' active' : ''),
        dataset: { id: g.id },
        title: g.desc,
        disabled: state.busy
      }, [
        el('span', { className: 'glass-emoji', text: g.emoji }),
        el('span', {}, [g.name + ' ', el('small', { text: g.capacity + 'ml' })])
      ]));
    });
  }

  function renderMethodRow() {
    const wrap = ui.clear(state.dom.methodRow);
    CS.METHOD_LIST.forEach(function (m) {
      wrap.appendChild(el('button', {
        type: 'button',
        className: 'chip' + (state.drink.method === m.id ? ' active' : ''),
        dataset: { method: m.id },
        title: m.desc,
        text: m.emoji + ' ' + m.name,
        disabled: state.busy
      }));
    });
  }

  function renderIceButton() {
    const btn = state.dom.btnIce;
    const on = state.drink.ice;
    btn.classList.toggle('active', on);
    btn.classList.toggle('ice-chip', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = on ? '🧊 已加冰' : '🧊 加冰';
    btn.disabled = state.busy;
  }

  function renderGarnishRow() {
    const wrap = ui.clear(state.dom.garnishRow);
    CS.GARNISH_LIST.forEach(function (g) {
      const label = g.id === 'none' ? '无装饰' : g.emoji + ' ' + g.name;
      wrap.appendChild(el('button', {
        type: 'button',
        className: 'chip' + (state.drink.garnish === g.id ? ' active' : ''),
        dataset: { garnish: g.id },
        text: label,
        disabled: state.busy
      }));
    });
  }

  function renderCategoryTabs() {
    const wrap = ui.clear(state.dom.categoryTabs);
    CS.CATEGORY_LIST.forEach(function (c) {
      wrap.appendChild(el('button', {
        type: 'button',
        className: 'category-tab' + (state.category === c.id ? ' active' : ''),
        dataset: { cat: c.id },
        text: c.name
      }));
    });
  }

  function buildIngredientGrid() {
    const wrap = ui.clear(state.dom.ingredientGrid);
    const list = CS.INGREDIENT_LIST.filter(function (i) {
      return state.category === 'all' || i.category === state.category;
    });
    state.dom.ingredientCount.textContent = '共 ' + CS.INGREDIENT_LIST.length + ' 种';
    list.forEach(function (ing) {
      wrap.appendChild(el('button', {
        type: 'button',
        className: 'ing-card',
        dataset: { id: ing.id },
        title: ing.desc,
        disabled: state.busy
      }, [
        el('span', { className: 'ing-top' }, [
          el('span', { className: 'ing-dot', style: { background: mix.rgbToCss(ing.color) } }),
          el('span', { className: 'ing-name', text: ing.name })
        ]),
        el('span', { className: 'ing-sub' }, [
          el('span', { className: 'ing-abv', text: ing.abv + '%' }),
          ' · ' + ing.desc
        ])
      ]));
    });
  }

  function updateIngredientStates() {
    const poured = {};
    state.drink.pours.forEach(function (p) { poured[p.id] = (poured[p.id] || 0) + p.ml; });
    Array.prototype.forEach.call(state.dom.ingredientGrid.children, function (card) {
      const id = card.dataset.id;
      card.classList.toggle('selected', state.selectedIngredientId === id);
      card.classList.toggle('has-pour', (poured[id] || 0) > 0.05);
    });
  }

  function renderPourSelected() {
    const node = state.dom.pourSelected;
    const ing = state.selectedIngredientId ? CS.INGREDIENT_BY_ID[state.selectedIngredientId] : null;
    if (ing) {
      node.textContent = ing.name + '（' + ing.abv + '% vol）';
      node.classList.remove('none');
    } else {
      node.textContent = '未选择原料，点上方酒柜选择';
      node.classList.add('none');
    }
  }

  function renderTray() {
    const wrap = ui.clear(state.dom.tray);
    const glass = CS.GLASS_BY_ID[state.drink.glassId];
    const total = totalPoured();
    if (!state.drink.pours.length) {
      wrap.appendChild(el('div', {
        className: 'empty-hint',
        style: { whiteSpace: 'pre-line' },
        text: '酒杯还是空的～\n选择原料后点 +15/+30/+45/+60\n或按住「倒酒」连续倒入'
      }));
    } else {
      state.drink.pours.forEach(function (p) {
        const ing = CS.INGREDIENT_BY_ID[p.id];
        wrap.appendChild(el('div', { className: 'tray-item' }, [
          el('span', { className: 'tray-dot', style: { background: mix.rgbToCss(ing.color) } }),
          el('span', { className: 'tray-name', text: ing.name }),
          el('span', { className: 'tray-ml', text: mix.formatMl(p.ml) + ' ml' }),
          el('span', { className: 'tray-btns' }, [
            el('button', { type: 'button', className: 'mini-btn', dataset: { action: 'minus', id: p.id }, title: '减少 15ml', text: '−15', disabled: state.busy }),
            el('button', { type: 'button', className: 'mini-btn', dataset: { action: 'plus', id: p.id }, title: '增加 15ml', text: '+15', disabled: state.busy }),
            el('button', { type: 'button', className: 'mini-btn danger', dataset: { action: 'remove', id: p.id }, title: '移除该原料', text: '✕', disabled: state.busy })
          ])
        ]));
      });
    }
    state.dom.trayTotal.textContent = '共 ' + mix.formatMl(total) + ' ml / ' + glass.capacity + ' ml';
    state.dom.trayTotal.style.color = total > glass.capacity + 0.5 ? '#ffb3b3' : '';
  }

  function renderHud(cocktail) {
    const dom = state.dom;
    dom.hudVolume.textContent = mix.formatMl(cocktail.volume) + ' / ' + cocktail.capacity + ' ml';
    dom.hudVolume.classList.toggle('warn', cocktail.overflow);
    dom.hudAbv.textContent = 'ABV ' + cocktail.abv.toFixed(1) + '%';
    dom.hudAbv.classList.toggle('good', cocktail.ok && cocktail.abv > 0.5);

    let status = '等待调制';
    let good = false;
    if (state.busy) status = '调制中…';
    else if (state.holding) status = '倒酒中…';
    else if (cocktail.ok) {
      const desc = mix.describeCocktail(cocktail);
      status = desc.strengthLabel + (desc.shortLong || '') + ' · ' + (desc.tags[0] || '调制中');
      good = true;
    }
    dom.hudStatus.textContent = status;
    dom.hudStatus.classList.toggle('good', good);
  }

  function updateServeButton() {
    const btn = state.dom.btnServe;
    btn.classList.toggle('sandbox', state.mode === 'sandbox');
    if (!state.busy) {
      btn.textContent = state.mode === 'sandbox' ? '🍸 出杯 · 生成风味报告' : '🍸 出杯';
    }
  }

  function applyBusyState() {
    const selector = '#app .quick-btn, #app #btn-hold-pour, #app #btn-clear, #app #btn-serve, ' +
      '#app .glass-btn, #app .chip, #app .ing-card, #app .tray-btns .mini-btn, ' +
      '#app .mode-switch button, #app .order-nav button, #app .creation-item .mini-btn, ' +
      '#app #btn-reset, #app #btn-recipes';
    const nodes = document.querySelectorAll(selector);
    Array.prototype.forEach.call(nodes, function (n) { n.disabled = state.busy; });
  }

  /* ================= 渲染：左侧订单 / 自由创作 ================= */

  function renderLeft() {
    const panel = state.dom.leftPanel;
    if (state.mode === 'order') {
      ui.clear(panel);
      panel.appendChild(buildOrderPanel());
      state.leftBuilt = 'order';
      state.sbRefs = null;
      updateOrderLive(currentCocktail());
    } else {
      if (state.leftBuilt !== 'sandbox' || !state.sbRefs) {
        ui.clear(panel);
        buildSandboxPanel(panel);
        state.leftBuilt = 'sandbox';
        state.orderLiveRefs = null;
      }
      updateSandboxLive(currentCocktail());
      renderCreations();
    }
  }

  function buildOrderPanel() {
    const save = state.save;
    const orders = CS.ORDER_LIST;
    const idx = save.currentOrderIndex;
    const order = orders[idx];
    const wrap = el('div', { className: 'order-card' });

    wrap.appendChild(el('div', { className: 'order-top' }, [
      el('span', { className: 'order-step', text: '订单 ' + (idx + 1) + ' / ' + orders.length + ' · 已解锁 ' + (save.maxUnlockedOrder + 1) }),
      el('span', { className: 'order-type-tag ' + order.type, text: order.type === 'recipe' ? '经典配方' : '风味特调' })
    ]));

    wrap.appendChild(el('div', { className: 'order-customer' }, [
      el('div', { className: 'avatar', text: order.customer.avatar }),
      el('div', { className: 'order-customer-info' }, [
        el('div', { className: 'customer-name', text: order.customer.name }),
        el('div', { className: 'customer-line', text: order.line })
      ])
    ]));

    state.orderLiveRefs = { type: order.type, criteria: {} };

    if (order.type === 'recipe') {
      const recipe = CS.RECIPE_BY_ID[order.recipeId];
      const glass = CS.GLASS_BY_ID[recipe.glass];
      const method = CS.METHOD_BY_ID[recipe.method];
      const garnish = CS.GARNISH_BY_ID[recipe.garnish];
      const ticket = el('div', { className: 'ticket' }, [
        el('div', { className: 'ticket-head' }, [
          el('span', { text: '📋 ' + recipe.name + ' · ' + recipe.en }),
          el('span', { text: '小费 ' + recipe.baseReward + '💰' })
        ])
      ]);
      recipe.ingredients.forEach(function (t) {
        const ing = CS.INGREDIENT_BY_ID[t.id];
        ticket.appendChild(el('div', { className: 'ticket-row' }, [
          el('span', { className: 'ticket-ing' }, [
            el('span', { className: 'ing-dot', style: { background: mix.rgbToCss(ing.color) } }),
            el('span', { text: ing.name })
          ]),
          el('span', { className: 'ticket-ml', text: t.ml + ' ml' })
        ]));
      });
      ticket.appendChild(el('div', { className: 'ticket-meta' }, [
        el('span', { className: 'meta-pill' }, ['杯型 ', el('b', { text: glass.name })]),
        el('span', { className: 'meta-pill' }, ['技法 ', el('b', { text: method.name })]),
        el('span', { className: 'meta-pill' }, ['冰块 ', el('b', { text: recipe.ice ? '加冰' : '不加冰' })]),
        el('span', { className: 'meta-pill' }, ['装饰 ', el('b', { text: garnish.name })])
      ]));
      ticket.appendChild(el('div', { className: 'ticket-hint' }, [
        el('div', { text: '💡 ' + recipe.hint }),
        el('div', { text: '🍃 风味：' + recipe.flavorNote })
      ]));
      wrap.appendChild(ticket);
    } else {
      wrap.appendChild(el('div', {}, [
        el('div', { className: 'order-title', text: order.title }),
        el('div', { className: 'ticket-hint', text: order.brief })
      ]));
      const ticket = el('div', { className: 'ticket' }, [
        el('div', { className: 'ticket-head' }, [
          el('span', { text: '🎯 风味指标（实时检测）' }),
          el('span', { text: '小费 ' + order.baseReward + '💰' })
        ])
      ]);
      const list = el('div', { className: 'criteria-list' });
      order.criteria.forEach(function (c) {
        const unit = c.unit || '';
        const valEl = el('b', { text: '当前 0' + unit });
        const fillEl = el('div', { className: 'criteria-fill' });
        state.orderLiveRefs.criteria[c.key] = { valEl: valEl, fillEl: fillEl };
        list.appendChild(el('div', { className: 'criteria-item' }, [
          el('div', { className: 'criteria-top' }, [
            el('span', {}, [c.label + ' ', el('span', { className: 'muted', text: '要求 ' + c.min + '~' + c.max + unit })]),
            valEl
          ]),
          el('div', { className: 'criteria-bar' }, fillEl)
        ]));
      });
      ticket.appendChild(list);
      ticket.appendChild(el('div', { className: 'ticket-hint' }, [
        el('div', { text: '💡 ' + (order.glassHint || '自由发挥，调出符合描述的一杯') }),
        el('div', { text: '🏅 每项指标达标得满分，偏离区间会按距离扣分。' })
      ]));
      wrap.appendChild(ticket);
    }

    const rec = save.orderRecords[order.id];
    if (rec && rec.passed) {
      wrap.appendChild(el('div', {
        className: 'order-record',
        html: '🏅 本单最佳：<b style="color:#ffe2a6">' + rec.bestScore + '</b> 分 ' + ui.starsHtml(rec.stars)
      }));
    }

    if (save.maxUnlockedOrder + 1 < orders.length) {
      wrap.appendChild(el('div', {
        className: 'order-record',
        html: '🔓 完成本单可解锁下一位顾客（' + (idx + 1 < orders.length ? '下一单' : '') + '）'
      }));
    }

    const doneList = [];
    orders.forEach(function (o, i) {
      const r = save.orderRecords[o.id];
      if (r && r.passed) doneList.push({ order: o, index: i, rec: r });
    });
    if (doneList.length) {
      const inner = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' } });
      doneList.forEach(function (x) {
        inner.appendChild(el('div', {
          className: 'order-done-item',
          style: { cursor: 'pointer' },
          title: '点击切换到该订单',
          onClick: function () { goToOrder(x.index); }
        }, [
          el('span', { text: (x.index + 1) + '. ' + orderDisplayTitle(x.order) }),
          el('span', {}, [
            el('span', { html: ui.starsHtml(x.rec.stars) }),
            el('span', { className: 'score', text: x.rec.bestScore + '分' })
          ])
        ]));
      });
      wrap.appendChild(el('details', { className: 'order-done-list' }, [
        el('summary', { className: 'order-done-title', text: '📜 已完成订单（' + doneList.length + ' / ' + orders.length + '）' }),
        inner
      ]));
    }

    if (doneList.length === orders.length) {
      wrap.appendChild(el('div', {
        className: 'order-record',
        style: { borderColor: 'rgba(246,185,66,0.5)', color: '#ffe2a6' },
        text: '🏆 恭喜！你已完成全部 ' + orders.length + ' 个订单，成为真正的霓虹调酒师！'
      }));
    }

    wrap.appendChild(el('div', { className: 'order-nav' }, [
      el('button', { type: 'button', className: 'ghost-btn', text: '← 上一单', disabled: state.busy || idx <= 0, onClick: function () { goToOrder(idx - 1); } }),
      el('button', { type: 'button', className: 'ghost-btn', text: '下一单 →', disabled: state.busy || idx >= save.maxUnlockedOrder, onClick: function () { goToOrder(idx + 1); } })
    ]));

    return wrap;
  }

  function updateOrderLive(cocktail) {
    const refs = state.orderLiveRefs;
    if (!refs || refs.type !== 'vibe') return;
    const order = activeOrder();
    if (!order || order.type !== 'vibe') return;
    order.criteria.forEach(function (c) {
      const r = refs.criteria[c.key];
      if (!r) return;
      let actual;
      if (c.key === 'abv') actual = cocktail.abv;
      else if (c.key === 'volume') actual = cocktail.volume;
      else actual = cocktail.flavor[c.key] || 0;
      const unit = c.unit || '';
      const inRange = cocktail.volume > 0 && actual >= c.min && actual <= c.max;
      const text = c.key === 'abv' ? actual.toFixed(1) + unit : mix.formatMl(actual) + unit;
      r.valEl.textContent = '当前 ' + text;
      r.valEl.style.color = inRange ? '#b7f7c8' : (cocktail.volume > 0 ? '#ffb3b3' : '#93a0c2');
      const span = Math.max(c.max * 1.4, c.max - c.min + 10);
      const pct = Math.max(0, Math.min(100, actual / span * 100));
      r.fillEl.style.width = pct.toFixed(1) + '%';
      r.fillEl.style.background = inRange
        ? 'linear-gradient(90deg,#4ade80,#4fd1ff)'
        : 'linear-gradient(90deg,#ff8f6b,#ff5c8a)';
    });
  }

  function buildSandboxPanel(panel) {
    const refs = { flavor: {} };
    const nameEl = el('div', { className: 'preview-name', text: '空杯子' });
    const summaryEl = el('div', { className: 'preview-summary', text: '' });
    const tagsEl = el('div', { className: 'tag-row' });

    const flavorList = el('div', { className: 'flavor-list' });
    FLAVOR_ROWS.forEach(function (f) {
      const fill = el('div', { className: 'flavor-fill ' + f.cls });
      const val = el('span', { className: 'flavor-val', text: '0' });
      refs.flavor[f.key] = { fill: fill, val: val };
      flavorList.appendChild(el('div', { className: 'flavor-row' }, [
        el('span', { className: 'flavor-label', text: f.label }),
        el('div', { className: 'flavor-track' }, fill),
        val
      ]));
    });

    const abvEl = el('b', { text: '0.0%' });
    const volEl = el('b', { text: '0ml' });
    const totalEl = el('b', { text: '0ml' });
    const swatch = el('span', { className: 'swatch' });
    const hexEl = el('span', { text: '#e8f0f8' });
    const creationsEl = el('div', { className: 'creation-list' });
    const countEl = el('span', { className: 'muted', text: '(0)' });

    panel.appendChild(el('div', { className: 'sandbox-panel' }, [
      el('div', { className: 'card-box' }, [
        el('h3', { text: '🎨 自由创作 · 风味预览' }),
        nameEl, summaryEl, tagsEl
      ]),
      el('div', { className: 'card-box' }, [
        el('h3', { text: '📊 实时风味' }),
        flavorList,
        el('div', { className: 'stat-grid', style: { marginTop: '10px' } }, [
          el('div', { className: 'stat-cell' }, [abvEl, el('small', { text: '酒精度' })]),
          el('div', { className: 'stat-cell' }, [volEl, el('small', { text: '杯中容量' })]),
          el('div', { className: 'stat-cell' }, [totalEl, el('small', { text: '含融水' })])
        ]),
        el('div', { className: 'swatch-row' }, [swatch, el('span', {}, ['混合色泽 ', hexEl])])
      ]),
      el('div', { className: 'card-box' }, [
        el('h3', {}, ['💾 我的作品 ', countEl]),
        creationsEl
      ])
    ]));

    refs.nameEl = nameEl;
    refs.summaryEl = summaryEl;
    refs.tagsEl = tagsEl;
    refs.abvEl = abvEl;
    refs.volEl = volEl;
    refs.totalEl = totalEl;
    refs.swatch = swatch;
    refs.hexEl = hexEl;
    refs.creationsEl = creationsEl;
    refs.countEl = countEl;
    state.sbRefs = refs;
  }

  function updateSandboxLive(cocktail) {
    const refs = state.sbRefs;
    if (!refs) return;
    const desc = mix.describeCocktail(cocktail);
    refs.nameEl.textContent = desc.name;
    refs.summaryEl.textContent = desc.summary;
    ui.clear(refs.tagsEl);
    desc.tags.forEach(function (t) {
      refs.tagsEl.appendChild(el('span', { className: 'tag-pill', text: t }));
    });
    FLAVOR_ROWS.forEach(function (f) {
      const v = cocktail.ok ? (cocktail.flavor[f.key] || 0) : 0;
      refs.flavor[f.key].fill.style.width = Math.max(0, Math.min(100, v)).toFixed(1) + '%';
      refs.flavor[f.key].val.textContent = String(Math.round(v));
    });
    refs.abvEl.textContent = cocktail.abv.toFixed(1) + '%';
    refs.volEl.textContent = mix.formatMl(cocktail.volume) + ' ml';
    refs.totalEl.textContent = mix.formatMl(cocktail.dilutedVolume) + ' ml';
    refs.swatch.style.background = cocktail.colorHex;
    refs.hexEl.textContent = cocktail.colorHex;
  }

  function renderCreations() {
    const refs = state.sbRefs;
    if (!refs) return;
    const list = state.save.creations;
    const wrap = ui.clear(refs.creationsEl);
    refs.countEl.textContent = '(' + list.length + ')';
    if (!list.length) {
      wrap.appendChild(el('div', {
        className: 'empty-hint',
        style: { whiteSpace: 'pre-line' },
        text: '还没有保存的作品。\n调到满意后点「出杯」→「保存作品」\n即可收藏在这里。'
      }));
      return;
    }
    list.forEach(function (c) {
      const info = c.info || {};
      wrap.appendChild(el('div', { className: 'creation-item' }, [
        el('span', { className: 'creation-dot', style: { background: info.colorHex || '#e8f0f8' } }),
        el('div', { className: 'creation-info' }, [
          el('div', { className: 'creation-name', text: c.name, title: c.name }),
          el('div', {
            className: 'creation-date',
            text: formatTime(c.createdAt) + (info.abv != null ? ' · ABV ' + Number(info.abv).toFixed(1) + '%' : '')
          })
        ]),
        el('button', { type: 'button', className: 'mini-btn', text: '载入', dataset: { cid: c.id }, disabled: state.busy }),
        el('button', { type: 'button', className: 'mini-btn danger', text: '删除', dataset: { cid: c.id }, disabled: state.busy })
      ]));
    });
  }

  function handleCreationClick(e) {
    const btn = e.target.closest('button.mini-btn');
    if (!btn || !btn.dataset.cid || state.busy) return;
    const cid = btn.dataset.cid;
    if (btn.classList.contains('danger')) deleteCreation(cid);
    else loadCreation(cid);
  }

  function loadCreation(id) {
    const c = state.save.creations.find(function (x) { return x.id === id; });
    if (!c) return;
    stopHold();
    state.drink = cloneDrink(c.drink);
    state.flash = null;
    refreshAll();
    ui.toast('已载入作品《' + c.name + '》到酒杯', 'success');
  }

  function deleteCreation(id) {
    const c = state.save.creations.find(function (x) { return x.id === id; });
    if (!c) return;
    ui.confirmDialog({
      title: '删除作品',
      message: '确定要删除作品《' + c.name + '》吗？此操作无法撤销。',
      confirmText: '删除',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.save.creations = state.save.creations.filter(function (x) { return x.id !== id; });
      persist();
      renderCreations();
      ui.toast('已删除作品《' + c.name + '》', 'success');
    });
  }

  /* ================= 刷新入口 ================= */

  function refreshLive() {
    const cocktail = currentCocktail();
    renderHud(cocktail);
    renderTray();
    updateIngredientStates();
    renderPourSelected();
    if (state.mode === 'sandbox') updateSandboxLive(cocktail);
    else updateOrderLive(cocktail);
    applyBusyState();
  }

  function refreshAll() {
    renderStats();
    syncModeSwitch();
    renderGlassPicker();
    renderMethodRow();
    renderIceButton();
    renderGarnishRow();
    renderCategoryTabs();
    buildIngredientGrid();
    renderLeft();
    refreshLive();
    updateServeButton();
  }

  /* ================= 出杯：订单模式 ================= */

  function serve() {
    if (state.busy) return;
    if (state.holding) stopHold();
    const cocktail = currentCocktail();
    if (!cocktail.ok) {
      ui.toast('酒杯还是空的，先倒点东西吧', 'warn');
      return;
    }
    if (cocktail.overflow) {
      ui.toast('酒液超出了杯容量，请减少用量或换更大的杯子', 'error');
      return;
    }
    state.busy = true;
    state.flash = null;
    applyBusyState();
    const method = state.drink.method;
    state.dom.btnServe.textContent = method === 'shake' ? '🫨 摇和中…'
      : method === 'stir' ? '🥄 搅拌中…' : '🍸 出杯中…';
    renderHud(cocktail);

    state.renderer.triggerEffect(method).then(function () {
      state.busy = false;
      if (state.mode === 'order') finishOrder(cocktail);
      else finishSandbox(cocktail);
      refreshAll();
    });
  }

  function finishOrder(cocktail) {
    const order = activeOrder();
    const save = state.save;
    const comboBefore = save.combo;
    let result;
    let baseReward;
    let title;
    if (order.type === 'recipe') {
      const recipe = CS.RECIPE_BY_ID[order.recipeId];
      result = mix.evaluateRecipe(cocktail, recipe);
      baseReward = recipe.baseReward;
      title = recipe.name;
    } else {
      result = mix.evaluateVibe(cocktail, order);
      baseReward = order.baseReward;
      title = order.title;
    }

    const tip = mix.computeTip(baseReward, result.score, comboBefore);
    let newlyUnlocked = null;

    if (result.passed) {
      save.coins += tip;
      save.combo = comboBefore + 1;
      save.bestCombo = Math.max(save.bestCombo, save.combo);
      save.totalServed += 1;
      const prev = save.orderRecords[order.id];
      save.orderRecords[order.id] = {
        bestScore: Math.max(prev && prev.bestScore ? prev.bestScore : 0, result.score),
        stars: Math.max(prev && prev.stars ? prev.stars : 0, result.stars),
        passed: true,
        times: ((prev && prev.times) || 0) + 1
      };
      if (save.currentOrderIndex === save.maxUnlockedOrder && save.maxUnlockedOrder < CS.ORDER_LIST.length - 1) {
        save.maxUnlockedOrder += 1;
        newlyUnlocked = CS.ORDER_LIST[save.maxUnlockedOrder];
      }
    } else {
      save.combo = 0;
    }
    persist();

    showOrderResultModal({
      order: order,
      title: title,
      result: result,
      tip: tip,
      baseReward: baseReward,
      comboBefore: comboBefore,
      newlyUnlocked: newlyUnlocked
    });
  }

  function feedbackLine(score) {
    if (score >= 95) return '完美！这就是我想要的味道！';
    if (score >= 85) return '很棒，谢谢你，调酒师！';
    if (score >= 75) return '不错，挺满意的。';
    if (score >= 60) return '嗯……勉强合格吧。';
    return '唔，这不是我想要的……再看看配方单？';
  }

  function buildBreakdownNode(result) {
    const wrap = el('div', { className: 'breakdown' });
    result.breakdown.forEach(function (b) {
      const ratio = b.max > 0 ? b.score / b.max : 0;
      const fill = el('div', {
        className: 'bd-fill' + (ratio < 0.6 ? ' low' : ''),
        style: { width: Math.max(0, Math.min(100, ratio * 100)).toFixed(1) + '%' }
      });
      wrap.appendChild(el('div', { className: 'bd-row' }, [
        el('div', { className: 'bd-head' }, [
          el('span', { text: b.label }),
          el('span', { className: 'bd-score', text: mix.formatMl(b.score) + ' / ' + mix.formatMl(b.max) })
        ]),
        el('div', { className: 'bd-track' }, fill),
        el('div', { className: 'bd-notes' }, (b.notes || []).map(function (n) {
          return el('div', { text: '· ' + n });
        }))
      ]));
    });
    return wrap;
  }

  function showOrderResultModal(info) {
    const order = info.order;
    const result = info.result;
    const passed = result.passed;
    const stars = result.stars;
    const save = state.save;

    const heroEmoji = passed ? (stars >= 5 ? '🏆' : stars >= 4 ? '🎉' : '😊') : '😅';
    const starsHtml = '<span class="stars">' +
      '★'.repeat(stars).split('').map(function (s) { return s; }).join('') +
      '<span class="off">' + '★'.repeat(5 - stars) + '</span></span>';

    const tipPills = el('div', { className: 'tip-line' });
    tipPills.appendChild(el('span', {
      className: 'tip-pill',
      text: passed ? '💰 小费 +' + info.tip + ' 金币' : '💸 未获得小费'
    }));
    if (passed) {
      tipPills.appendChild(el('span', {
        className: 'tip-pill combo',
        text: '🔥 连击 x' + save.combo + (comboBeforeBonus(info.comboBefore))
      }));
    } else {
      tipPills.appendChild(el('span', { className: 'tip-pill combo', text: '🔥 连击已清零' }));
    }
    if (info.newlyUnlocked) {
      tipPills.appendChild(el('span', {
        className: 'tip-pill unlock',
        text: '🔓 解锁新顾客：' + info.newlyUnlocked.customer.name + '（' + orderDisplayTitle(info.newlyUnlocked) + '）'
      }));
    }

    const body = el('div', {}, [
      el('div', { className: 'result-hero' }, [
        el('div', { className: 'result-emoji', text: heroEmoji }),
        el('div', { className: 'result-title ' + (passed ? 'pass' : 'fail'), text: passed ? '出杯成功！' : '顾客不太满意…' }),
        el('div', { className: 'result-sub', text: order.customer.avatar + ' ' + order.customer.name + '：' + feedbackLine(result.score) }),
        el('div', { html: starsHtml }),
        el('div', { className: 'score-big', html: result.score + '<small> / 100 分 · ' + ui.escapeHtml(info.title) + '</small>' })
      ]),
      tipPills,
      buildBreakdownNode(result)
    ]);

    const footer = [];
    if (passed) {
      const canNext = save.currentOrderIndex < save.maxUnlockedOrder;
      if (canNext) {
        footer.push(el('button', {
          type: 'button', className: 'btn ghost', text: '继续调制', onClick: function () { ui.closeModal(); }
        }));
        footer.push(el('button', {
          type: 'button', className: 'btn secondary', text: '🔄 再调一杯', onClick: function () {
            ui.closeModal();
            clearPours(false);
          }
        }));
        footer.push(el('button', {
          type: 'button', className: 'btn primary', text: '下一单 →', onClick: function () {
            ui.closeModal();
            goToOrder(save.currentOrderIndex + 1);
          }
        }));
      } else {
        footer.push(el('button', {
          type: 'button', className: 'btn secondary', text: '🔄 再调一杯', onClick: function () {
            ui.closeModal();
            clearPours(false);
          }
        }));
        const last = save.currentOrderIndex >= CS.ORDER_LIST.length - 1;
        footer.push(el('button', {
          type: 'button', className: 'btn primary', text: last ? '🎉 完成' : '继续调制', onClick: function () { ui.closeModal(); }
        }));
      }
    } else {
      footer.push(el('button', {
        type: 'button', className: 'btn ghost', text: '继续调制', onClick: function () { ui.closeModal(); }
      }));
      footer.push(el('button', {
        type: 'button', className: 'btn primary', text: '🔄 再试一次', onClick: function () {
          ui.closeModal();
          clearPours(false);
        }
      }));
    }

    ui.openModal({
      title: (passed ? '🎉 ' : '😅 ') + orderDisplayTitle(order) + ' · 出杯结果',
      body: body,
      footer: footer
    });
  }

  function comboBeforeBonus(comboBefore) {
    return comboBefore > 0 ? '（小费加成 +' + Math.min(comboBefore, 10) * 10 + '%）' : '';
  }

  /* ================= 出杯：自由创作 ================= */

  function buildFlavorList(cocktail) {
    const list = el('div', { className: 'flavor-list' });
    FLAVOR_ROWS.forEach(function (f) {
      const v = cocktail.ok ? (cocktail.flavor[f.key] || 0) : 0;
      list.appendChild(el('div', { className: 'flavor-row' }, [
        el('span', { className: 'flavor-label', text: f.label }),
        el('div', { className: 'flavor-track' }, el('div', {
          className: 'flavor-fill ' + f.cls,
          style: { width: Math.max(0, Math.min(100, v)).toFixed(1) + '%' }
        })),
        el('span', { className: 'flavor-val', text: String(Math.round(v)) })
      ]));
    });
    return list;
  }

  function finishSandbox(cocktail) {
    const desc = mix.describeCocktail(cocktail);
    const nameInput = el('input', {
      type: 'text', className: 'name-input', value: desc.name,
      maxlength: '24', placeholder: '给这杯酒起个名字'
    });

    const tagsRow = el('div', { className: 'tag-row', style: { marginTop: '8px' } });
    desc.tags.forEach(function (t) {
      tagsRow.appendChild(el('span', { className: 'tag-pill', text: t }));
    });

    const comp = cocktail.pours.map(function (p) {
      return CS.INGREDIENT_BY_ID[p.id].name + ' ' + mix.formatMl(p.ml) + 'ml';
    }).join(' + ');

    const body = el('div', {}, [
      el('div', { className: 'report-head' }, [
        el('div', { className: 'report-swatch', style: { background: cocktail.colorHex } }),
        el('div', {}, [
          el('div', { className: 'report-name', text: desc.name }),
          el('div', { className: 'report-summary', text: desc.summary })
        ])
      ]),
      tagsRow,
      el('div', { style: { marginBottom: '12px' } }),
      el('div', { className: 'stat-grid', style: { marginBottom: '12px' } }, [
        el('div', { className: 'stat-cell' }, [el('b', { text: cocktail.abv.toFixed(1) + '%' }), el('small', { text: '酒精度 ABV' })]),
        el('div', { className: 'stat-cell' }, [el('b', { text: mix.formatMl(cocktail.volume) + ' ml' }), el('small', { text: '杯中容量' })]),
        el('div', { className: 'stat-cell' }, [el('b', { text: mix.formatMl(cocktail.dilutedVolume) + ' ml' }), el('small', { text: '含融水总量' })])
      ]),
      el('div', { className: 'card-box', style: { marginBottom: '12px' } }, [
        el('h3', { text: '📊 风味分布' }),
        buildFlavorList(cocktail)
      ]),
      el('div', { className: 'recipe-note', style: { marginBottom: '12px' }, text: '🧾 配方：' + comp }),
      el('div', { className: 'control-label', style: { display: 'block', marginBottom: '6px' }, text: '✏️ 作品命名（可修改）' }),
      nameInput
    ]);

    const saveBtn = el('button', {
      type: 'button', className: 'btn primary', text: '💾 保存作品',
      onClick: function () {
        const name = (nameInput.value || '').trim().slice(0, 24) || desc.name;
        const creation = {
          id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
          name: name,
          createdAt: Date.now(),
          drink: cloneDrink(state.drink),
          info: { summary: desc.summary, colorHex: cocktail.colorHex, abv: cocktail.abv, volume: cocktail.volume }
        };
        state.save.creations.unshift(creation);
        if (state.save.creations.length > 30) state.save.creations.length = 30;
        persist();
        ui.closeModal();
        renderLeft();
        ui.toast('已保存到「我的作品」：《' + name + '》', 'success');
      }
    });

    const backBtn = el('button', {
      type: 'button', className: 'btn ghost', text: '继续调制',
      onClick: function () { ui.closeModal(); }
    });

    ui.openModal({
      title: '🍸 出杯 · 风味报告',
      body: body,
      footer: [backBtn, saveBtn]
    });
  }

  /* ================= 配方手册 ================= */

  function openRecipeBook() {
    const doneRecipeIds = {};
    CS.ORDER_LIST.forEach(function (o) {
      const rec = state.save.orderRecords[o.id];
      if (o.type === 'recipe' && rec && rec.passed) doneRecipeIds[o.recipeId] = true;
    });

    const grid = el('div', { className: 'recipe-grid' });
    CS.RECIPE_LIST.forEach(function (r) {
      const glass = CS.GLASS_BY_ID[r.glass];
      const method = CS.METHOD_BY_ID[r.method];
      const garnish = CS.GARNISH_BY_ID[r.garnish];
      const diff = '★'.repeat(r.difficulty) + '☆'.repeat(Math.max(0, 3 - r.difficulty));

      const ingList = el('div', { className: 'recipe-ing-list' }, r.ingredients.map(function (t) {
        const ing = CS.INGREDIENT_BY_ID[t.id];
        return el('div', { className: 'recipe-ing-row' }, [
          el('span', { className: 'ing-dot', style: { background: mix.rgbToCss(ing.color) } }),
          el('span', { text: ing.name }),
          el('span', { className: 'ml', text: t.ml + ' ml' })
        ]);
      }));

      grid.appendChild(el('div', { className: 'recipe-card' }, [
        el('div', { className: 'recipe-card-head' }, [
          el('span', { className: 'recipe-card-name', text: r.name + (doneRecipeIds[r.id] ? ' ✅' : '') }),
          el('span', { className: 'recipe-card-en', text: r.en })
        ]),
        el('div', { className: 'difficulty', text: '难度 ' + diff + ' · 基础小费 ' + r.baseReward + ' 💰' }),
        ingList,
        el('div', { className: 'ticket-meta' }, [
          el('span', { className: 'meta-pill' }, ['杯型 ', el('b', { text: glass.name })]),
          el('span', { className: 'meta-pill' }, ['技法 ', el('b', { text: method.name })]),
          el('span', { className: 'meta-pill' }, ['冰块 ', el('b', { text: r.ice ? '加冰' : '不加冰' })]),
          el('span', { className: 'meta-pill' }, ['装饰 ', el('b', { text: garnish.name })])
        ]),
        el('div', { className: 'recipe-note', text: '💡 ' + r.hint + '（风味：' + r.flavorNote + '）' })
      ]));
    });

    ui.openModal({
      title: '📖 配方手册 · 经典鸡尾酒 ' + CS.RECIPE_LIST.length + ' 款',
      wide: true,
      body: grid,
      footer: [
        el('button', { type: 'button', className: 'btn primary', text: '关闭', onClick: function () { ui.closeModal(); } })
      ]
    });
  }

  /* ================= 渲染循环 ================= */

  function syncLoop() {
    const cocktail = currentCocktail();
    let streamColor = null;
    if (!state.busy) {
      if (state.holding && state.holdIngredientId) {
        streamColor = CS.INGREDIENT_BY_ID[state.holdIngredientId].color;
      } else if (state.flash) {
        if (performance.now() < state.flash.until) {
          streamColor = CS.INGREDIENT_BY_ID[state.flash.ingredientId].color;
        } else {
          state.flash = null;
        }
      }
    }
    if (state.renderer) {
      state.renderer.setState({ cocktail: cocktail, streamColor: streamColor });
    }
    global.requestAnimationFrame(syncLoop);
  }

  /* ================= 启动 ================= */

  function init() {
    state.save = CS.storage.load();
    state.drink = defaultDrink();
    cacheDom();
    state.renderer = new CS.render.BarRenderer(state.dom.canvas);
    state.renderer.start();

    bindEvents();
    state.dom.leftPanel.addEventListener('click', handleCreationClick);
    state.dom.leftPanel.addEventListener('dblclick', function (e) {
      // 双击「我的作品」空白处无行为，保留扩展位
    });

    refreshAll();
    global.requestAnimationFrame(syncLoop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  CS.game = {
    state: state,
    currentCocktail: currentCocktail,
    activeOrder: activeOrder,
    serve: serve,
    addPour: addPour,
    clearPours: clearPours,
    setMode: setMode,
    goToOrder: goToOrder,
    resetAll: resetAll,
    openRecipeBook: openRecipeBook,
    changeGlass: changeGlass,
    refreshAll: refreshAll
  };
})(window);
