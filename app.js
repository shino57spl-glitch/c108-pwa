(function () {
  'use strict';

  const Core = window.C108Core;
  const STORAGE_KEY = 'c108-route-recorder-v1';
  const DEFAULT_ROUTE = [
    { id: 'sample-1', order: 1, type: '行動', placement: '東入口', name: '入場', memo: 'サンプル項目' },
    { id: 'sample-2', order: 2, type: 'サークル', placement: '東A01a', name: 'サンプルサークルA', memo: '新刊セット' },
    { id: 'sample-3', order: 3, type: 'サークル', placement: '東B12b', name: 'サンプルサークルB', memo: '' },
    { id: 'sample-4', order: 4, type: '移動', placement: '東→西', name: '東西移動', memo: '移動開始・完了を記録' },
    { id: 'sample-5', order: 5, type: 'サークル', placement: '西め34a', name: 'サンプルサークルC', memo: '完売注意' }
  ];

  let state = loadState();
  let currentView = 'main';
  let routeFilter = 'all';
  let noticeTimer = null;

  const $ = selector => document.querySelector(selector);
  const $$ = selector => Array.from(document.querySelectorAll(selector));

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? Core.normalizeState(JSON.parse(saved)) : Core.createState(DEFAULT_ROUTE);
    } catch (error) {
      console.error(error);
      return Core.createState(DEFAULT_ROUTE);
    }
  }

  function saveState() {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      $('#save-status').textContent = '保存済み';
      $('#save-status').classList.remove('error');
      return true;
    } catch (error) {
      console.error(error);
      $('#save-status').textContent = '保存失敗';
      $('#save-status').classList.add('error');
      showNotice('端末内への保存に失敗しました。すぐにJSON出力してください。', true);
      return false;
    }
  }

  function showNotice(message, error) {
    const notice = $('#notice');
    notice.textContent = message;
    notice.classList.toggle('error', Boolean(error));
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 8000 : 2800);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
  }

  function formatTime(value, seconds) {
    if (!value) return '未記録';
    const date = new Date(value);
    return new Intl.DateTimeFormat('ja-JP', {
      hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, hour12: false
    }).format(date);
  }

  function formatDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    const pad = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function duration(item) {
    if (!item.arrivedAt) return '';
    const end = item.collectedAt ? new Date(item.collectedAt) : new Date();
    const seconds = Math.max(0, Math.round((end - new Date(item.arrivedAt)) / 1000));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${minutes}:${String(rest).padStart(2, '0')}`;
  }

  function isCircle(item) {
    return !/移動|行動|入場|待機/.test(item.type);
  }

  function actionLabels(item) {
    return isCircle(item) ? { arrive: '到着', collect: '回収', skip: 'スキップ' }
      : { arrive: '開始', collect: '完了', skip: '省略' };
  }

  function statusLabel(item) {
    const status = Core.itemStatus(item);
    if (status === 'done') return isCircle(item) ? '回収済み' : '完了';
    if (status === 'arrived') return isCircle(item) ? '到着中' : '進行中';
    if (status === 'skipped') return `スキップ・${item.skipReason}`;
    return '未記録';
  }

  function itemHeading(item) {
    return `<div class="item-title-row">
      <span class="order-badge">${escapeHtml(item.unplanned ? `外${item.unplannedSequence}` : item.order)}</span>
      <div><p class="placement">${escapeHtml(item.placement || item.type)}</p><h3>${escapeHtml(item.name)}</h3></div>
    </div>${item.memo ? `<p class="memo">${escapeHtml(item.memo)}</p>` : ''}`;
  }

  function currentCard(item) {
    const labels = actionLabels(item);
    const status = Core.itemStatus(item);
    const arrived = Boolean(item.arrivedAt);
    return `<article class="current-card status-${status}">
      <div class="card-kicker"><span>現在の項目</span><span class="status-pill">${statusLabel(item)}</span></div>
      ${itemHeading(item)}
      ${arrived ? `<div class="live-stats">
        <div><span>到着</span><strong>${formatTime(item.arrivedAt, true)}</strong></div>
        <div><span>経過</span><strong>${duration(item)}</strong></div>
      </div>` : ''}
      ${isCircle(item) && arrived ? `<label class="queue-field"><span>概算列人数</span>
        <span class="queue-input"><input data-queue-id="${escapeHtml(item.id)}" type="number" inputmode="numeric" min="0" max="99999" placeholder="空欄可" value="${escapeHtml(item.queueCount)}"><b>人</b></span>
      </label>` : ''}
      <div class="primary-actions ${arrived ? 'arrived' : ''}">
        ${!arrived ? `<button type="button" class="action action-arrive" data-item-action="arrive" data-id="${escapeHtml(item.id)}">${labels.arrive}</button>` : ''}
        ${arrived && !item.collectedAt ? `<button type="button" class="action action-collect" data-item-action="collect" data-id="${escapeHtml(item.id)}">${labels.collect}</button>` : ''}
        ${!item.collectedAt ? `<button type="button" class="action action-skip" data-item-action="skip" data-id="${escapeHtml(item.id)}">${labels.skip}</button>` : ''}
      </div>
      ${item.skipped ? `<button type="button" class="skip-reason" data-item-action="cycle-skip" data-id="${escapeHtml(item.id)}">理由: ${escapeHtml(item.skipReason)}（タップで変更）</button>` : ''}
    </article>`;
  }

  function renderMain() {
    const current = Core.currentItem(state);
    $('#start-panel').hidden = Boolean(state.startedAt);
    const section = $('#current-section');
    if (current) section.innerHTML = currentCard(current);
    else {
      const unresolved = state.route.filter(item => !item.collectedAt && !item.skipped).length;
      section.innerHTML = `<div class="empty-state"><strong>${unresolved ? '後続の予定はありません' : '予定ルートを完走しました'}</strong>
        <p>${unresolved ? `前方に未記録が${unresolved}件あります。全ルートから再開できます。` : '必要なら予定外到着を記録できます。'}</p></div>`;
    }

    const next = Core.nextItems(state, current, 2);
    $('#next-list').innerHTML = next.length ? next.map(item => `<button type="button" class="next-item" data-jump-id="${escapeHtml(item.id)}">
      <span class="next-order">${escapeHtml(item.unplanned ? `外${item.unplannedSequence}` : item.order)}</span><span><b>${escapeHtml(item.placement || item.type)}</b>${escapeHtml(item.name)}</span><span aria-hidden="true">›</span>
    </button>`).join('') : '<p class="muted next-empty">次の予定はありません</p>';
    const done = state.route.filter(item => item.collectedAt).length;
    $('#progress-label').textContent = `${done} / ${state.route.length} 回収・完了`;
    const lastUndo = state.undo[state.undo.length - 1];
    $('#undo').disabled = !lastUndo;
    $('#undo-label').textContent = lastUndo ? lastUndo.label : '戻せる操作はありません';
  }

  function routeCard(item) {
    const status = Core.itemStatus(item);
    const labels = actionLabels(item);
    return `<details class="route-card status-${status}" data-status="${status}" data-item-id="${escapeHtml(item.id)}">
      <summary>
        <span class="order-badge">${escapeHtml(item.unplanned ? `外${item.unplannedSequence}` : item.order)}</span>
        <span class="route-summary"><b>${escapeHtml(item.placement || item.type)}</b><strong>${escapeHtml(item.name)}</strong><small>${statusLabel(item)}</small></span>
        <span class="details-arrow" aria-hidden="true">⌄</span>
      </summary>
      <div class="route-details">
        ${item.memo ? `<p class="memo">${escapeHtml(item.memo)}</p>` : ''}
        <div class="quick-actions">
          ${!item.arrivedAt ? `<button type="button" class="small-action arrive" data-item-action="arrive" data-id="${escapeHtml(item.id)}">${labels.arrive}</button>` : ''}
          ${item.arrivedAt && !item.collectedAt ? `<button type="button" class="small-action collect" data-item-action="collect" data-id="${escapeHtml(item.id)}">${labels.collect}</button>` : ''}
          ${!item.collectedAt && !item.skipped ? `<button type="button" class="small-action skip" data-item-action="skip" data-id="${escapeHtml(item.id)}">${labels.skip}</button>` : ''}
          ${item.skipped ? `<button type="button" class="small-action reason" data-item-action="cycle-skip" data-id="${escapeHtml(item.id)}">${escapeHtml(item.skipReason)} →</button>` : ''}
        </div>
        ${isCircle(item) ? `<label class="edit-field"><span>概算列人数</span><input data-queue-id="${escapeHtml(item.id)}" type="number" inputmode="numeric" min="0" max="99999" value="${escapeHtml(item.queueCount)}" placeholder="空欄"></label>` : ''}
        <label class="edit-field"><span>${labels.arrive}時刻</span><input data-time-id="${escapeHtml(item.id)}" data-time-field="arrivedAt" type="datetime-local" step="1" value="${formatDateTime(item.arrivedAt)}"></label>
        <label class="edit-field"><span>${labels.collect}時刻</span><input data-time-id="${escapeHtml(item.id)}" data-time-field="collectedAt" type="datetime-local" step="1" value="${formatDateTime(item.collectedAt)}"></label>
        <div class="correction-actions">
          ${item.collectedAt ? `<button type="button" data-item-action="clear-collected" data-id="${escapeHtml(item.id)}">${labels.collect}取消</button>` : ''}
          ${item.arrivedAt ? `<button type="button" data-item-action="clear-arrival" data-id="${escapeHtml(item.id)}">${labels.arrive}取消</button>` : ''}
          ${item.skipped ? `<button type="button" data-item-action="clear-skip" data-id="${escapeHtml(item.id)}">スキップ解除</button>` : ''}
        </div>
        ${item.skipHistory.length ? `<p class="history-note">過去のスキップ: ${item.skipHistory.map(entry => `${formatTime(entry.at, true)} ${escapeHtml(entry.reason)}`).join(' / ')}</p>` : ''}
      </div>
    </details>`;
  }

  function renderRoute() {
    const openIds = new Set($$('.route-card[open]').map(card => card.dataset.itemId));
    let items = Core.displayRoute(state);
    if (routeFilter === 'open') items = items.filter(item => !item.collectedAt && !item.skipped);
    if (routeFilter === 'done') items = items.filter(item => item.collectedAt);
    if (routeFilter === 'skipped') items = items.filter(item => item.skipped);
    $('#route-list').innerHTML = items.length ? items.map(routeCard).join('') : '<div class="empty-state">該当する項目はありません。</div>';
    $$('.route-card').forEach(card => { if (openIds.has(card.dataset.itemId)) card.open = true; });
    $('#route-count').textContent = `${items.length}件`;
    $$('.filter-chip').forEach(button => button.classList.toggle('active', button.dataset.filter === routeFilter));
  }

  function renderData() {
    $('#summary-start').textContent = state.startedAt ? formatTime(state.startedAt, true) : '未開始';
    $('#summary-done').textContent = `${state.route.filter(item => item.collectedAt).length}件`;
    $('#summary-skip').textContent = `${state.route.filter(item => item.skipped).length}件`;
    $('#summary-open').textContent = `${state.route.filter(item => !item.collectedAt && !item.skipped).length}件`;
  }

  function render() {
    updateClock();
    renderMain();
    renderRoute();
    renderData();
  }

  function updateClock() {
    $('#clock').textContent = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  }

  function perform(action, message) {
    try {
      Core.applyAction(state, action);
      saveState();
      render();
      if (message) showNotice(message);
    } catch (error) {
      showNotice(error.message || '操作に失敗しました。', true);
    }
  }

  function switchView(view) {
    currentView = view;
    $$('.view').forEach(section => { section.hidden = section.id !== `view-${view}`; });
    $$('.nav-button').forEach(button => {
      const active = button.dataset.view === view;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  function download(name, contents, mime) {
    const blob = new Blob([contents], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function stamp() {
    const date = new Date();
    const pad = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
  }

  async function readFile(file) {
    if (!file) throw new Error('ファイルが選択されていません。');
    return file.text();
  }

  document.addEventListener('click', event => {
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) { switchView(viewButton.dataset.view); return; }
    const filter = event.target.closest('[data-filter]');
    if (filter) { routeFilter = filter.dataset.filter; renderRoute(); return; }
    const itemAction = event.target.closest('[data-item-action]');
    if (itemAction) {
      const type = itemAction.dataset.itemAction;
      perform({ type, id: itemAction.dataset.id, label: itemAction.textContent.trim() });
      return;
    }
    const jump = event.target.closest('[data-jump-id]');
    if (jump) {
      switchView('route');
      setTimeout(() => {
        const card = $(`.route-card summary`);
        const target = $$(`.route-card`).find(el => el.querySelector(`[data-id="${CSS.escape(jump.dataset.jumpId)}"]`));
        if (target) { target.open = true; target.scrollIntoView({ block: 'center' }); }
        else if (card) card.scrollIntoView({ block: 'center' });
      }, 0);
    }
  });

  document.addEventListener('change', event => {
    if (event.target.matches('[data-queue-id]')) {
      perform({ type: 'set-queue', id: event.target.dataset.queueId, value: event.target.value, label: '列人数変更' });
    }
    if (event.target.matches('[data-time-id]')) {
      perform({ type: 'set-time', id: event.target.dataset.timeId, field: event.target.dataset.timeField, value: event.target.value, label: '時刻修正' });
    }
  });

  $('#add-unplanned').addEventListener('click', () => perform({ type: 'add-unplanned', label: '予定外到着' }, '予定外の到着を記録しました。'));
  $('#undo').addEventListener('click', () => {
    const label = Core.undo(state);
    if (!label) return;
    saveState(); render(); showNotice(`「${label}」を戻しました。`);
  });
  $('[data-action="start"]').addEventListener('click', () => perform({ type: 'start', label: '巡回開始' }, '巡回を開始しました。'));

  $('#export-csv').addEventListener('click', () => download(`c108_log_${stamp()}.csv`, Core.exportCsv(state), 'text/csv;charset=utf-8'));
  $('#export-json').addEventListener('click', () => download(`c108_backup_${stamp()}.json`, JSON.stringify(state, null, 2), 'application/json'));

  $('#csv-input').addEventListener('change', async event => {
    try {
      const text = await readFile(event.target.files[0]);
      const route = Core.parseCsv(text);
      if (!window.confirm(`${route.length}件のルートを読み込み、現在の記録を置き換えます。よろしいですか？`)) return;
      state = Core.createState(route);
      saveState(); render(); switchView('main'); showNotice(`${route.length}件のルートを読み込みました。`);
    } catch (error) { showNotice(error.message || 'CSVを読み込めませんでした。', true); }
    finally { event.target.value = ''; }
  });

  $('#json-input').addEventListener('change', async event => {
    try {
      const text = await readFile(event.target.files[0]);
      const restored = Core.normalizeState(JSON.parse(text));
      if (!window.confirm('現在の記録をJSONバックアップで置き換えます。よろしいですか？')) return;
      state = restored;
      saveState(); render(); switchView('main'); showNotice('JSONバックアップを復元しました。');
    } catch (error) { showNotice(error.message || 'JSONを復元できませんでした。', true); }
    finally { event.target.value = ''; }
  });

  window.addEventListener('pagehide', saveState);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(() => { updateClock(); if (currentView === 'main') renderMain(); }, 60000);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch(error => console.error('Service Worker:', error)));
  }

  render();
})();
