// =====================================================
// myhub - Personal life hub PWA
// =====================================================

// ---------- Database ----------
const db = new Dexie('myhub');
db.version(1).stores({
  tasks: '++id, done, due, createdAt, updatedAt',
  notes: '++id, updatedAt, *tags',
  diary: '++id, &date, updatedAt',
  meta: '&key'
});

// ---------- Helpers ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0'), min = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${h}:${min}`;
};
const fmtDay = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const toast = (msg, ms = 1800) => {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
};

// ---------- State ----------
let state = {
  currentTab: 'tasks',
  taskFilter: 'open',
  taskSearch: '',
  noteSearch: '',
  noteTagFilter: '',
  diarySearch: '',
  ghConfig: null,
  syncTimer: null,
  syncing: false
};

// ---------- Settings (localStorage) ----------
const settings = {
  get: (k, def = null) => {
    try { return JSON.parse(localStorage.getItem(`myhub:${k}`)) ?? def; } catch { return def; }
  },
  set: (k, v) => localStorage.setItem(`myhub:${k}`, JSON.stringify(v)),
  remove: (k) => localStorage.removeItem(`myhub:${k}`)
};

// ---------- Theme ----------
function applyTheme() {
  const pref = settings.get('theme', 'auto');
  let theme = pref;
  if (pref === 'auto') {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
  $('#theme-toggle').textContent = theme === 'dark' ? '☀️' : '🌙';
}
$('#theme-toggle').addEventListener('click', () => {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  settings.set('theme', next);
  $('#theme-select').value = next;
  applyTheme();
});
$('#theme-select').addEventListener('change', (e) => {
  settings.set('theme', e.target.value);
  applyTheme();
});

// ---------- Tabs ----------
function switchTab(name) {
  state.currentTab = name;
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
  $$('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  const titles = { tasks: 'タスク', notes: 'メモ', diary: '日記', settings: '設定' };
  $('#page-title').textContent = titles[name];
  $('#fab').style.display = name === 'settings' ? 'none' : 'block';
  if (name === 'tasks') renderTasks();
  if (name === 'notes') renderNotes();
  if (name === 'diary') renderDiary();
}
$$('nav.tabs button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));

// ---------- Modal ----------
function openModal(title, bodyHtml, actions) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml;
  const actEl = $('#modal-actions');
  actEl.innerHTML = '';
  actions.forEach((a) => {
    const btn = document.createElement('button');
    btn.textContent = a.label;
    if (a.primary) btn.classList.add('primary');
    if (a.danger) btn.classList.add('danger');
    btn.addEventListener('click', async () => {
      const r = await a.onClick?.();
      if (r !== false) closeModal();
    });
    actEl.appendChild(btn);
  });
  $('#modal').classList.add('show');
}
function closeModal() { $('#modal').classList.remove('show'); }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

// =====================================================
// Tasks
// =====================================================
async function renderTasks() {
  const all = await db.tasks.orderBy('createdAt').reverse().toArray();
  const q = state.taskSearch.toLowerCase();
  const todayStr = today();
  const filtered = all.filter((t) => {
    if (q && !(t.title?.toLowerCase().includes(q) || t.notes?.toLowerCase().includes(q))) return false;
    switch (state.taskFilter) {
      case 'open': return !t.done;
      case 'done': return t.done;
      case 'today': return !t.done && t.due && t.due.slice(0, 10) === todayStr;
      case 'overdue': return !t.done && t.due && t.due.slice(0, 10) < todayStr;
      default: return true;
    }
  });
  filtered.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.due && b.due) return a.due.localeCompare(b.due);
    if (a.due) return -1;
    if (b.due) return 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  const list = $('#task-list');
  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty">タスクがありません<br><span class="small">右下の + ボタンで追加</span></div>`;
    return;
  }
  list.innerHTML = filtered.map((t) => `
    <div class="list-item ${t.done ? 'done' : ''}" data-id="${t.id}">
      <div class="checkbox ${t.done ? 'checked' : ''}" data-toggle="${t.id}">${t.done ? '✓' : ''}</div>
      <div class="flex-col">
        <div class="title">${escapeHtml(t.title)}</div>
        <div class="meta">
          ${t.due ? `<span class="tag ${!t.done && t.due.slice(0,10) < todayStr ? 'overdue' : ''}">📅 ${escapeHtml(t.due.slice(0,16).replace('T',' '))}</span>` : ''}
          ${t.priority ? `<span class="tag">優先: ${escapeHtml(t.priority)}</span>` : ''}
          ${t.notes ? `<span class="small">📝</span>` : ''}
        </div>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.checkbox').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = +el.dataset.toggle;
      const t = await db.tasks.get(id);
      await db.tasks.update(id, { done: !t.done, updatedAt: now() });
      scheduleSync();
      renderTasks();
    });
  });
  list.querySelectorAll('.list-item').forEach((el) => {
    el.addEventListener('click', () => editTask(+el.dataset.id));
  });
}
$('#task-search').addEventListener('input', (e) => { state.taskSearch = e.target.value; renderTasks(); });
$('#task-filter').addEventListener('change', (e) => { state.taskFilter = e.target.value; renderTasks(); });

function taskFormHtml(t = {}) {
  return `
    <input id="f-title" placeholder="タスク内容" value="${escapeHtml(t.title || '')}">
    <label class="muted small">期限</label>
    <input id="f-due" type="datetime-local" value="${t.due ? t.due.slice(0,16) : ''}">
    <label class="muted small">優先度</label>
    <select id="f-priority">
      <option value="">なし</option>
      <option value="高" ${t.priority === '高' ? 'selected' : ''}>高</option>
      <option value="中" ${t.priority === '中' ? 'selected' : ''}>中</option>
      <option value="低" ${t.priority === '低' ? 'selected' : ''}>低</option>
    </select>
    <label class="muted small">メモ</label>
    <textarea id="f-notes" placeholder="詳細メモ">${escapeHtml(t.notes || '')}</textarea>
  `;
}
function readTaskForm() {
  return {
    title: $('#f-title').value.trim(),
    due: $('#f-due').value ? new Date($('#f-due').value).toISOString() : null,
    priority: $('#f-priority').value || null,
    notes: $('#f-notes').value.trim() || null
  };
}
async function newTask() {
  openModal('新しいタスク', taskFormHtml(), [
    { label: 'キャンセル', onClick: () => {} },
    { label: '追加', primary: true, onClick: async () => {
      const data = readTaskForm();
      if (!data.title) { toast('タスク内容を入力してください'); return false; }
      await db.tasks.add({ ...data, done: false, createdAt: now(), updatedAt: now() });
      scheduleSync();
      renderTasks();
    }}
  ]);
}
async function editTask(id) {
  const t = await db.tasks.get(id);
  if (!t) return;
  openModal('タスクを編集', taskFormHtml(t), [
    { label: '削除', danger: true, onClick: async () => {
      if (!confirm('削除しますか？')) return false;
      await db.tasks.delete(id);
      scheduleSync();
      renderTasks();
    }},
    { label: 'キャンセル', onClick: () => {} },
    { label: '保存', primary: true, onClick: async () => {
      const data = readTaskForm();
      if (!data.title) { toast('タスク内容を入力してください'); return false; }
      await db.tasks.update(id, { ...data, updatedAt: now() });
      scheduleSync();
      renderTasks();
    }}
  ]);
}

// =====================================================
// Notes
// =====================================================
async function renderNotes() {
  const all = await db.notes.orderBy('updatedAt').reverse().toArray();
  // Update tag filter
  const tags = [...new Set(all.flatMap((n) => n.tags || []))].sort();
  const sel = $('#note-tag-filter');
  const cur = sel.value;
  sel.innerHTML = '<option value="">すべてのタグ</option>' + tags.map((t) => `<option value="${escapeHtml(t)}">#${escapeHtml(t)}</option>`).join('');
  sel.value = tags.includes(cur) ? cur : '';
  state.noteTagFilter = sel.value;

  const q = state.noteSearch.toLowerCase();
  const filtered = all.filter((n) => {
    if (q && !(n.title?.toLowerCase().includes(q) || n.body?.toLowerCase().includes(q))) return false;
    if (state.noteTagFilter && !(n.tags || []).includes(state.noteTagFilter)) return false;
    return true;
  });
  const list = $('#note-list');
  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty">メモがありません<br><span class="small">右下の + ボタンで追加</span></div>`;
    return;
  }
  list.innerHTML = filtered.map((n) => `
    <div class="list-item" data-id="${n.id}">
      <div class="flex-col">
        <div class="title">${escapeHtml(n.title || '(無題)')}</div>
        <div class="note-preview">${escapeHtml((n.body || '').slice(0, 200))}</div>
        <div class="meta">
          ${(n.tags || []).map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}
          <span class="small">${fmtDate(n.updatedAt)}</span>
        </div>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.list-item').forEach((el) => {
    el.addEventListener('click', () => editNote(+el.dataset.id));
  });
}
$('#note-search').addEventListener('input', (e) => { state.noteSearch = e.target.value; renderNotes(); });
$('#note-tag-filter').addEventListener('change', (e) => { state.noteTagFilter = e.target.value; renderNotes(); });

function noteFormHtml(n = {}) {
  return `
    <input id="f-title" placeholder="タイトル" value="${escapeHtml(n.title || '')}">
    <label class="muted small">タグ (カンマ区切り)</label>
    <input id="f-tags" placeholder="例: 仕事, アイデア" value="${escapeHtml((n.tags || []).join(', '))}">
    <label class="muted small">本文 (Markdown対応)</label>
    <textarea id="f-body" placeholder="メモ本文..." style="min-height:200px;">${escapeHtml(n.body || '')}</textarea>
  `;
}
function readNoteForm() {
  return {
    title: $('#f-title').value.trim(),
    tags: $('#f-tags').value.split(',').map((s) => s.trim()).filter(Boolean),
    body: $('#f-body').value.trim()
  };
}
async function newNote() {
  openModal('新しいメモ', noteFormHtml(), [
    { label: 'キャンセル', onClick: () => {} },
    { label: '追加', primary: true, onClick: async () => {
      const data = readNoteForm();
      if (!data.title && !data.body) { toast('内容を入力してください'); return false; }
      await db.notes.add({ ...data, createdAt: now(), updatedAt: now() });
      scheduleSync();
      renderNotes();
    }}
  ]);
}
async function editNote(id) {
  const n = await db.notes.get(id);
  if (!n) return;
  openModal('メモを編集', noteFormHtml(n), [
    { label: '削除', danger: true, onClick: async () => {
      if (!confirm('削除しますか？')) return false;
      await db.notes.delete(id);
      scheduleSync();
      renderNotes();
    }},
    { label: 'キャンセル', onClick: () => {} },
    { label: '保存', primary: true, onClick: async () => {
      const data = readNoteForm();
      if (!data.title && !data.body) { toast('内容を入力してください'); return false; }
      await db.notes.update(id, { ...data, updatedAt: now() });
      scheduleSync();
      renderNotes();
    }}
  ]);
}

// =====================================================
// Diary
// =====================================================
async function renderDiary() {
  const all = await db.diary.orderBy('date').reverse().toArray();
  const q = state.diarySearch.toLowerCase();
  const filtered = all.filter((d) => !q || d.body?.toLowerCase().includes(q) || d.mood?.toLowerCase().includes(q));
  const list = $('#diary-list');
  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty">日記がありません</div>`;
    return;
  }
  list.innerHTML = filtered.map((d) => `
    <div class="list-item" data-date="${escapeHtml(d.date)}">
      <div class="flex-col">
        <div class="title">${escapeHtml(d.date)} ${d.mood ? `<span class="tag">${escapeHtml(d.mood)}</span>` : ''}</div>
        <div class="note-preview">${escapeHtml((d.body || '').slice(0, 200))}</div>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.list-item').forEach((el) => {
    el.addEventListener('click', () => editDiary(el.dataset.date));
  });
}
$('#diary-search').addEventListener('input', (e) => { state.diarySearch = e.target.value; renderDiary(); });
$('#diary-today-btn').addEventListener('click', () => editDiary(today()));

function diaryFormHtml(d = {}) {
  return `
    <label class="muted small">日付</label>
    <input id="f-date" type="date" value="${escapeHtml(d.date || today())}">
    <label class="muted small">気分</label>
    <select id="f-mood">
      ${['', '😀 最高', '🙂 良い', '😐 普通', '😕 悪い', '😢 最悪'].map((m) => `<option value="${escapeHtml(m)}" ${d.mood === m ? 'selected' : ''}>${escapeHtml(m || '指定なし')}</option>`).join('')}
    </select>
    <label class="muted small">本文</label>
    <textarea id="f-body" placeholder="今日のできごと、感じたこと..." style="min-height:240px;">${escapeHtml(d.body || '')}</textarea>
  `;
}
async function editDiary(date) {
  const d = await db.diary.get({ date }) || { date };
  openModal(`日記: ${date}`, diaryFormHtml(d), [
    ...(d.id ? [{ label: '削除', danger: true, onClick: async () => {
      if (!confirm('削除しますか？')) return false;
      await db.diary.delete(d.id);
      scheduleSync();
      renderDiary();
    }}] : []),
    { label: 'キャンセル', onClick: () => {} },
    { label: '保存', primary: true, onClick: async () => {
      const data = {
        date: $('#f-date').value,
        mood: $('#f-mood').value || null,
        body: $('#f-body').value.trim(),
        updatedAt: now()
      };
      if (!data.body) { toast('本文を入力してください'); return false; }
      const existing = await db.diary.get({ date: data.date });
      if (existing) {
        await db.diary.update(existing.id, data);
      } else {
        await db.diary.add({ ...data, createdAt: now() });
      }
      scheduleSync();
      renderDiary();
    }}
  ]);
}

// =====================================================
// FAB - context-aware add button
// =====================================================
$('#fab').addEventListener('click', () => {
  if (state.currentTab === 'tasks') newTask();
  else if (state.currentTab === 'notes') newNote();
  else if (state.currentTab === 'diary') editDiary(today());
});

// =====================================================
// AI integration (Claude.ai)
// =====================================================
async function copyAndOpenClaude(prompt) {
  try {
    await navigator.clipboard.writeText(prompt);
    toast('プロンプトをコピーしました。Claudeを開きます');
  } catch {
    toast('コピーに失敗しました。手動でコピーしてください');
  }
  window.open('https://claude.ai/new', '_blank', 'noopener');
}

$('#task-ai-btn').addEventListener('click', async () => {
  const tasks = await db.tasks.where('done').equals(0).toArray().catch(async () => {
    const all = await db.tasks.toArray();
    return all.filter((t) => !t.done);
  });
  const list = tasks.map((t) => `- ${t.title}${t.due ? ` (期限: ${t.due.slice(0,16).replace('T',' ')})` : ''}${t.priority ? ` [優先: ${t.priority}]` : ''}${t.notes ? `\n  メモ: ${t.notes}` : ''}`).join('\n');
  const prompt = `以下は私の未完了タスク一覧です。優先度・期限・所要時間を考慮して、今日取り組むべきタスクを3つ選び、理由と推奨着手順序を教えてください。残りのタスクについても、いつ取り組むのが良いか提案してください。\n\n# タスク一覧\n${list || '(なし)'}\n\n# 出力\n- 今日のおすすめ3つ (理由付き)\n- 着手順序\n- 残りタスクのスケジュール提案`;
  copyAndOpenClaude(prompt);
});

$('#note-ai-btn').addEventListener('click', async () => {
  const notes = await db.notes.orderBy('updatedAt').reverse().limit(20).toArray();
  const list = notes.map((n) => `## ${n.title || '(無題)'} ${(n.tags || []).map((t) => `#${t}`).join(' ')}\n${n.body || ''}`).join('\n\n---\n\n');
  const prompt = `以下は私の最近のメモです。共通するテーマや気づき、行動に移すべきアイデアを抽出してください。関連性の高いメモ同士もまとめて教えてください。\n\n# メモ一覧\n${list || '(なし)'}\n\n# 出力\n- 共通テーマ\n- 注目すべきアイデア\n- 関連メモのグルーピング\n- 次のアクション提案`;
  copyAndOpenClaude(prompt);
});

$('#diary-ai-btn').addEventListener('click', async () => {
  const recent = await db.diary.orderBy('date').reverse().limit(14).toArray();
  const list = recent.reverse().map((d) => `## ${d.date} ${d.mood || ''}\n${d.body || ''}`).join('\n\n');
  const prompt = `以下は私の最近の日記です。気分の変化、繰り返し出てくるテーマ、健康・人間関係・仕事の傾向を分析してください。最後に、いま私が大切にすべきことを3つ提案してください。\n\n# 日記\n${list || '(なし)'}\n\n# 出力\n- 全体所感\n- 気分の傾向\n- 繰り返しテーマ\n- 大切にすべきこと3つ`;
  copyAndOpenClaude(prompt);
});

// =====================================================
// GitHub sync
// =====================================================
function loadGhConfig() {
  state.ghConfig = settings.get('gh');
  if (state.ghConfig) {
    $('#gh-owner').value = state.ghConfig.owner || '';
    $('#gh-repo').value = state.ghConfig.repo || '';
    $('#gh-branch').value = state.ghConfig.branch || 'main';
    $('#gh-token').value = state.ghConfig.token || '';
  }
  updateSyncIndicator();
}
function updateSyncIndicator(status) {
  const el = $('#sync-status');
  el.className = 'sync-indicator ' + (status || '');
  const labels = { ok: '同期OK', error: 'エラー', syncing: '同期中', '': state.ghConfig ? '待機' : '未設定' };
  el.querySelector('.label').textContent = labels[status || ''] ?? '';
  const last = settings.get('gh:lastSync');
  if (last) $('#gh-last-sync').textContent = `最終同期: ${fmtDate(last)}`;
}
$('#gh-save-btn').addEventListener('click', () => {
  state.ghConfig = {
    owner: $('#gh-owner').value.trim(),
    repo: $('#gh-repo').value.trim(),
    branch: ($('#gh-branch').value.trim() || 'main'),
    token: $('#gh-token').value.trim()
  };
  if (!state.ghConfig.owner || !state.ghConfig.repo || !state.ghConfig.token) {
    toast('オーナー・リポジトリ・トークンは必須です');
    return;
  }
  settings.set('gh', state.ghConfig);
  toast('保存しました');
  updateSyncIndicator();
});

const GH_FILE = 'data.json';
async function ghHeaders() {
  return {
    'Accept': 'application/vnd.github+json',
    'Authorization': `Bearer ${state.ghConfig.token}`,
    'X-GitHub-Api-Version': '2022-11-28'
  };
}
async function ghGetFile() {
  const { owner, repo, branch } = state.ghConfig;
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${GH_FILE}?ref=${branch}`;
  const res = await fetch(url, { headers: await ghHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  const content = atob(json.content.replace(/\n/g, ''));
  const data = JSON.parse(decodeURIComponent(escape(content)));
  return { sha: json.sha, data };
}
async function ghPutFile(data, sha) {
  const { owner, repo, branch } = state.ghConfig;
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${GH_FILE}`;
  const content = btoa(unescape(encodeURIComponent(JSON.stringify(data, null, 2))));
  const body = {
    message: `myhub sync ${now()}`,
    content,
    branch,
    ...(sha ? { sha } : {})
  };
  const res = await fetch(url, { method: 'PUT', headers: { ...(await ghHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`PUT failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function exportData() {
  return {
    version: 1,
    exportedAt: now(),
    tasks: await db.tasks.toArray(),
    notes: await db.notes.toArray(),
    diary: await db.diary.toArray()
  };
}
async function importData(data, mode = 'merge') {
  if (!data || data.version !== 1) throw new Error('Unsupported data version');
  if (mode === 'replace') {
    await db.tasks.clear(); await db.notes.clear(); await db.diary.clear();
  }
  await mergeRecords(db.tasks, data.tasks || []);
  await mergeRecords(db.notes, data.notes || []);
  await mergeRecords(db.diary, data.diary || [], 'date');
}
async function mergeRecords(table, records, naturalKey = null) {
  for (const r of records) {
    if (naturalKey) {
      const ex = await table.get({ [naturalKey]: r[naturalKey] });
      if (ex) {
        if ((r.updatedAt || '') > (ex.updatedAt || '')) {
          await table.update(ex.id, { ...r, id: ex.id });
        }
      } else {
        const { id, ...rest } = r;
        await table.add(rest);
      }
    } else {
      const ex = r.id ? await table.get(r.id) : null;
      if (ex) {
        if ((r.updatedAt || '') > (ex.updatedAt || '')) {
          await table.update(ex.id, r);
        }
      } else {
        const { id, ...rest } = r;
        await table.add(rest);
      }
    }
  }
}

async function pullFromGitHub() {
  if (!state.ghConfig?.token) { toast('GitHub設定が未完了です'); return; }
  if (state.syncing) return;
  state.syncing = true;
  updateSyncIndicator('syncing');
  try {
    const got = await ghGetFile();
    if (got) {
      await importData(got.data, 'merge');
      settings.set('gh:sha', got.sha);
      toast('取得しました');
    } else {
      toast('リモートにデータがありません');
    }
    settings.set('gh:lastSync', now());
    updateSyncIndicator('ok');
    if (state.currentTab === 'tasks') renderTasks();
    if (state.currentTab === 'notes') renderNotes();
    if (state.currentTab === 'diary') renderDiary();
  } catch (e) {
    console.error(e);
    toast('取得失敗: ' + e.message);
    updateSyncIndicator('error');
  }
  state.syncing = false;
}

async function pushToGitHub() {
  if (!state.ghConfig?.token) { toast('GitHub設定が未完了です'); return; }
  if (state.syncing) return;
  state.syncing = true;
  updateSyncIndicator('syncing');
  try {
    let sha = settings.get('gh:sha');
    if (!sha) {
      const got = await ghGetFile().catch(() => null);
      sha = got?.sha;
    }
    const data = await exportData();
    const res = await ghPutFile(data, sha);
    settings.set('gh:sha', res.content.sha);
    settings.set('gh:lastSync', now());
    toast('送信しました');
    updateSyncIndicator('ok');
  } catch (e) {
    console.error(e);
    if (String(e.message).includes('409') || String(e.message).includes('"sha"')) {
      // Conflict: pull then retry
      try {
        const got = await ghGetFile();
        if (got) await importData(got.data, 'merge');
        settings.set('gh:sha', got?.sha);
        const data = await exportData();
        const res = await ghPutFile(data, got?.sha);
        settings.set('gh:sha', res.content.sha);
        settings.set('gh:lastSync', now());
        toast('競合解決の上、送信しました');
        updateSyncIndicator('ok');
      } catch (e2) {
        toast('送信失敗: ' + e2.message);
        updateSyncIndicator('error');
      }
    } else {
      toast('送信失敗: ' + e.message);
      updateSyncIndicator('error');
    }
  }
  state.syncing = false;
}

function scheduleSync() {
  if (!state.ghConfig?.token) return;
  clearTimeout(state.syncTimer);
  state.syncTimer = setTimeout(() => pushToGitHub(), 3000);
}

$('#gh-pull-btn').addEventListener('click', pullFromGitHub);
$('#gh-push-btn').addEventListener('click', pushToGitHub);

// ---------- Export / Import ----------
$('#export-btn').addEventListener('click', async () => {
  const data = await exportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `myhub-${today()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('エクスポートしました');
});
$('#import-btn').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    await importData(data, 'merge');
    toast('インポートしました');
    if (state.currentTab === 'tasks') renderTasks();
    if (state.currentTab === 'notes') renderNotes();
    if (state.currentTab === 'diary') renderDiary();
    scheduleSync();
  } catch (err) {
    toast('インポート失敗: ' + err.message);
  }
  e.target.value = '';
});
$('#clear-btn').addEventListener('click', async () => {
  if (!confirm('ローカルの全データを削除します。よろしいですか？\n(GitHub同期済みデータは残ります)')) return;
  await db.tasks.clear();
  await db.notes.clear();
  await db.diary.clear();
  toast('削除しました');
  if (state.currentTab === 'tasks') renderTasks();
  if (state.currentTab === 'notes') renderNotes();
  if (state.currentTab === 'diary') renderDiary();
});

// =====================================================
// Init
// =====================================================
async function init() {
  // Theme
  $('#theme-select').value = settings.get('theme', 'auto');
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // GitHub
  loadGhConfig();

  // Auto-pull on start if configured
  if (state.ghConfig?.token) {
    pullFromGitHub();
  }

  // Initial render
  switchTab('tasks');
}

init();
