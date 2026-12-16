/**
 * 原型运行时 —— 由脚手架在页面加载后注入 iframe。
 * 提供状态切换、可交互区域闪动、备注联动、标注取点、页面跳转上报。
 * 原型页不需要引用本文件，也不知道它存在。
 */
(function () {
  if (window.__proto) return;

  var html = document.documentElement;
  var body = document.body;

  /* ---------- meta ---------- */

  var meta = { states: [], regions: [] };
  var metaEl = document.getElementById('proto-meta');
  if (metaEl) {
    try {
      meta = JSON.parse(metaEl.textContent || metaEl.innerText || '{}');
      meta.states = meta.states || [];
      meta.regions = meta.regions || [];
    } catch (e) {
      console.warn('[proto] proto-meta 不是合法 JSON：', e.message);
    }
  } else {
    console.warn('[proto] 缺少 <script type="application/json" id="proto-meta">');
  }

  /* ---------- style ---------- */

  var style = document.createElement('style');
  style.textContent = [
    '@keyframes protoFlash{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}',
    '30%{box-shadow:0 0 0 3px rgba(245,158,11,.85)}',
    '70%{box-shadow:0 0 0 5px rgba(245,158,11,.25)}}',
    '.proto-flash{animation:protoFlash .72s ease-out}',
    '.proto-focus{outline:2px solid rgba(245,158,11,.95)!important;outline-offset:2px}',
    'html.proto-annotating,html.proto-annotating *{cursor:crosshair!important}',
    '#__protoHover{position:fixed;z-index:2147483600;pointer-events:none;',
    'border:1.5px solid rgba(245,158,11,.95);background:rgba(245,158,11,.12);',
    'border-radius:4px;display:none;transition:none}',
    '#__protoTip{position:fixed;z-index:2147483601;pointer-events:none;display:none;',
    'background:#18181b;color:#fff;font:500 11px/1.4 -apple-system,system-ui,sans-serif;',
    'padding:2px 6px;border-radius:4px;white-space:nowrap}'
  ].join('');
  (document.head || html).appendChild(style);

  /* ---------- state ---------- */

  var currentState = html.getAttribute('data-proto-state') || 'default';

  // 画布矩阵里每个格子用 ?__s=<state> 锁死初始状态，
  // 让同一页面的多个状态可以并排、独立渲染。
  try {
    var qs = new URLSearchParams(location.search).get('__s');
    var known = (meta.states || []).some(function (s) {
      return s.id === qs;
    });
    if (qs && known) currentState = qs;
  } catch (e) {}

  // 画布格子是静态预览，不做交互反馈
  try {
    if (new URLSearchParams(location.search).has('__s')) {
      html.classList.add('proto-static');
    }
  } catch (e) {}

  function applyState(id) {
    currentState = id;
    html.setAttribute('data-proto-state', id);
    var nodes = document.querySelectorAll('[data-when]');
    for (var i = 0; i < nodes.length; i++) {
      var allow = (nodes[i].getAttribute('data-when') || '').split(',');
      var match = false;
      for (var k = 0; k < allow.length; k++) {
        var a = allow[k].trim();
        if (a === id || a === '*') match = true;
      }
      if (match) {
        nodes[i].removeAttribute('hidden');
        nodes[i].style.display = '';
      } else {
        nodes[i].style.display = 'none';
      }
    }
    try {
      body.dispatchEvent(new CustomEvent('proto:statechange', { detail: { id: id } }));
    } catch (e) {}
  }

  /* ---------- flash / focus ---------- */

  var flashTimer = null;
  function flashHits() {
    var hits = document.querySelectorAll('[data-hit]');
    if (!hits.length) return;
    for (var i = 0; i < hits.length; i++) hits[i].classList.remove('proto-flash');
    void body.offsetWidth;
    for (var j = 0; j < hits.length; j++) hits[j].classList.add('proto-flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () {
      for (var n = 0; n < hits.length; n++) hits[n].classList.remove('proto-flash');
    }, 780);
  }

  var focusedEl = null;
  function focusHit(hit) {
    clearFocus();
    if (!hit) return;
    var el = document.querySelector('[data-hit="' + hit + '"]');
    if (!el) return;
    el.classList.add('proto-focus');
    focusedEl = el;
    try {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) {}
  }
  function clearFocus() {
    if (focusedEl) focusedEl.classList.remove('proto-focus');
    focusedEl = null;
  }

  /* ---------- emit ---------- */

  function emit(type, payload) {
    try {
      window.parent.postMessage({ source: 'proto', type: type, payload: payload || {} }, '*');
    } catch (e) {}
  }

  /* ---------- annotate ---------- */

  var annotating = false;
  var hoverBox = null;
  var tip = null;

  function ensureOverlay() {
    if (hoverBox) return;
    hoverBox = document.createElement('div');
    hoverBox.id = '__protoHover';
    tip = document.createElement('div');
    tip.id = '__protoTip';
    body.appendChild(hoverBox);
    body.appendChild(tip);
  }

  function describe(el) {
    if (!el || el.nodeType !== 1) return '';
    var label = el.getAttribute('data-hit-label');
    if (label) return label;
    var txt = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (txt && txt.length <= 18) return txt;
    if (txt) return txt.slice(0, 18) + '…';
    return el.tagName.toLowerCase();
  }

  function paintHover(el) {
    if (!hoverBox || !el || el === hoverBox || el === tip) return;
    if (el === body || el === html) {
      hoverBox.style.display = 'none';
      tip.style.display = 'none';
      return;
    }
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) {
      hoverBox.style.display = 'none';
      tip.style.display = 'none';
      return;
    }
    hoverBox.style.display = 'block';
    hoverBox.style.left = r.left + 'px';
    hoverBox.style.top = r.top + 'px';
    hoverBox.style.width = r.width + 'px';
    hoverBox.style.height = r.height + 'px';

    tip.style.display = 'block';
    tip.textContent = describe(el);
    var top = r.top - 22;
    tip.style.left = Math.max(4, r.left) + 'px';
    tip.style.top = (top < 4 ? r.top + 4 : top) + 'px';
  }

  function selectorOf(el) {
    var hitEl = el.closest ? el.closest('[data-hit]') : null;
    if (hitEl) return '[data-hit="' + hitEl.getAttribute('data-hit') + '"]';
    if (el.id) return '#' + el.id;
    var parts = [];
    var n = el;
    var depth = 0;
    while (n && n.nodeType === 1 && n !== html && depth < 6) {
      var sel = n.tagName.toLowerCase();
      if (n.id) {
        parts.unshift('#' + n.id);
        break;
      }
      var parent = n.parentElement;
      if (parent) {
        var idx = Array.prototype.indexOf.call(parent.children, n) + 1;
        sel += ':nth-child(' + idx + ')';
      }
      parts.unshift(sel);
      n = parent;
      depth++;
    }
    return parts.length ? parts.join(' > ') : el.tagName.toLowerCase();
  }

  function onMove(e) {
    if (!annotating) return;
    paintHover(e.target);
  }

  function onScroll() {
    if (annotating && hoverBox) {
      hoverBox.style.display = 'none';
      tip.style.display = 'none';
    }
  }

  function setAnnotate(on) {
    annotating = !!on;
    html.classList.toggle('proto-annotating', annotating);
    if (annotating) {
      ensureOverlay();
      document.addEventListener('mousemove', onMove, true);
      window.addEventListener('scroll', onScroll, true);
      body.style.webkitUserSelect = 'none';
    } else {
      document.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('scroll', onScroll, true);
      body.style.webkitUserSelect = '';
      if (hoverBox) {
        hoverBox.style.display = 'none';
        tip.style.display = 'none';
      }
    }
  }

  /* ---------- click routing ---------- */

  document.addEventListener(
    'click',
    function (e) {
      var t = e.target;

      if (annotating) {
        e.preventDefault();
        e.stopPropagation();
        var hitAnc = t.closest ? t.closest('[data-hit]') : null;
        var target = hitAnc || t;
        if (!target || target === body || target === html) return;
        var rect = target.getBoundingClientRect();
        emit('annotate-pick', {
          selector: selectorOf(target),
          hit: hitAnc ? hitAnc.getAttribute('data-hit') : '',
          label: describe(target),
          text: (target.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
          outerHTML: (target.outerHTML || '').slice(0, 300),
          rect: {
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            w: Math.round(rect.width),
            h: Math.round(rect.height)
          },
          state: currentState
        });
        return;
      }

      var navEl = t.closest ? t.closest('[data-nav]') : null;
      if (navEl) {
        e.preventDefault();
        var to = navEl.getAttribute('data-nav');
        if (to) emit('navigate', { to: to });
        return;
      }

      var hitEl = t.closest ? t.closest('[data-hit]') : null;
      if (hitEl) {
        emit('hit', { hit: hitEl.getAttribute('data-hit') });
        return;
      }

      if (t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;

      flashHits();
      emit('miss', { tag: t.tagName ? t.tagName.toLowerCase() : '' });
    },
    true
  );

  /* ---------- expose ---------- */

  window.__proto = {
    meta: meta,
    setState: function (id) {
      applyState(id);
    },
    getState: function () {
      return currentState;
    },
    states: function () {
      return (meta.states || []).map(function (s) {
        return s.id;
      });
    },
    flashHits: flashHits,
    focusHit: focusHit,
    clearFocus: clearFocus,
    setAnnotate: setAnnotate,
    emit: emit
  };

  applyState(currentState);
  emit('ready', { id: meta.id || '', state: currentState, title: meta.title || document.title });
})();
