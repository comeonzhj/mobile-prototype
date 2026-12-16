/* ═══════════════════════════════════════════════════════════
   原型工作室 · 主控
   ═══════════════════════════════════════════════════════════ */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const el = (tag, cls, inner) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (inner != null) n.innerHTML = inner;
  return n;
};

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TYPE_LABEL = {
  navigation: '跳转',
  interaction: '交互',
  input: '输入',
  display: '展示',
  feedback: '反馈'
};

const KIND_LABEL = { change: '修改', add: '新增', remove: '删除', question: '疑问' };

/* ── state ─────────────────────────────────────────────── */

const S = {
  project: null,
  pages: [],
  metas: {},          // pageId -> proto-meta
  view: 'single',
  currentId: null,
  pageStates: {},     // pageId -> stateId
  annotate: false,
  draft: [],
  batches: [],
  focusedRegion: null,
  pendingPick: null,
  pickKind: 'change',
  scale: 1,
  stage: null,
  frame: null,
  frameReady: false,
  runtimeSrc: '',
  canvas: { x: 48, y: 48, z: 1, dragging: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0 }
};

const LS_DRAFT = 'proto-studio:draft';

/* ── boot ──────────────────────────────────────────────── */

async function boot() {
  S.stage = $('#stage');

  try {
    S.runtimeSrc = await fetch('/runtime.js').then((r) => r.text());
  } catch {
    S.runtimeSrc = '';
  }

  let project;
  try {
    const res = await fetch('/api/project');
    project = await res.json();
    if (project.error) throw new Error(project.detail || project.error);
  } catch (e) {
    $('#projectName').textContent = '未找到 project.json';
    $('#stage').innerHTML = `<div class="stage-empty">无法加载项目：${esc(e.message)}<br>请确认目录下存在 project.json</div>`;
    return;
  }

  S.project = project;
  S.pages = (project.pages || []).map((p, i) => ({ ...p, _order: i }));

  $('#projectName').textContent = project.name || '未命名项目';
  $('#pageCount').textContent = S.pages.length;
  document.title = `${project.name || '原型'} · 原型工作室`;

  S.pages.forEach((p) => (S.pageStates[p.id] = 'default'));

  await Promise.all(S.pages.map(loadMeta));

  // 初始页
  const q = readHash();
  S.view = q.v === 'canvas' ? 'canvas' : 'single';
  const entry = S.pages.find((p) => p.entry) || S.pages[0];
  S.currentId = (q.p && S.pages.some((p) => p.id === q.p) ? q.p : entry && entry.id) || null;
  if (q.s && S.metas[S.currentId] && S.metas[S.currentId].states.some((x) => x.id === q.s)) {
    S.pageStates[S.currentId] = q.s;
  }

  restoreDraft();
  bindChrome();
  renderTree();
  setView(S.view, true);
  await renderStage();
  renderInspector();
  connectSSE();
  fetchBatches();
}

async function loadMeta(page) {
  try {
    const res = await fetch('/proto/' + page.file, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    const m = text.match(/<script[^>]*id=["']proto-meta["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m) {
      S.metas[page.id] = { id: page.id, title: page.title, states: [{ id: 'default', label: '默认态' }], regions: [], _missing: true };
      return;
    }
    const meta = JSON.parse(m[1]);
    meta.states = meta.states && meta.states.length ? meta.states : [{ id: 'default', label: '默认态' }];
    meta.regions = meta.regions || [];
    S.metas[page.id] = meta;
  } catch (e) {
    S.metas[page.id] = {
      id: page.id,
      title: page.title,
      states: [{ id: 'default', label: '默认态' }],
      regions: [],
      _error: String(e.message)
    };
  }
}

/* ── hash ──────────────────────────────────────────────── */

function readHash() {
  const h = location.hash.replace(/^#/, '');
  const out = {};
  h.split('&').forEach((kv) => {
    if (!kv) return;
    const [k, v] = kv.split('=');
    if (k) out[k] = decodeURIComponent(v || '');
  });
  return out;
}

function writeHash() {
  const parts = [];
  if (S.currentId) parts.push('p=' + encodeURIComponent(S.currentId));
  const st = S.pageStates[S.currentId];
  if (st && st !== 'default') parts.push('s=' + encodeURIComponent(st));
  if (S.view !== 'single') parts.push('v=' + S.view);
  const next = '#' + parts.join('&');
  if (location.hash !== next) history.replaceState(null, '', next || location.pathname);
}

/* ── chrome events ─────────────────────────────────────── */

function bindChrome() {
  $$('#viewSwitch .seg-btn').forEach((b) => {
    b.addEventListener('click', () => setView(b.dataset.view));
  });

  $('#zoomIn').addEventListener('click', () => zoom(0.1));
  $('#zoomOut').addEventListener('click', () => zoom(-0.1));

  $('#annotateBtn').addEventListener('click', () => toggleAnnotate());

  $('#themeBtn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('proto-studio:theme', next);
  });
  const savedTheme = localStorage.getItem('proto-studio:theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);

  // annotate popover
  $('#apClose').addEventListener('click', closePop);
  $('#apSave').addEventListener('click', saveDraft);
  $('#apInput').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') saveDraft();
  });
  $$('#apKinds .kind-chip').forEach((c) => {
    c.addEventListener('click', () => {
      S.pickKind = c.dataset.kind;
      $$('#apKinds .kind-chip').forEach((x) => x.classList.toggle('active', x === c));
    });
  });

  window.addEventListener('message', onFrameMessage);

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input,textarea')) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      toggleAnnotate();
    }
    if (e.key === 'Escape') {
      if (!$('#annotatePop').hidden) closePop();
      else if (S.annotate) toggleAnnotate(false);
    }
    if (S.view === 'single' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      stepPage(e.key === 'ArrowRight' ? 1 : -1);
    }
  });

  window.addEventListener('resize', () => {
    if (S.view === 'single') fitSingle();
  });

  window.addEventListener('hashchange', () => {
    const q = readHash();
    let dirty = false;
    if (q.v && q.v !== S.view) {
      S.view = q.v === 'canvas' ? 'canvas' : 'single';
      $$('#viewSwitch .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === S.view));
      dirty = true;
    }
    if (q.p && q.p !== S.currentId && S.pages.some((p) => p.id === q.p)) {
      S.currentId = q.p;
      dirty = true;
    }
    if (q.s && S.metas[S.currentId]?.states.some((x) => x.id === q.s)) {
      S.pageStates[S.currentId] = q.s;
      dirty = true;
    }
    if (dirty) {
      renderTree();
      renderStage();
      renderInspector();
    } else if (q.s) {
      applyStateTo(q.s);
    }
  });
}

/* ── sidebar ───────────────────────────────────────────── */

function renderTree() {
  const root = $('#pageTree');
  root.innerHTML = '';

  const groups = [];
  const byModule = {};
  S.pages.forEach((p) => {
    const mid = p.module || '_default';
    if (!byModule[mid]) {
      byModule[mid] = { id: mid, label: (S.project.modules || []).find((m) => m.id === mid)?.label || '未分组', pages: [] };
      groups.push(byModule[mid]);
    }
    byModule[mid].pages.push(p);
  });

  groups.forEach((g) => {
    const t = el('div', 'tree-module', `<span>${esc(g.label)}</span><span class="line"></span>`);
    root.appendChild(t);

    g.pages.forEach((p) => {
      const idx = String(p._order + 1).padStart(2, '0');
      const n = el(
        'div',
        'page-item' + (p.id === S.currentId ? ' active' : ''),
        `<span class="idx">${idx}</span>
         <span class="name">${esc(p.title || p.id)}</span>
         <span class="states-n">${(S.metas[p.id]?.states || []).length}</span>`
      );
      n.dataset.pid = p.id;
      n.addEventListener('click', () => {
        S.currentId = p.id;
        S.focusedRegion = null;
        renderTree();
        renderStage();
        renderInspector();
        writeHash();
      });
      root.appendChild(n);
    });
  });
}

/* ── stage ─────────────────────────────────────────────── */

function setView(v, silent) {
  if (S.annotate && v === 'canvas') toggleAnnotate(false);
  S.view = v;
  $$('#viewSwitch .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('#zoomControl').style.visibility = v === 'single' ? 'visible' : 'visible';
  if (!silent) {
    renderStage();
    renderInspector();
    writeHash();
  }
}

async function renderStage() {
  const stage = S.stage;
  stage.innerHTML = '';
  stage.className = 'stage ' + (S.view === 'single' ? 'single' : 'canvas');

  if (!S.pages.length) {
    stage.innerHTML = '<div class="stage-empty">project.json 里还没有页面</div>';
    return;
  }

  if (S.view === 'single') {
    const page = S.pages.find((p) => p.id === S.currentId) || S.pages[0];
    S.currentId = page.id;
    stage.appendChild(buildSingle(page));
    fitSingle();
  } else {
    stage.appendChild(buildCanvas());
    requestAnimationFrame(() => {
      fitCanvas();
      observeCells();
    });
  }
  updateZoomLabel();
}

function buildSingle(page) {
  const meta = S.metas[page.id] || {};
  const scaler = el('div', 'phone-scaler');
  const wrap = el('div', 'phone-wrap');
  const idx = String(page._order + 1).padStart(2, '0');

  const label = el(
    'div',
    'phone-label',
    `<span class="pg-badge">${idx}</span>
     <strong>${esc(page.title || page.id)}</strong>
     <span>· ${esc(moduleLabel(page.module))}</span>
     <span>· ${(meta.states || []).length} 个状态</span>`
  );
  wrap.appendChild(label);

  const phone = el('div', 'phone');
  const screen = el('div', 'phone-screen');
  const frame = document.createElement('iframe');
  frame.setAttribute('title', page.title || page.id);
  frame.src = '/proto/' + page.file;
  frame.dataset.pid = page.id;
  screen.appendChild(frame);
  phone.appendChild(screen);
  phone.appendChild(el('div', 'phone-notch'));
  phone.appendChild(el('div', 'phone-homebar'));
  wrap.appendChild(phone);

  S.frame = frame;
  S.frameReady = false;

  frame.addEventListener('load', () => {
    injectRuntime(frame).then(() => {
      S.frameReady = true;
      applyStateTo(S.pageStates[page.id]);
      if (S.annotate) {
        try {
          frame.contentWindow.__proto?.setAnnotate(true);
        } catch {}
      }
    });
  });

  scaler.appendChild(wrap);
  return scaler;
}

function moduleLabel(mid) {
  return (S.project.modules || []).find((m) => m.id === mid)?.label || '未分组';
}

async function injectRuntime(frame) {
  if (!S.runtimeSrc) return;
  try {
    const win = frame.contentWindow;
    if (win.__proto) return;
    const doc = frame.contentDocument;
    const s = doc.createElement('script');
    s.textContent = S.runtimeSrc;
    (doc.head || doc.documentElement).appendChild(s);
  } catch (e) {
    console.warn('注入运行时失败', e);
  }
}

function applyStateTo(stateId) {
  if (!S.frame || !S.frameReady) return;
  const meta = S.metas[S.currentId];
  const valid = (meta?.states || []).some((s) => s.id === stateId);
  const target = valid ? stateId : (meta?.states?.[0]?.id || 'default');
  S.pageStates[S.currentId] = target;
  try {
    S.frame.contentWindow.__proto?.setState(target);
  } catch {}
  writeHash();
}

/* 单页自动适配 */

function fitSingle() {
  if (S.view !== 'single' || !S.stage) return;
  const availH = S.stage.clientHeight - 48;
  const availW = S.stage.clientWidth - 48;
  const needH = 836 + 34;
  const needW = 399;
  const fit = Math.min(availH / needH, availW / needW, 1);
  S.scale = Math.max(0.4, Math.round(fit * 100) / 100);
  paintScale();
}

function paintScale() {
  const wrap = $('.phone-wrap', S.stage);
  const scaler = $('.phone-scaler', S.stage);
  if (!wrap || !scaler) return;
  const s = S.scale;
  wrap.style.transform = `scale(${s})`;
  scaler.style.width = 399 * s + 'px';
  scaler.style.height = (836 + 34) * s + 'px';
  updateZoomLabel();
}

function zoom(delta) {
  if (S.view === 'single') {
    S.scale = Math.min(1.4, Math.max(0.4, +(S.scale + delta).toFixed(2)));
    paintScale();
  } else {
    S.canvas.z = Math.min(1.6, Math.max(0.3, +(S.canvas.z + delta).toFixed(2)));
    applyCanvasTransform();
    updateZoomLabel();
  }
}

function updateZoomLabel() {
  const v = S.view === 'single' ? S.scale : S.canvas.z;
  $('#zoomVal').textContent = Math.round(v * 100) + '%';
}

/* ── canvas ────────────────────────────────────────────── */

/* 画布：一行一个页面，横向摊开该页面的全部状态；右侧通道画页面跳转关系 */

const CELL_SCALE = 0.52;

function buildCanvas() {
  const plane = el('div', 'canvas-plane');
  const matrix = el('div', 'matrix');
  const edges = collectEdges();
  const titleOf = (id) => S.pages.find((p) => p.id === id)?.title || id;

  S.pages.forEach((page, ri) => {
    const meta = S.metas[page.id] || {};
    const states = meta.states && meta.states.length ? meta.states : [{ id: 'default', label: '默认态' }];
    const outs = edges.filter((e) => e.from === page.id).map((e) => e.to);
    const ins = edges.filter((e) => e.to === page.id).map((e) => e.from);

    const row = el('div', 'matrix-row');
    row.dataset.pid = page.id;

    const flowHtml = [
      ...outs.map((t) => `<span class="flow out" data-go="${esc(t)}"><b>→</b>${esc(titleOf(t))}</span>`),
      ...ins.map((t) => `<span class="flow in" data-go="${esc(t)}"><b>←</b>${esc(titleOf(t))}</span>`)
    ].join('');

    const head = el('div', 'row-head');
    head.innerHTML = `
      <div class="row-top">
        <span class="row-idx">${String(ri + 1).padStart(2, '0')}</span>
        <span class="row-title">${esc(page.title || page.id)}</span>
      </div>
      <div class="row-module">${esc(moduleLabel(page.module))}</div>
      <p class="row-summary">${esc(meta.summary || page.summary || '')}</p>
      <div class="row-tags">
        <span class="row-tag">${states.length} 个状态</span>
        <span class="row-tag">${(meta.regions || []).length} 个功能点</span>
      </div>
      ${flowHtml ? `<div class="row-flows">${flowHtml}</div>` : ''}`;

    $$('.flow', head).forEach((f) => {
      f.addEventListener('mouseenter', () => markRow(f.dataset.go, true));
      f.addEventListener('mouseleave', () => markRow(f.dataset.go, false));
    });

    row.appendChild(head);

    const cells = el('div', 'row-cells');
    states.forEach((st) => {
      const cell = el('div', 'cell');
      cell.dataset.pid = page.id;
      cell.dataset.sid = st.id;

      const tag = el('div', 'cell-tag');
      tag.innerHTML = `<i></i><span>${esc(st.label || st.id)}</span>`;
      if (st.summary) tag.title = st.summary;
      cell.appendChild(tag);

      const frame = el('div', 'frame');
      frame.dataset.src = `/proto/${page.file}?__s=${encodeURIComponent(st.id)}`;
      frame.title = `${page.title || page.id} · ${st.label || st.id}${st.summary ? ' — ' + st.summary : ''}`;
      frame.appendChild(el('div', 'frame-ph'));
      cell.appendChild(frame);

      frame.addEventListener('click', () => {
        if (S.canvas.moved) return;
        S.currentId = page.id;
        S.pageStates[page.id] = st.id;
        S.view = 'single';
        renderTree();
        setView('single');
      });

      cells.appendChild(cell);
    });

    row.appendChild(cells);
    matrix.appendChild(row);
  });

  plane.appendChild(matrix);
  bindCanvasPan();
  return plane;
}

/** 指向某个页面时，把目标行整行点亮，替代几何连线 */
function markRow(pid, on) {
  const row = $(`.matrix-row[data-pid="${pid}"]`, S.stage);
  if (row) row.classList.toggle('target', on);
}

/** 视口内才创建 iframe，避免几十个页面同时加载 */
function observeCells() {
  const plane = $('.canvas-plane', S.stage);
  if (!plane) return;
  if (S.cellObserver) S.cellObserver.disconnect();

  S.cellObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        mountCell(en.target);
        S.cellObserver.unobserve(en.target);
      });
    },
    { root: S.stage, rootMargin: '500px 0px' }
  );

  $$('.cell .frame', plane).forEach((f) => S.cellObserver.observe(f));
}

function mountCell(frame) {
  if (frame.querySelector('iframe')) return;
  const f = document.createElement('iframe');
  f.src = frame.dataset.src;
  f.setAttribute('title', frame.title || '');
  f.addEventListener('load', () => {
    injectRuntime(f).then(() => {
      const pid = frame.closest('.cell')?.dataset.pid;
      const sid = frame.closest('.cell')?.dataset.sid;
      if (pid && sid) S.pageStates[pid] = S.pageStates[pid] || sid;
    });
  });
  frame.appendChild(f);
  frame.classList.add('loaded');
}

function collectEdges() {
  const ids = new Set(S.pages.map((p) => p.id));
  const out = [];
  const seen = new Set();
  S.pages.forEach((p) => {
    const meta = S.metas[p.id] || {};
    (meta.regions || []).forEach((r) => {
      const to = r.nav;
      if (!to || to === p.id || !ids.has(to)) return;
      const key = p.id + '>' + to;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ from: p.id, to });
    });
  });
  return out;
}

function fitCanvas() {
  const plane = $('.canvas-plane', S.stage);
  const matrix = $('.matrix', S.stage);
  if (!plane || !matrix) return;
  const PAD_L = 48;
  const PAD_T = 40;
  const mw = matrix.offsetWidth || 1;
  const mh = matrix.offsetHeight || 1;
  const z = Math.min(1, (S.stage.clientWidth - 72) / mw, (S.stage.clientHeight - 72) / mh);
  S.canvas.z = Math.max(0.25, Math.round(z * 100) / 100);
  // 让矩阵本体居中，左侧连线通道可以移出视口边缘
  const cx = (S.stage.clientWidth - mw * S.canvas.z) / 2 - PAD_L * S.canvas.z;
  S.canvas.x = Math.max(24 - PAD_L * S.canvas.z, cx);
  S.canvas.y = Math.max(20, (S.stage.clientHeight - mh * S.canvas.z) / 2 - PAD_T * S.canvas.z);
  applyCanvasTransform();
  updateZoomLabel();
}

function applyCanvasTransform() {
  const plane = $('.canvas-plane', S.stage);
  if (!plane) return;
  plane.style.transform = `translate(${S.canvas.x}px, ${S.canvas.y}px) scale(${S.canvas.z})`;
}

function bindCanvasPan() {
  if (S.canvasBound) return;
  S.canvasBound = true;
  const stage = S.stage;

  stage.addEventListener('wheel', (e) => {
    if (S.view !== 'canvas') return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const dz = e.deltaY > 0 ? -0.06 : 0.06;
      S.canvas.z = Math.min(1.6, Math.max(0.3, +(S.canvas.z + dz).toFixed(3)));
      applyCanvasTransform();
      updateZoomLabel();
    } else {
      S.canvas.x -= e.deltaX;
      S.canvas.y -= e.deltaY;
      applyCanvasTransform();
    }
  }, { passive: false });

  stage.addEventListener('pointerdown', (e) => {
    if (S.view !== 'canvas') return;
    if (e.button !== 0) return;
    S.canvas.dragging = true;
    S.canvas.moved = false;
    S.canvas.sx = e.clientX;
    S.canvas.sy = e.clientY;
    S.canvas.ox = S.canvas.x;
    S.canvas.oy = S.canvas.y;
    stage.classList.add('dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!S.canvas.dragging) return;
    const dx = e.clientX - S.canvas.sx;
    const dy = e.clientY - S.canvas.sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) S.canvas.moved = true;
    S.canvas.x = S.canvas.ox + dx;
    S.canvas.y = S.canvas.oy + dy;
    applyCanvasTransform();
  });

  window.addEventListener('pointerup', () => {
    if (!S.canvas.dragging) return;
    S.canvas.dragging = false;
    S.stage.classList.remove('dragging');
    setTimeout(() => (S.canvas.moved = false), 30);
  });
}

/* ── frame messages ────────────────────────────────────── */

function onFrameMessage(e) {
  const d = e.data;
  if (!d || d.source !== 'proto') return;

  if (d.type === 'navigate') {
    const to = d.payload.to;
    if (!S.pages.some((p) => p.id === to)) {
      toast(`目标页 ${to} 不在 project.json 中`);
      return;
    }
    S.currentId = to;
    S.focusedRegion = null;
    S.view = 'single';
    renderTree();
    renderStage();
    renderInspector();
    writeHash();
    return;
  }

  if (d.type === 'annotate-pick') {
    openPop(d.payload);
    return;
  }

  if (d.type === 'hit') {
    S.focusedRegion = d.payload.hit;
    paintFocusedRegion();
    return;
  }
}

/* ── inspector ─────────────────────────────────────────── */

function renderInspector() {
  const box = $('#inspector');
  box.innerHTML = '';

  if (S.annotate) {
    renderRevisionPanel(box);
    return;
  }

  const page = S.pages.find((p) => p.id === S.currentId);
  if (!page) {
    box.appendChild(el('div', 'empty-note', '没有选中页面'));
    return;
  }

  const meta = S.metas[page.id] || {};
  const states = meta.states || [];
  const cur = S.pageStates[page.id] || states[0]?.id || 'default';
  const curState = states.find((s) => s.id === cur) || states[0] || {};

  const head = el(
    'div',
    'insp-head',
    `<div class="insp-title">
       <h2>${esc(page.title || page.id)}</h2>
       <span class="badge">${esc(moduleLabel(page.module))}</span>
       <span class="badge">${esc(page.id)}</span>
     </div>
     <div class="insp-sub">${esc(meta.summary || page.summary || '这个页面暂无说明。')}</div>`
  );
  box.appendChild(head);

  // 状态
  const secState = el('div', 'insp-section');
  secState.appendChild(el('div', 'section-label', `<span>状态</span><span>${states.length}</span>`));
  const tags = el('div', 'state-tags');
  states.forEach((s) => {
    const t = el('button', 'state-tag' + (s.id === cur ? ' active' : ''), `<i></i>${esc(s.label || s.id)}`);
    t.addEventListener('click', () => {
      S.pageStates[page.id] = s.id;
      applyStateTo(s.id);
      renderInspector();
    });
    tags.appendChild(t);
  });
  secState.appendChild(tags);

  const detail = el('div', 'state-detail');
  if (curState.enter) detail.appendChild(row('进入', esc(curState.enter)));
  if (curState.data) detail.appendChild(row('数据', esc(curState.data)));
  if (curState.events && curState.events.length) {
    detail.appendChild(row('事件', `<div class="ev-list">${curState.events.map((x) => `<span class="ev">${esc(x)}</span>`).join('')}</div>`));
  }
  if (curState.summary) detail.appendChild(row('说明', esc(curState.summary)));
  if (detail.children.length) secState.appendChild(detail);
  box.appendChild(secState);

  // 功能
  const regions = meta.regions || [];
  const secRegion = el('div', 'insp-section');
  secRegion.appendChild(el('div', 'section-label', `<span>功能标注</span><span>${regions.length}</span>`));

  if (!regions.length) {
    secRegion.appendChild(
      el('div', 'empty-note', meta._missing ? '页面缺少 proto-meta，无法读取功能标注。' : '这个页面还没有标注功能点。')
    );
  } else {
    const list = el('div', 'region-list');
    regions.forEach((r) => {
      const item = el(
        'div',
        'region-item' + (r.hit === S.focusedRegion ? ' focused' : ''),
        `<div class="region-top">
           <span class="type-dot type-${esc(r.type || 'display')}"></span>
           <span class="region-label">${esc(r.label || r.hit)}</span>
           <span class="badge">${esc(TYPE_LABEL[r.type] || r.type || '')}</span>
         </div>
         <div class="region-note">${esc(r.note || '')}</div>
         ${r.rules && r.rules.length ? `<ul class="region-rules">${r.rules.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`
      );
      item.addEventListener('click', () => {
        S.focusedRegion = S.focusedRegion === r.hit ? null : r.hit;
        paintFocusedRegion();
      });
      list.appendChild(item);
    });
    secRegion.appendChild(list);
  }
  box.appendChild(secRegion);

  if (meta._error) {
    const s = el('div', 'insp-section');
    s.appendChild(el('div', 'empty-note', `页面解析失败：${esc(meta._error)}`));
    box.appendChild(s);
  }
}

function row(k, v) {
  return el('div', 'detail-row', `<span class="k">${k}</span><span class="v">${v}</span>`);
}

function paintFocusedRegion() {
  $$('.region-item', $('#inspector')).forEach((n, i) => {
    const regions = S.metas[S.currentId]?.regions || [];
    n.classList.toggle('focused', regions[i] && regions[i].hit === S.focusedRegion);
  });
  try {
    if (S.focusedRegion) S.frame?.contentWindow?.__proto?.focusHit(S.focusedRegion);
    else S.frame?.contentWindow?.__proto?.clearFocus();
  } catch {}
}

/* ── annotate ──────────────────────────────────────────── */

function toggleAnnotate(force) {
  const next = typeof force === 'boolean' ? force : !S.annotate;
  if (next && S.view !== 'single') {
    setView('single', true);
    renderStage();
  }
  S.annotate = next;
  $('#annotateBtn').classList.toggle('active', next);
  S.focusedRegion = null;
  try {
    S.frame?.contentWindow?.__proto?.setAnnotate(next);
  } catch {}
  if (!next) closePop();
  renderInspector();
  updateBadge();
}

function updateBadge() {
  const b = $('#draftBadge');
  b.hidden = S.draft.length === 0;
  b.textContent = S.draft.length;
}

function openPop(payload) {
  if (!payload) return;
  S.pendingPick = payload;
  const page = S.pages.find((p) => p.id === S.currentId);
  $('#apTarget').textContent = `${page?.title || ''} · ${payload.label || payload.selector}`;
  $('#apInput').value = '';
  $('#apKinds').querySelectorAll('.kind-chip').forEach((c) => c.classList.toggle('active', c.dataset.kind === S.pickKind));

  const pop = $('#annotatePop');
  pop.hidden = false;

  const fr = S.frame.getBoundingClientRect();
  const x = fr.left + payload.rect.x * S.scale;
  const y = fr.top + payload.rect.y * S.scale + payload.rect.h * S.scale + 10;

  const w = 288;
  const left = Math.min(window.innerWidth - w - 12, Math.max(12, x));
  let top = y;
  const h = pop.offsetHeight || 210;
  if (top + h > window.innerHeight - 12) {
    top = Math.max(12, fr.top + payload.rect.y * S.scale - h - 10);
  }
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';

  setTimeout(() => $('#apInput').focus(), 30);
}

function closePop() {
  $('#annotatePop').hidden = true;
  S.pendingPick = null;
}

function saveDraft() {
  const comment = $('#apInput').value.trim();
  if (!comment) {
    $('#apInput').focus();
    return;
  }
  const p = S.pendingPick;
  const page = S.pages.find((x) => x.id === S.currentId);
  S.draft.push({
    pageId: page?.id || '',
    pageTitle: page?.title || '',
    state: p.state || S.pageStates[page?.id] || 'default',
    selector: p.selector,
    hit: p.hit,
    label: p.label,
    text: p.text,
    outerHTML: p.outerHTML,
    rect: p.rect,
    comment,
    kind: S.pickKind,
    createdAt: new Date().toISOString()
  });
  persistDraft();
  updateBadge();
  closePop();
  renderInspector();
  toast('已加入修订建议库');
}

function persistDraft() {
  try {
    localStorage.setItem(LS_DRAFT, JSON.stringify(S.draft));
  } catch {}
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(LS_DRAFT);
    if (raw) S.draft = JSON.parse(raw) || [];
  } catch {
    S.draft = [];
  }
  updateBadge();
}

/* ── revision panel ────────────────────────────────────── */

function renderRevisionPanel(box) {
  const page = S.pages.find((p) => p.id === S.currentId);

  box.appendChild(
    el(
      'div',
      'insp-head',
      `<div class="insp-title"><h2>修订建议</h2><span class="badge">${esc(page?.title || '')}</span></div>
       <div class="insp-sub">开启状态下，点击原型里的元素即可添加修改建议。</div>`
    )
  );

  const secDraft = el('div', 'insp-section');
  secDraft.appendChild(
    el(
      'div',
      'rev-hint',
      `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.6"><path d="M12 3v18M3 12h18"/></svg>
       <span>在左侧原型里点任意元素，写下你希望怎么改。可以跨页面累积，最后一次性提交。</span>`
    )
  );

  const label = el('div', 'section-label', `<span>待提交</span><span>${S.draft.length}</span>`);
  secDraft.appendChild(label);

  if (!S.draft.length) {
    secDraft.appendChild(el('div', 'empty-note', '还没有建议。点击原型里的元素开始标注。'));
  } else {
    S.draft.forEach((d, i) => {
      const item = el(
        'div',
        'draft-item',
        `<div class="dt-head">
           <span class="badge">${esc(KIND_LABEL[d.kind] || '修改')}</span>
           <span class="dt-page">${esc(d.pageTitle)}</span>
           <span class="badge">${esc(d.label || d.selector)}</span>
         </div>
         <div class="dt-text">${esc(d.comment)}</div>`
      );
      const rm = el('button', 'icon-btn sm dt-rm', '×');
      rm.title = '移除';
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        S.draft.splice(i, 1);
        persistDraft();
        updateBadge();
        renderInspector();
      });
      item.appendChild(rm);
      item.addEventListener('click', () => {
        if (d.pageId && d.pageId !== S.currentId) {
          S.currentId = d.pageId;
          renderTree();
          renderStage();
          setTimeout(() => {
            S.frame?.contentWindow?.__proto?.focusHit(d.hit);
          }, 500);
        } else {
          S.frame?.contentWindow?.__proto?.focusHit(d.hit);
        }
      });
      secDraft.appendChild(item);
    });
  }
  box.appendChild(secDraft);

  // 已提交
  if (S.batches.length) {
    const secSub = el('div', 'insp-section');
    const total = S.batches.reduce((n, b) => n + (b.items || []).length, 0);
    secSub.appendChild(el('div', 'section-label', `<span>已提交待处理</span><span>${total}</span>`));
    S.batches.slice().reverse().forEach((b) => {
      const item = el(
        'div',
        'batch-item',
        `<div class="batch-head"><span>${esc((b.items || []).length)} 条</span><span>${esc(fmtTime(b.createdAt))}</span></div>
         <ul>${(b.items || []).map((it) => `<li>${esc(it.pageTitle)} · ${esc(it.label || it.selector)} — ${esc(it.comment)}</li>`).join('')}</ul>`
      );
      secSub.appendChild(item);
    });
    box.appendChild(secSub);
  }

  const bar = el(
    'div',
    'commit-bar',
    `<span class="sum">${S.draft.length ? `${S.draft.length} 条待提交` : '暂无待提交'}</span>`
  );
  const commit = el('button', 'btn btn-primary', '提交修订');
  commit.disabled = !S.draft.length;
  commit.addEventListener('click', commitRevisions);
  bar.appendChild(commit);
  box.appendChild(bar);
}

function fmtTime(iso) {
  try {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch {
    return '';
  }
}

async function commitRevisions() {
  if (!S.draft.length) return;
  const btn = $('.commit-bar .btn-primary');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '提交中…';
  }
  const batchId = 'rev-' + Date.now();
  try {
    const res = await fetch('/api/revisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ batchId, project: S.project?.name || '', items: S.draft })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '提交失败');
    S.draft = [];
    persistDraft();
    updateBadge();
    toast(`已提交 ${data.count} 条修订建议，Agent 可以读取了`);
    renderInspector();
    fetchBatches();
  } catch (e) {
    toast('提交失败：' + e.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = '提交修订';
    }
  }
}

async function fetchBatches() {
  try {
    const res = await fetch('/api/revisions');
    const data = await res.json();
    S.batches = data.batches || [];
    if (S.annotate) renderInspector();
    else updateBatchBadge();
  } catch {}
}

function updateBatchBadge() {
  updateBadge();
}

/* ── SSE ───────────────────────────────────────────────── */

function connectSSE() {
  if (!window.EventSource) return;
  const es = new EventSource('/api/events');

  es.addEventListener('hello', () => setConn(true));
  es.addEventListener('revision', (ev) => {
    try {
      const batch = JSON.parse(ev.data);
      S.batches.push(batch);
      if (S.annotate) renderInspector();
      toast(`收到 ${batch.items?.length || 0} 条修订建议`);
    } catch {}
  });
  es.onerror = () => setConn(false);
  es.onopen = () => setConn(true);
}

function setConn(on) {
  const n = $('#connState');
  n.classList.toggle('off', !on);
  n.querySelector('span').textContent = on ? '已连接' : '已断开';
}

/* ── misc ──────────────────────────────────────────────── */

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => (t.hidden = true), 220);
  }, 2400);
}

function stepPage(delta) {
  const i = S.pages.findIndex((p) => p.id === S.currentId);
  const next = S.pages[(i + delta + S.pages.length) % S.pages.length];
  if (!next) return;
  S.currentId = next.id;
  S.focusedRegion = null;
  renderTree();
  renderStage();
  renderInspector();
  writeHash();
}

boot();
