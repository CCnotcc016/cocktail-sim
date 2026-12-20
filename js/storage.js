/* 调酒模拟器 - 本地进度持久化（localStorage） */
(function (global) {
  'use strict';

  const CS = global.CS;
  const KEY = 'cocktail-sim-save-v1';

  function createDefault() {
    return {
      version: 1,
      coins: 0,
      combo: 0,
      bestCombo: 0,
      totalServed: 0,
      maxUnlockedOrder: 0,
      currentOrderIndex: 0,
      orderRecords: {},
      creations: []
    };
  }

  function load() {
    const base = createDefault();
    try {
      const raw = global.localStorage.getItem(KEY);
      if (!raw) return base;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return base;
      const merged = Object.assign(base, data);
      merged.coins = Math.max(0, Number(merged.coins) || 0);
      merged.combo = Math.max(0, Number(merged.combo) || 0);
      merged.bestCombo = Math.max(0, Number(merged.bestCombo) || 0);
      merged.totalServed = Math.max(0, Number(merged.totalServed) || 0);
      merged.maxUnlockedOrder = Math.max(0, Math.min(CS.ORDER_LIST.length - 1, Number(merged.maxUnlockedOrder) || 0));
      merged.currentOrderIndex = Math.max(0, Math.min(merged.maxUnlockedOrder, Number(merged.currentOrderIndex) || 0));
      if (!merged.orderRecords || typeof merged.orderRecords !== 'object') merged.orderRecords = {};
      if (!Array.isArray(merged.creations)) merged.creations = [];
      return merged;
    } catch (err) {
      return base;
    }
  }

  function save(state) {
    try {
      global.localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      return false;
    }
  }

  function reset() {
    try {
      global.localStorage.removeItem(KEY);
    } catch (err) { /* 忽略隐私模式等异常 */ }
    return createDefault();
  }

  CS.storage = {
    KEY: KEY,
    createDefault: createDefault,
    load: load,
    save: save,
    reset: reset
  };
})(window);
