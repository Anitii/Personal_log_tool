// Task detail sheet: bottom sheet on phones, centered on tablets, inspector on desktop.
import {
  STATUS, WEEKDAYS, clampSubsToParent, fitParentToSubs, fmtRange, isDone, makeSub, makeTask, newId, occursOn, percent, repeatLabel, setDone, statusOf,
  subDoneOn, subStatusOf, todayStr, toggleSubOn, toggleSubDone, subChildren, orderSubs, insertSub, removeSub, leafSubs,
} from './core.js';
import { commit, completeTask, deleteTask, getProject, getTask, state, touch } from './store.js';
import { actions, changes, colorRowHTML, enters, esc, icon, inputs } from './ui.js';
import { offerFinish } from './views.js';
import { driveIdFrom, fileBadge } from './project.js';
import { gcalConnected, googleCall, isOutdatedScript } from './gcal.js';

let current = null; // { id, isNew }
let panelClose = null;
const openSubs = new Set();

const sheet = () => document.getElementById('sheet');
const task = () => (current ? getTask(current.id) : null);

function save(fn) {
  const t = task();
  if (!t) return;
  commit(() => {
    fn(t);
    touch(t);
  });
  refreshMeta();
}

function subsHTML(t) {
  const today = todayStr();
  return t.subtasks.map((s) => {
    const open = openSubs.has(s.id);
    const child = !!s.parent;
    const sibs = t.subtasks.filter((x) => x.parent === s.parent);
    const i = sibs.indexOf(s);
    const kids = child ? [] : subChildren(t, s.id);
    const lastOfBlock = child ? t.subtasks[t.subtasks.indexOf(s) + 1]?.parent !== s.parent : !kids.length;
    const parentId = child ? s.parent : s.id;
    const st = subStatusOf(s, today, t);
    // A repeating subtask's check here is today's, when it happens today.
    const daily = !!s.repeat && occursOn(s, today, t);
    const done = daily ? subDoneOn(s, today) : s.done;
    const sid = `data-sid="${esc(s.id)}"`;
    const repeatOptions = [['', '不重複'], ['daily', '每天'], ['weekly', '每週指定星期'], ['every', '每隔幾天']]
      .map(([v, label]) => `<option value="${v}" ${s.repeat === v ? 'selected' : ''}>${label}</option>`).join('');
    const days = s.repeat === 'weekly' ? `<div class="row form-row tight weekday-pick" role="group" aria-label="重複的星期">${WEEKDAYS.map((d, i) => {
      const on = s.repeatDays.includes(i);
      return `<button type="button" class="${on ? 'on' : ''}" data-act="sheet-sub-day" ${sid} data-d="${i}" aria-pressed="${on}">${d}</button>`;
    }).join('')}</div>` : '';
    const every = s.repeat === 'every'
      ? `<label class="row form-row tight"><span class="form-label">每隔幾天</span><input type="number" min="1" max="365" inputmode="numeric" class="field-num" value="${s.repeatEvery}" data-ch="sheet-sub-every" ${sid}></label>`
      : '';
    // The add-a-child field opens under a first-level item's block (after its children).
    const addChild = addChildFor === parentId && lastOfBlock
      ? `<div class="row sub add-sub lvl2"><span class="add-mark">${icon.plus}</span>
          <input id="sheet-child-add" type="text" class="bare" placeholder="新增下一層，按 Enter" enterkeyhint="done" data-enter="sheet-child-add" data-sid="${esc(parentId)}" aria-label="新增下一層子任務" maxlength="300"></div>`
      : '';
    return `<div class="sub-edit ${done ? 'is-done' : ''} ${child ? 'lvl2' : kids.length ? 'has-kids' : ''}" data-sid="${esc(s.id)}">
      <div class="row sub">
        <button type="button" class="check small ${done ? 'on' : ''}" data-act="sheet-sub-toggle" ${sid} ${daily ? `data-date="${today}"` : ''} role="checkbox" aria-checked="${done}" aria-label="${daily ? '完成今天的這一次' : '完成子任務'}"></button>
        <input type="text" class="bare sub-title" value="${esc(s.title)}" placeholder="${child ? '下一層子任務' : '子任務名稱'}" data-in="sheet-sub-title" ${sid} aria-label="子任務名稱" maxlength="300">
        ${child ? '' : `<button type="button" class="icon-btn sub-add-child" data-act="sheet-child-open" ${sid} aria-label="在「${esc(s.title)}」底下新增下一層" title="新增下一層">${icon.plus}</button>`}
        <button type="button" class="date-chip btn-chip ${st === 'late' ? 'late' : ''}" data-act="sheet-sub-more" ${sid} aria-expanded="${open}">${esc(s.repeat ? repeatLabel(s) : s.start || s.end ? fmtRange(s.start, s.end) : child ? '同上層' : fmtRange(s.start, s.end))}</button>
      </div>
      ${open ? `<div class="sub-more">
        <label class="row form-row tight"><span class="form-label">開始</span><input type="date" class="field-date" value="${esc(s.start || '')}" data-ch="sheet-sub-start" data-sid="${esc(s.id)}"></label>
        <label class="row form-row tight"><span class="form-label">結束</span><input type="date" class="field-date" value="${esc(s.end || '')}" data-ch="sheet-sub-end" data-sid="${esc(s.id)}"></label>
        ${child || kids.length ? '' : `<label class="row form-row tight"><span class="form-label">重複</span><select class="field-select" data-ch="sheet-sub-repeat" ${sid} aria-label="重複">${repeatOptions}</select></label>`}
        ${days}${every}
        ${s.repeat ? `<p class="form-hint sub-hint">只會出現在符合的日子，每一天分開打勾。${s.done ? '' : `<button type="button" class="text-btn" data-act="sheet-sub-end-series" ${sid}>整個結束</button>`}</p>` : ''}
        <div class="row form-row tight"><input type="text" class="bare" value="${esc(s.notes)}" placeholder="子任務備註" data-in="sheet-sub-notes" data-sid="${esc(s.id)}" aria-label="子任務備註"></div>
        <div class="sub-tools">
          <button type="button" class="icon-btn" data-act="sheet-sub-move" data-sid="${esc(s.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="上移">${icon.up}</button>
          <button type="button" class="icon-btn" data-act="sheet-sub-move" data-sid="${esc(s.id)}" data-dir="1" ${i === sibs.length - 1 ? 'disabled' : ''} aria-label="下移">${icon.down}</button>
          <button type="button" class="icon-btn danger" data-act="sheet-sub-delete" data-sid="${esc(s.id)}" aria-label="${kids.length ? '刪除子任務和它的下一層' : '刪除子任務'}">${icon.trash}</button>
        </div>
      </div>` : ''}
    </div>${addChild}`;
  }).join('');
}

// Which first-level subtask has its "add a child" field open.
let addChildFor = '';

// Swaps a subtask with its neighbour at the same level; a parent moves with its children.
function moveSub(t, id, dir) {
  const s = t.subtasks.find((x) => x.id === id);
  if (!s) return;
  const sibs = t.subtasks.filter((x) => x.parent === s.parent);
  const i = sibs.indexOf(s);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  const others = t.subtasks.filter((x) => x.parent !== s.parent);
  t.subtasks = orderSubs(s.parent ? [...others, ...sibs] : [...sibs, ...others]);
}

// Links and Google Drive files of a task, edited in place inside the sheet.
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function attachHTML(t) {
  const links = t.links.map((l, i) => `<div class="row form-row sheet-att">
      <a class="att-main" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon.link}<span>${esc(l.title || hostOf(l.url))}</span><small>${esc(hostOf(l.url))}</small></a>
      <button type="button" class="icon-btn danger" data-act="sheet-link-delete" data-i="${i}" aria-label="移除連結">${icon.x}</button>
    </div>`).join('');
  const files = t.files.map((f, i) => `<div class="row form-row sheet-att">
      <a class="att-main" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${fileBadge(f.mime)}<span>${esc(f.name || '雲端硬碟檔案')}</span></a>
      <button type="button" class="icon-btn danger" data-act="sheet-file-delete" data-i="${i}" aria-label="移除檔案">${icon.x}</button>
    </div>`).join('');
  return links + files;
}

function renderAttach() {
  const t = task();
  const host = document.getElementById('sheet-attach');
  if (t && host) host.innerHTML = attachHTML(t);
}

function renderSubs() {
  const t = task();
  const host = document.getElementById('sheet-subs');
  if (t && host) host.innerHTML = subsHTML(t);
}

function refreshMeta() {
  const t = task();
  if (!t) return;
  const st = statusOf(t, todayStr());
  const pct = percent(t);
  const root = sheet();
  const pill = root.querySelector('#sheet-status');
  pill.className = `pill s-${STATUS[st].cls}`;
  pill.textContent = t.archivedAt ? `${STATUS[st].label}・已封存` : STATUS[st].label;
  const slider = root.querySelector('#sheet-progress');
  slider.value = pct;
  slider.disabled = t.subtasks.length > 0;
  slider.style.setProperty('--pct', `${pct}%`);
  root.querySelector('#sheet-pct').textContent = `${pct}%`;
  root.querySelector('#sheet-progress-hint').hidden = t.subtasks.length === 0;
  root.querySelector('#sheet-done').checked = isDone(t);
  const leaves = leafSubs(t);
  root.querySelector('#sheet-sub-count').textContent = leaves.length ? `${leaves.filter((s) => s.done).length}/${leaves.length}` : '';
  // Dates can change from a subtask edit; leave alone whichever field is being edited.
  for (const [sel, val] of [['#sheet-start', t.start], ['#sheet-end', t.end]]) {
    const input = root.querySelector(sel);
    if (input !== document.activeElement) input.value = val || '';
  }
}

export function openTask(id, { isNew = false, focusSub } = {}) {
  const t = getTask(id);
  if (!t) return;
  current = { id, isNew };
  panelClose = null;
  openSubs.clear();
  addChildFor = '';
  if (focusSub) openSubs.add(focusSub);
  const prioLabels = ['無', '低', '中', '高'];
  const projectOptions = ['<option value="">未分類</option>']
    .concat(state.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === t.projectId ? 'selected' : ''}>${esc(p.name)}</option>`))
    .join('');

  const root = sheet();
  root.innerHTML = `<div class="sheet-inner">
    <div class="grabber" data-grab aria-hidden="true"><i></i></div>
    <div class="sheet-bar">
      <span id="sheet-status" class="pill"></span>
      <button type="button" class="text-btn strong" data-act="sheet-close">完成</button>
    </div>
    <div class="sheet-scroll">
      <div class="card title-card">
        <textarea id="sheet-title" class="title-input" rows="1" placeholder="任務名稱" data-in="sheet-title" data-enter="sheet-title-enter" aria-label="任務名稱" maxlength="300">${esc(t.title)}</textarea>
      </div>

      <div class="card">
        <label class="row form-row"><span class="form-label">專案</span>
          <select class="field-select" data-ch="sheet-project" aria-label="專案">${projectOptions}</select></label>
        <div class="row form-row"><span class="form-label">優先度</span>
          <div class="seg" role="group" aria-label="優先度">${prioLabels.map((l, i) =>
            `<button type="button" class="${t.priority === i ? 'on' : ''}" data-act="sheet-priority" data-v="${i}" aria-pressed="${t.priority === i}">${l}</button>`).join('')}</div></div>
        <label class="row form-row"><span class="form-label">休閒</span><input type="checkbox" class="switch" data-ch="sheet-leisure" ${t.leisure ? 'checked' : ''} aria-describedby="leisure-hint"></label>
      </div>
      <p class="group-foot" id="leisure-hint">休閒的任務照樣可以排進時間表，但不算進「已排」的工作時間和本週負荷。</p>

      <h3 class="group-head in-sheet">顏色</h3>
      <div class="card pad">${colorRowHTML({ value: t.color, target: 'task', id: t.id, auto: true })}</div>
      <p class="group-foot">預設跟隨專案的顏色。優先度設為「高」的任務，月曆上每天都算最重要。</p>

      <div class="card sheet-gap">
        <label class="row form-row"><span class="form-label">開始日期</span><input id="sheet-start" type="date" class="field-date" value="${esc(t.start || '')}" data-ch="sheet-start"></label>
        <label class="row form-row"><span class="form-label">結束日期</span><input id="sheet-end" type="date" class="field-date" value="${esc(t.end || '')}" data-ch="sheet-end"></label>
        <div class="row form-row progress-row">
          <span class="form-label">完成度</span>
          <input id="sheet-progress" type="range" class="slider" min="0" max="100" step="5" data-in="sheet-progress" aria-label="完成度">
          <span id="sheet-pct" class="form-value num"></span>
        </div>
        <p id="sheet-progress-hint" class="form-hint" hidden>有子任務時，完成度由子任務自動計算。</p>
        <label class="row form-row"><span class="form-label">已完成</span><input id="sheet-done" type="checkbox" class="switch" data-ch="sheet-done"></label>
      </div>
      <p class="group-foot">只有打開「已完成」才算完成。過了結束日還沒完成的任務算逾期，會排在甘特圖最上面。</p>

      <h3 class="group-head in-sheet">子任務 <span id="sheet-sub-count" class="group-count"></span></h3>
      <div class="card">
        <div id="sheet-subs">${subsHTML(t)}</div>
        <div class="row sub add-sub"><span class="add-mark">${icon.plus}</span>
          <input id="sheet-sub-add" type="text" class="bare" placeholder="新增子任務，把工作拆細" enterkeyhint="done" data-enter="sheet-sub-add" aria-label="新增子任務" maxlength="300"></div>
      </div>

      <h3 class="group-head in-sheet">備註</h3>
      <div class="card">
        <div class="row form-row notes-row"><textarea class="notes-input" rows="3" placeholder="備註" data-in="sheet-notes" aria-label="備註">${esc(t.notes)}</textarea></div>
      </div>

      <h3 class="group-head in-sheet">連結與檔案</h3>
      <div class="card">
        <div id="sheet-attach">${attachHTML(t)}</div>
        <div class="row form-row"><span class="add-mark">${icon.plus}</span>
          <input type="url" class="bare" inputmode="url" placeholder="貼上網址或雲端硬碟檔案連結，按 Enter" enterkeyhint="done" data-enter="sheet-attach-add" aria-label="新增連結或檔案"></div>
        ${gcalConnected() && getProject(t.projectId)?.drive.folderId ? '<button type="button" class="row form-row link-row" data-act="sheet-file-pick">從專案資料夾選檔案</button>' : ''}
      </div>

      <div class="card">
        <button type="button" class="row form-row link-row" data-act="sheet-archive">${t.archivedAt ? '拉回清單' : '封存任務'}</button>
        <button type="button" class="row form-row link-row" data-act="sheet-duplicate">複製任務</button>
        <button type="button" class="row form-row link-row destructive" data-act="sheet-delete">刪除任務</button>
      </div>
    </div>
  </div>`;

  root.classList.remove('closing');
  root.style.transform = '';
  if (!root.open) root.showModal();
  refreshMeta();
  fitTitle();
  root.querySelector('.sheet-scroll').scrollTop = 0;
  if (isNew) root.querySelector('#sheet-title').focus();
  else if (document.activeElement && document.activeElement !== root) document.activeElement.blur();
}

// The same sheet, holding something other than a task: a time block, a day, an export.
export function openPanel(title, html, { onClose = null } = {}) {
  const root = sheet();
  const previous = root.querySelector('.sheet-scroll')?.scrollTop || 0;
  current = null;
  panelClose = onClose;
  root.innerHTML = `<div class="sheet-inner">
    <div class="grabber" data-grab aria-hidden="true"><i></i></div>
    <div class="sheet-bar"><b class="sheet-title">${esc(title)}</b><button type="button" class="text-btn strong" data-act="sheet-close">完成</button></div>
    <div class="sheet-scroll">${html}</div>
  </div>`;
  root.classList.remove('closing');
  root.style.transform = '';
  if (!root.open) root.showModal();
  root.querySelector('.sheet-scroll').scrollTop = previous;
}

function fitTitle() {
  const el = sheet().querySelector('#sheet-title');
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export function closeSheet() {
  const root = sheet();
  if (!root.open) return;
  panelClose?.();
  panelClose = null;
  const t = task();
  const discard = current?.isNew && t && !t.title.trim() && !t.subtasks.length;
  const id = current?.id;
  current = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.classList.add('closing');
  setTimeout(() => {
    root.close();
    root.classList.remove('closing');
    root.style.transform = '';
    root.innerHTML = '';
  }, reduced ? 0 : 170);
  if (discard) deleteTask(id, { silent: true });
}

const findSub = (el) => task()?.subtasks.find((s) => s.id === el.dataset.sid);

Object.assign(actions, {
  'sheet-link-delete': (el) => {
    save((t) => {
      t.links.splice(Number(el.dataset.i), 1);
      t.link = t.links[0]?.url || '';
    });
    renderAttach();
  },
  'sheet-file-delete': (el) => {
    save((t) => t.files.splice(Number(el.dataset.i), 1));
    renderAttach();
  },
  'sheet-file-pick': () => pickFromFolder(),
  'sheet-file-choose': (el) => {
    const t = getTask(el.dataset.task);
    if (!t) return;
    commit(() => {
      if (!t.files.some((f) => f.id === el.dataset.id)) t.files.push({ id: el.dataset.id, name: el.dataset.name, url: el.dataset.url, mime: el.dataset.mime });
      touch(t);
    });
    openTask(t.id);
  },
  'sheet-close': closeSheet,
  'sheet-priority': (el) => {
    save((t) => (t.priority = Number(el.dataset.v)));
    el.parentElement.querySelectorAll('button').forEach((b) => {
      const on = b === el;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
  },
  'sheet-duplicate': () => {
    const t = task();
    const now = Date.now();
    const copy = makeTask({
      ...JSON.parse(JSON.stringify(t)),
      id: newId(),
      title: `${t.title} 副本`,
      order: now,
      createdAt: now,
      updatedAt: now,
    });
    // New ids for the copies, with second-level items pointing at their copied parents.
    const ids = new Map(copy.subtasks.map((s) => [s.id, newId()]));
    copy.subtasks.forEach((s) => {
      s.id = ids.get(s.id);
      if (s.parent) s.parent = ids.get(s.parent) || '';
    });
    copy.archivedAt = 0;
    commit((st) => st.tasks.push(copy), { undo: '已複製任務' });
    openTask(copy.id);
  },
  'sheet-archive': () => {
    const t = task();
    if (!t) return;
    const archiving = !t.archivedAt;
    closeSheet();
    commit(() => {
      t.archivedAt = archiving ? Date.now() : 0;
      touch(t);
    }, { undo: archiving ? `已封存「${t.title || '未命名任務'}」` : `已把「${t.title || '未命名任務'}」拉回清單` });
  },
  'sheet-delete': () => {
    const id = current.id;
    closeSheet();
    deleteTask(id);
  },
  'sheet-sub-toggle': (el) => {
    const s = findSub(el);
    if (!s) return;
    save((t) => toggleSubDone(t, s, el.dataset.date || null));
    renderSubs();
    offerFinish(task());
  },
  'sheet-sub-day': (el) => {
    const s = findSub(el);
    if (!s) return;
    const d = Number(el.dataset.d);
    save(() => {
      s.repeatDays = s.repeatDays.includes(d) ? s.repeatDays.filter((x) => x !== d) : [...s.repeatDays, d].sort((a, b) => a - b);
    });
    renderSubs();
  },
  'sheet-sub-end-series': (el) => {
    const s = findSub(el);
    if (!s) return;
    save(() => (s.done = true));
    renderSubs();
  },
  'sheet-sub-more': (el) => {
    const id = el.dataset.sid;
    if (openSubs.has(id)) openSubs.delete(id);
    else openSubs.add(id);
    renderSubs();
  },
  'sheet-sub-move': (el) => {
    save((t) => moveSub(t, el.dataset.sid, Number(el.dataset.dir)));
    renderSubs();
  },
  'sheet-sub-delete': (el) => {
    save((t) => removeSub(t, el.dataset.sid));
    renderSubs();
  },
  'sheet-child-open': (el) => {
    addChildFor = addChildFor === el.dataset.sid ? '' : el.dataset.sid;
    renderSubs();
    document.getElementById('sheet-child-add')?.focus();
  },
});

Object.assign(inputs, {
  'sheet-title': (el) => {
    save((t) => (t.title = el.value.replace(/\n/g, ' ')));
    fitTitle();
  },
  'sheet-progress': (el) => save((t) => (t.progress = Number(el.value))),
  'sheet-notes': (el) => save((t) => (t.notes = el.value)),
  'sheet-sub-title': (el) => {
    const s = findSub(el);
    if (s) save(() => (s.title = el.value));
  },
  'sheet-sub-notes': (el) => {
    const s = findSub(el);
    if (s) save(() => (s.notes = el.value));
  },
});

// Drive file links become attachments (with the file's real name); anything else a link.
async function addAttachment(text) {
  const t = task();
  if (!t) return;
  let url = text.trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  const id = /(?:docs|drive)\.google\.com/.test(url) ? driveIdFrom(url) : '';
  if (id && gcalConnected()) {
    try {
      const f = await googleCall('driveFile', { id });
      save((x) => x.files.push({ id: f.id, name: f.name, url: f.url, mime: f.mime }));
      renderAttach();
      return;
    } catch { /* not readable as a Drive file: keep it as a plain link */ }
  }
  save((x) => {
    x.links.push({ url, title: '' });
    x.link = x.links[0].url;
  });
  renderAttach();
}

// A picker over the project's Drive folder; choosing a file attaches it and returns to the task.
async function pickFromFolder() {
  const t = task();
  const project = t && getProject(t.projectId);
  if (!project?.drive.folderId) return;
  const taskId = t.id;
  openPanel('從專案資料夾選檔案', '<p class="tray-empty">讀取中…</p>', { onClose: () => setTimeout(() => getTask(taskId) && !sheet().open && openTask(taskId), 400) });
  try {
    const list = (await googleCall('driveList', { id: project.drive.folderId })).filter((f) => !f.mime.endsWith('folder'));
    const have = new Set(getTask(taskId)?.files.map((f) => f.id));
    const rows = list.map((f) => `<button type="button" class="row form-row link-row sheet-pick ${have.has(f.id) ? 'is-done' : ''}" data-act="sheet-file-choose" data-task="${esc(taskId)}" data-id="${esc(f.id)}" data-name="${esc(f.name)}" data-url="${esc(f.url)}" data-mime="${esc(f.mime)}" ${have.has(f.id) ? 'disabled' : ''}>
        ${fileBadge(f.mime)}<span>${esc(f.name)}</span>${have.has(f.id) ? '<small>已附加</small>' : ''}</button>`).join('');
    const scroll = sheet().querySelector('.sheet-scroll');
    if (scroll) scroll.innerHTML = `<div class="card">${rows || '<p class="tray-empty">資料夾裡沒有檔案。</p>'}</div>`;
  } catch (err) {
    const scroll = sheet().querySelector('.sheet-scroll');
    if (scroll) scroll.innerHTML = `<p class="tray-empty text-late">${isOutdatedScript(err) ? '要先更新 Apps Script（設定 → Google 日曆）才能讀取雲端硬碟。' : '暫時無法讀取資料夾。'}</p>`;
  }
}

Object.assign(changes, {
  'sheet-leisure': (el) => save((t) => (t.leisure = el.checked)),
  'sheet-done': (el) => {
    save((t) => completeTask(t, el.checked));
    renderSubs();
  },
  'sheet-project': (el) => save((t) => (t.projectId = el.value)),
  'sheet-start': (el) => {
    save((t) => {
      t.start = el.value || null;
      if (t.start && t.end && t.end < t.start) t.end = t.start;
      clampSubsToParent(t);
    });
    renderSubs();
  },
  'sheet-end': (el) => {
    save((t) => {
      t.end = el.value || null;
      if (t.start && t.end && t.end < t.start) t.start = t.end;
      clampSubsToParent(t);
    });
    renderSubs();
  },
  'sheet-sub-start': (el) => {
    const s = findSub(el);
    if (!s) return;
    save((t) => {
      s.start = el.value || null;
      if (s.start && s.end && s.end < s.start) s.end = s.start;
      fitParentToSubs(t);
    });
    renderSubs();
  },
  'sheet-sub-repeat': (el) => {
    const s = findSub(el);
    if (!s) return;
    save((t) => {
      s.repeat = el.value;
      // A repeat needs a range to run over; borrow the task's until one is set.
      if (s.repeat) {
        s.start ||= t.start;
        s.end ||= t.end;
        if (s.repeat === 'weekly' && !s.repeatDays.length && s.start) s.repeatDays = [(new Date(`${s.start}T00:00:00Z`).getUTCDay() + 6) % 7];
        s.done = false;
      }
    });
    renderSubs();
  },
  'sheet-sub-every': (el) => {
    const s = findSub(el);
    const n = parseInt(el.value, 10);
    if (!s || !(n >= 1)) return;
    save(() => (s.repeatEvery = Math.min(365, n)));
    renderSubs();
  },
  'sheet-sub-end': (el) => {
    const s = findSub(el);
    if (!s) return;
    save((t) => {
      s.end = el.value || null;
      if (s.start && s.end && s.end < s.start) s.start = s.end;
      fitParentToSubs(t);
    });
    renderSubs();
  },
});

Object.assign(enters, {
  'sheet-attach-add': (el) => {
    const v = el.value;
    el.value = '';
    addAttachment(v);
  },
  'sheet-title-enter': (el) => {
    el.blur();
    if (current?.isNew) sheet().querySelector('#sheet-sub-add')?.focus();
  },
  'sheet-child-add': (el) => {
    const title = el.value.trim();
    if (!title) return;
    el.value = '';
    save((t) => {
      const parent = t.subtasks.find((x) => x.id === el.dataset.sid);
      if (!parent || parent.parent) return;
      // A parent that repeated can't keep repeating once it has children: it becomes a group.
      parent.repeat = '';
      insertSub(t, makeSub({ title, parent: parent.id, start: parent.start || t.start, end: parent.end || t.end }));
    });
    renderSubs();
    document.getElementById('sheet-child-add')?.focus();
  },
  'sheet-sub-add': (el) => {
    const title = el.value.trim();
    if (!title) return;
    el.value = '';
    save((t) => {
      t.subtasks.push(makeSub({ title, start: t.start, end: t.end }));
    });
    renderSubs();
    el.focus();
  },
});

export function initSheet() {
  const root = sheet();
  root.addEventListener('click', (e) => {
    if (e.target === root) closeSheet(); // backdrop
  });
  root.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeSheet();
  });

  // Drag the grabber down to dismiss (phones).
  let startY = null;
  root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-grab]')) return;
    startY = e.clientY;
    e.target.setPointerCapture(e.pointerId);
    root.style.transition = 'none';
  });
  root.addEventListener('pointermove', (e) => {
    if (startY !== null) root.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`;
  });
  const end = (e) => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    startY = null;
    root.style.transition = '';
    if (dy > 90) closeSheet();
    else root.style.transform = '';
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}
