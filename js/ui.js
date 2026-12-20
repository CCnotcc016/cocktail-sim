/* 调酒模拟器 - 通用 UI 工具：DOM 构建 / Toast / 弹窗 / 确认框 */
(function (global) {
  'use strict';

  const CS = global.CS = global.CS || {};

  /**
   * 创建 DOM 元素
   * el('div', { className: 'x', text: 'hi', onClick: fn, dataset: {id: 1}, html: '...' }, [children])
   */
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (key) {
      const val = attrs[key];
      if (val == null) return;
      if (key === 'className') node.className = val;
      else if (key === 'text') node.textContent = val;
      else if (key === 'html') node.innerHTML = val;
      else if (key === 'dataset') {
        Object.keys(val).forEach(function (d) { node.dataset[d] = val[d]; });
      } else if (key === 'style' && typeof val === 'object') {
        Object.keys(val).forEach(function (s) {
          if (s.indexOf('--') === 0) node.style.setProperty(s, val[s]);
          else node.style[s] = val[s];
        });
      } else if (key.indexOf('on') === 0 && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (key === 'disabled') {
        node.disabled = !!val;
      } else if (key === 'checked') {
        node.checked = !!val;
      } else if (key === 'value') {
        node.value = val;
      } else {
        node.setAttribute(key, val);
      }
    });
    appendChildren(node, children);
    return node;
  }

  function appendChildren(node, children) {
    if (children == null) return;
    if (Array.isArray(children)) {
      children.forEach(function (c) { appendChildren(node, c); });
      return;
    }
    if (children instanceof Node) node.appendChild(children);
    else node.appendChild(document.createTextNode(String(children)));
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function starsHtml(stars) {
    const total = 5;
    const n = Math.max(0, Math.min(total, stars || 0));
    return '<span class="stars-inline">' + '★'.repeat(n) + '☆'.repeat(total - n) + '</span>';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------- Toast ---------- */
  let toastQueueCount = 0;
  function toast(message, type, duration) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    // 同时最多显示 3 条
    while (root.children.length >= 3) root.removeChild(root.firstChild);
    const node = el('div', { className: 'toast' + (type ? ' ' + type : ''), text: message });
    root.appendChild(node);
    toastQueueCount++;
    const ms = duration || 2200;
    setTimeout(function () {
      node.classList.add('out');
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
        toastQueueCount = Math.max(0, toastQueueCount - 1);
      }, 320);
    }, ms);
  }

  /* ---------- Modal ---------- */
  let activeModal = null;

  function openModal(opts) {
    opts = opts || {};
    closeModal();
    const root = document.getElementById('modal-root');
    if (!root) return null;

    const backdrop = el('div', { className: 'modal-backdrop' });
    const modal = el('div', {
      className: 'modal' + (opts.wide ? ' wide' : ''),
      role: 'dialog',
      'aria-modal': 'true'
    });

    const head = el('div', { className: 'modal-head' }, [
      el('h2', { text: opts.title || '' }),
      opts.closable === false ? null : el('button', {
        type: 'button', className: 'modal-close', 'aria-label': '关闭', text: '✕',
        onClick: function () { closeModal(); }
      })
    ]);

    const body = el('div', { className: 'modal-body' });
    if (opts.body instanceof Node) body.appendChild(opts.body);
    else if (typeof opts.body === 'string') body.innerHTML = opts.body;

    const foot = el('div', { className: 'modal-foot' });
    if (opts.footer) {
      if (opts.footer instanceof Node) foot.appendChild(opts.footer);
      else if (Array.isArray(opts.footer)) opts.footer.forEach(function (n) { if (n) foot.appendChild(n); });
    }

    modal.appendChild(head);
    modal.appendChild(body);
    if (foot.childNodes.length) modal.appendChild(foot);
    backdrop.appendChild(modal);
    root.appendChild(backdrop);

    if (opts.closable !== false) {
      backdrop.addEventListener('mousedown', function (e) {
        if (e.target === backdrop) closeModal();
      });
    }

    function onKey(e) {
      if (e.key === 'Escape' && opts.closable !== false) closeModal();
    }
    document.addEventListener('keydown', onKey);

    activeModal = {
      backdrop: backdrop,
      onClose: opts.onClose,
      onKey: onKey
    };

    const focusTarget = modal.querySelector('button.primary, button.btn.primary, button');
    if (focusTarget && opts.autoFocus !== false) {
      setTimeout(function () { try { focusTarget.focus(); } catch (e) { /* ignore */ } }, 30);
    }
    return activeModal;
  }

  function closeModal() {
    if (!activeModal) return;
    const cur = activeModal;
    activeModal = null;
    document.removeEventListener('keydown', cur.onKey);
    if (cur.backdrop && cur.backdrop.parentNode) cur.backdrop.parentNode.removeChild(cur.backdrop);
    if (typeof cur.onClose === 'function') cur.onClose();
  }

  function isModalOpen() { return !!activeModal; }

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      let decided = false;
      function finish(val) {
        if (decided) return;
        decided = true;
        closeModal();
        resolve(val);
      }
      openModal({
        title: opts.title || '确认操作',
        body: el('p', { text: opts.message || '', style: { fontSize: '13.5px', lineHeight: '1.7', color: '#dbe4ff' } }),
        footer: [
          el('button', { type: 'button', className: 'btn ghost', text: opts.cancelText || '取消', onClick: function () { finish(false); } }),
          el('button', {
            type: 'button', className: 'btn primary', text: opts.confirmText || '确定',
            style: opts.danger ? { background: 'linear-gradient(135deg, #ff9b9b, #ff5c5c)', boxShadow: '0 6px 18px rgba(255,92,92,0.3)' } : null,
            onClick: function () { finish(true); }
          })
        ],
        onClose: function () { if (!decided) { decided = true; resolve(false); } }
      });
    });
  }

  CS.ui = {
    el: el,
    clear: clear,
    starsHtml: starsHtml,
    escapeHtml: escapeHtml,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    isModalOpen: isModalOpen,
    confirmDialog: confirmDialog
  };
})(window);
