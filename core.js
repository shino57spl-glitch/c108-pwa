(function (global) {
  'use strict';

  const STORAGE_VERSION = 1;
  const SKIP_REASONS = ['不明', '後回し', '完売'];
  const MAX_UNDO = 20;

  function nowIso(now) {
    return (now instanceof Date ? now : new Date(now || Date.now())).toISOString();
  }

  function makeId(prefix, index) {
    return `${prefix || 'item'}-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeRoute(rows) {
    const used = new Set();
    return rows.map((row, index) => {
      let id = String(row.id || '').trim() || makeId('route', index + 1);
      while (used.has(id)) id = `${id}-${index + 1}`;
      used.add(id);
      const orderNumber = Number(row.order);
      return {
        id,
        order: Number.isFinite(orderNumber) ? orderNumber : index + 1,
        type: String(row.type || 'サークル').trim() || 'サークル',
        placement: String(row.placement || '').trim(),
        name: String(row.name || `項目 ${index + 1}`).trim() || `項目 ${index + 1}`,
        memo: String(row.memo || '').trim(),
        unplanned: Boolean(row.unplanned),
        arrivedAt: row.arrivedAt || null,
        collectedAt: row.collectedAt || null,
        queueCount: row.queueCount === 0 || row.queueCount ? String(row.queueCount) : '',
        skipped: Boolean(row.skipped),
        skipReason: SKIP_REASONS.includes(row.skipReason) ? row.skipReason : '不明',
        skipHistory: Array.isArray(row.skipHistory) ? row.skipHistory.slice(-10) : []
      };
    }).sort((a, b) => a.order - b.order);
  }

  function createState(route) {
    return {
      version: STORAGE_VERSION,
      startedAt: null,
      activeItemId: null,
      cursor: 0,
      unplannedCounter: 0,
      route: normalizeRoute(route || []),
      undo: [],
      lastAction: null,
      updatedAt: nowIso()
    };
  }

  function normalizeState(input) {
    if (!input || !Array.isArray(input.route)) throw new Error('有効な巡回データではありません。');
    const state = createState(input.route);
    state.startedAt = input.startedAt || null;
    state.activeItemId = input.activeItemId || null;
    state.cursor = Number.isInteger(input.cursor) ? Math.max(0, input.cursor) : 0;
    state.unplannedCounter = Number(input.unplannedCounter) || 0;
    state.undo = Array.isArray(input.undo) ? input.undo.slice(-MAX_UNDO) : [];
    state.lastAction = input.lastAction || null;
    state.updatedAt = input.updatedAt || nowIso();
    return state;
  }

  function snapshot(state) {
    return {
      startedAt: state.startedAt,
      activeItemId: state.activeItemId,
      cursor: state.cursor,
      unplannedCounter: state.unplannedCounter,
      route: state.route.map(item => ({ ...item, skipHistory: item.skipHistory.slice() }))
    };
  }

  function restoreSnapshot(state, saved) {
    state.startedAt = saved.startedAt || null;
    state.activeItemId = saved.activeItemId || null;
    state.cursor = Number.isInteger(saved.cursor) ? saved.cursor : 0;
    state.unplannedCounter = Number(saved.unplannedCounter) || 0;
    state.route = normalizeRoute(saved.route || []);
    state.updatedAt = nowIso();
    return state;
  }

  function findItem(state, id) {
    const index = state.route.findIndex(item => item.id === id);
    if (index < 0) throw new Error('対象の項目が見つかりません。');
    return { item: state.route[index], index };
  }

  function ensureStarted(state, time) {
    if (!state.startedAt) state.startedAt = time;
  }

  function applyAction(state, action, date) {
    const time = nowIso(date);
    if (!action || !action.type) throw new Error('操作が指定されていません。');
    let label = '';

    const itemActionTypes = ['arrive', 'collect', 'skip', 'cycle-skip', 'set-queue', 'clear-arrival', 'clear-collected', 'clear-skip', 'set-time'];
    if (itemActionTypes.includes(action.type)) findItem(state, action.id);
    if (action.type === 'set-queue') {
      const value = String(action.value ?? '').trim();
      if (value !== '' && (!/^\d{1,5}$/.test(value) || Number(value) > 99999)) {
        throw new Error('列人数は0〜99999の整数で入力してください。');
      }
    }
    if (action.type === 'set-time') {
      if (!['arrivedAt', 'collectedAt'].includes(action.field)) throw new Error('変更できない時刻です。');
      if (action.value && Number.isNaN(new Date(action.value).getTime())) throw new Error('時刻の形式が正しくありません。');
    }

    if (action.type !== 'undo') {
      state.undo.push({ label: action.label || action.type, saved: snapshot(state) });
      state.undo = state.undo.slice(-MAX_UNDO);
    }

    switch (action.type) {
      case 'start':
        ensureStarted(state, time);
        label = '巡回開始';
        break;
      case 'arrive': {
        const { item, index } = findItem(state, action.id);
        ensureStarted(state, time);
        item.arrivedAt = time;
        item.skipped = false;
        state.activeItemId = item.id;
        state.cursor = Math.max(state.cursor, index);
        label = `${item.name} 到着`;
        break;
      }
      case 'collect': {
        const { item, index } = findItem(state, action.id);
        ensureStarted(state, time);
        if (!item.arrivedAt) item.arrivedAt = time;
        item.collectedAt = time;
        item.skipped = false;
        if (state.activeItemId === item.id) state.activeItemId = null;
        state.cursor = Math.max(state.cursor, index + 1);
        label = `${item.name} 回収`;
        break;
      }
      case 'skip': {
        const { item, index } = findItem(state, action.id);
        ensureStarted(state, time);
        if (!item.skipped) {
          item.skipReason = '不明';
          item.skipHistory.push({ at: time, reason: item.skipReason });
          item.skipHistory = item.skipHistory.slice(-10);
        }
        item.skipped = true;
        if (state.activeItemId === item.id) state.activeItemId = null;
        state.cursor = Math.max(state.cursor, index + 1);
        label = `${item.name} スキップ`;
        break;
      }
      case 'cycle-skip': {
        const { item } = findItem(state, action.id);
        const current = SKIP_REASONS.indexOf(item.skipReason);
        item.skipReason = SKIP_REASONS[(current + 1) % SKIP_REASONS.length];
        if (item.skipped && item.skipHistory.length) {
          item.skipHistory[item.skipHistory.length - 1].reason = item.skipReason;
        }
        label = `${item.name} ${item.skipReason}`;
        break;
      }
      case 'set-queue': {
        const { item } = findItem(state, action.id);
        const value = String(action.value ?? '').trim();
        item.queueCount = value;
        label = `${item.name} 列人数変更`;
        break;
      }
      case 'clear-arrival': {
        const { item } = findItem(state, action.id);
        item.arrivedAt = null;
        item.collectedAt = null;
        if (state.activeItemId === item.id) state.activeItemId = null;
        label = `${item.name} 到着取消`;
        break;
      }
      case 'clear-collected': {
        const { item } = findItem(state, action.id);
        item.collectedAt = null;
        if (item.arrivedAt) state.activeItemId = item.id;
        label = `${item.name} 回収取消`;
        break;
      }
      case 'clear-skip': {
        const { item } = findItem(state, action.id);
        item.skipped = false;
        label = `${item.name} スキップ解除`;
        break;
      }
      case 'set-time': {
        const { item } = findItem(state, action.id);
        const parsed = action.value ? new Date(action.value) : null;
        item[action.field] = parsed ? parsed.toISOString() : null;
        if (action.field === 'collectedAt' && item.collectedAt && !item.arrivedAt) item.arrivedAt = item.collectedAt;
        label = `${item.name} 時刻修正`;
        break;
      }
      case 'add-unplanned': {
        ensureStarted(state, time);
        state.unplannedCounter += 1;
        const order = state.route.reduce((max, item) => Math.max(max, item.order), 0) + 1;
        const item = normalizeRoute([{
          id: makeId('unplanned', state.unplannedCounter),
          order,
          type: 'サークル',
          placement: '予定外',
          name: `予定外 #${state.unplannedCounter}`,
          memo: '帰宅後に詳細を復元',
          unplanned: true,
          arrivedAt: time
        }])[0];
        state.route.push(item);
        state.activeItemId = item.id;
        state.cursor = state.route.length - 1;
        label = `${item.name} 到着`;
        break;
      }
      default:
        state.undo.pop();
        throw new Error('未対応の操作です。');
    }

    state.lastAction = label;
    state.updatedAt = time;
    return state;
  }

  function undo(state) {
    const entry = state.undo.pop();
    if (!entry) return null;
    restoreSnapshot(state, entry.saved);
    state.lastAction = `取消: ${entry.label}`;
    return entry.label;
  }

  function itemStatus(item) {
    if (item.collectedAt) return 'done';
    if (item.skipped) return 'skipped';
    if (item.arrivedAt) return 'arrived';
    return 'pending';
  }

  function currentItem(state) {
    if (state.activeItemId) {
      const active = state.route.find(item => item.id === state.activeItemId);
      if (active && !active.collectedAt && !active.skipped) return active;
    }
    for (let i = Math.min(state.cursor, state.route.length); i < state.route.length; i += 1) {
      const item = state.route[i];
      if (!item.collectedAt && !item.skipped) return item;
    }
    return null;
  }

  function nextItems(state, current, limit) {
    const count = limit || 2;
    const start = current ? state.route.findIndex(item => item.id === current.id) + 1 : state.cursor;
    return state.route.slice(Math.max(0, start)).filter(item => !item.collectedAt && !item.skipped).slice(0, count);
  }

  function parseCsv(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (quoted) {
        if (char === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"') quoted = true;
      else if (char === ',') { row.push(field); field = ''; }
      else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
      else field += char;
    }
    if (field.length || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
    if (!rows.length) throw new Error('CSVが空です。');
    const headers = rows.shift().map(value => value.trim().toLowerCase());
    const aliases = {
      id: ['id', '識別子'],
      order: ['order', 'sequence', '順番', '順序'],
      type: ['type', '種別'],
      placement: ['placement', '配置', 'スペース'],
      name: ['name', 'circle_name', 'サークル名', '名称', 'account'],
      memo: ['memo', '表示用メモ', 'メモ', 'note']
    };
    const find = key => aliases[key].map(name => headers.indexOf(name)).find(index => index >= 0);
    const indexes = Object.fromEntries(Object.keys(aliases).map(key => [key, find(key)]));
    if (indexes.name === undefined || indexes.name < 0) throw new Error('「サークル名」または「name」列が必要です。');
    const parsed = rows.filter(values => values.some(value => value.trim())).map((values, index) => ({
      id: indexes.id >= 0 ? values[indexes.id] : '',
      order: indexes.order >= 0 ? values[indexes.order] : index + 1,
      type: indexes.type >= 0 ? values[indexes.type] : 'サークル',
      placement: indexes.placement >= 0 ? values[indexes.placement] : '',
      name: values[indexes.name],
      memo: indexes.memo >= 0 ? values[indexes.memo] : ''
    }));
    if (!parsed.length) throw new Error('CSVにデータ行がありません。');
    return normalizeRoute(parsed);
  }

  function csvCell(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function exportCsv(state) {
    const headers = ['順番', '種別', '配置', 'サークル名', '表示用メモ', '予定外', '状態', '到着時刻', '回収時刻', '滞在秒', '列人数', 'スキップ理由', 'スキップ履歴'];
    const lines = state.route.map(item => {
      const stay = item.arrivedAt && item.collectedAt
        ? Math.max(0, Math.round((new Date(item.collectedAt) - new Date(item.arrivedAt)) / 1000)) : '';
      return [item.order, item.type, item.placement, item.name, item.memo, item.unplanned ? '1' : '0',
        itemStatus(item), item.arrivedAt || '', item.collectedAt || '', stay, item.queueCount,
        item.skipped ? item.skipReason : '', item.skipHistory.map(entry => `${entry.at}:${entry.reason}`).join(' | ')
      ].map(csvCell).join(',');
    });
    return '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
  }

  global.C108Core = {
    STORAGE_VERSION, SKIP_REASONS, MAX_UNDO, normalizeRoute, createState, normalizeState,
    snapshot, restoreSnapshot, applyAction, undo, itemStatus, currentItem, nextItems,
    parseCsv, exportCsv, nowIso
  };
})(typeof window !== 'undefined' ? window : globalThis);
