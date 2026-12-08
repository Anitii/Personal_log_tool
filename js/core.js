// Pure logic only (no DOM), so it can be unit-tested under Node.

const DAY_MS = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
// Macaron pastels. Bars and pills on these colors use dark ink (see inkOn), never white.
export const PALETTE = [
  '#F7C5CC', '#BCDDF2', '#CFE6B8', '#FBD3B5', '#D5CCF0', '#F8E7A8',
  '#B8E3D3', '#E6C8E8', '#D9C2AB', '#C9D6DF', '#F4C9A0', '#EFB4C4',
];
export const DEFAULT_STATUS_COLORS = { todo: '#BCDDF2', doing: '#CFE6B8', done: '#D5CCF0', late: '#F4B6A6' };
export const FREE_BLOCK_COLOR = '#E8DCCB';

// The first version's saturated palette, mapped to the macaron of the same hue.
const LEGACY_COLORS = {
  '#0071E3': '#BCDDF2', '#248A3D': '#CFE6B8', '#C93400': '#FBD3B5', '#8944AB': '#D5CCF0',
  '#00798C': '#B8E3D3', '#D70015': '#F7C5CC', '#B25000': '#D9C2AB', '#636366': '#C9D6DF',
};
export const DATA_VERSION = 2;

export const STATUS = {
  todo: { label: '未開始', cls: 'todo' },
  doing: { label: '進行中', cls: 'doing' },
  done: { label: '已完成', cls: 'done' },
  late: { label: '已逾期', cls: 'late' },
  nodate: { label: '待填日期', cls: 'warn' },
  bad: { label: '日期錯誤', cls: 'warn' },
};

/* ---------- Dates: calendar days as integers, so DST can never shift a bar ---------- */

export const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(s));
export const toDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
};
export const fromDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const todayStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const weekdayIdx = (n) => (((n + 3) % 7) + 7) % 7; // Monday = 0
export const mondayOf = (n) => n - weekdayIdx(n);
export const fmtMD = (s) => {
  const [, m, d] = s.split('-').map(Number);
  return `${m}/${d}`;
};
export const fmtRange = (a, b) => {
  if (!a && !b) return '未排日期';
  if (!a || !b) return fmtMD(a || b);
  return a === b ? fmtMD(a) : `${fmtMD(a)}–${fmtMD(b)}`;
};
export const addDays = (s, n) => fromDay(toDay(s) + n);

export function weekNumber(day, settings) {
  return Math.floor((day - toDay(settings.baseMonday)) / 7) + settings.baseWeek;
}

/* ---------- Colors ---------- */

export const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

function luminance(hex) {
  const channel = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

// Whichever of dark ink or white reads better on this background.
export function inkOn(hex) {
  const l = luminance(hex);
  const onInk = (l + 0.05) / 0.0757; // #3A2E25
  const onWhite = 1.05 / (l + 0.05);
  return onInk >= onWhite ? '#3A2E25' : '#FFFFFF';
}

/* ---------- Status and progress ---------- */

/* ---------- Two levels of subtasks ----------
   Subtasks live in one flat list. A second-level item names its first-level parent in
   `parent`, and always sits right after it (and its earlier children): the list reads as the
   outline it is. Only the bottom level counts toward progress. */

export const subChildren = (task, subId) => task.subtasks.filter((x) => x.parent === subId);
export const hasChildren = (task, sub) => !sub.parent && task.subtasks.some((x) => x.parent === sub.id);
export const leafSubs = (task) => task.subtasks.filter((s) => !hasChildren(task, s));
export const subParent = (task, sub) => (sub.parent ? task.subtasks.find((x) => x.id === sub.parent) || null : null);

// Parents first, each followed by its children; children of missing parents become first-level.
// Within each level, finished items come after open ones (keeping their order otherwise).
const openFirst = (items) => [...items.filter((x) => !x.done), ...items.filter((x) => x.done)];
export function orderSubs(list) {
  const top = new Set(list.filter((x) => !x.parent).map((x) => x.id));
  for (const x of list) if (x.parent && (!top.has(x.parent) || x.parent === x.id)) x.parent = '';
  const out = [];
  for (const x of openFirst(list.filter((y) => !y.parent))) {
    out.push(x, ...openFirst(list.filter((c) => c.parent === x.id)));
  }
  return out;
}

// Adds a subtask at the end of its level: under `parent` (a first-level id) or at the bottom.
export function insertSub(task, sub) {
  if (!sub.parent) {
    task.subtasks = orderSubs([...task.subtasks, sub]); // after the open ones, before the finished
    return sub;
  }
  let at = task.subtasks.findIndex((x) => x.id === sub.parent);
  if (at < 0) {
    sub.parent = '';
    task.subtasks.push(sub);
    return sub;
  }
  while (task.subtasks[at + 1]?.parent === sub.parent) at += 1;
  task.subtasks.splice(at + 1, 0, sub);
  task.subtasks = orderSubs(task.subtasks);
  return sub;
}

// Removes a subtask; a first-level one takes its children with it.
export function removeSub(task, subId) {
  task.subtasks = task.subtasks.filter((x) => x.id !== subId && x.parent !== subId);
}

// Finished subtasks move to the end of their siblings (a parent brings its children along).
export function moveSubToEnd(task, sub) {
  const block = sub.parent ? [sub] : [sub, ...subChildren(task, sub.id)];
  const rest = task.subtasks.filter((x) => !block.includes(x));
  if (!sub.parent) {
    task.subtasks = [...rest, ...block];
    return;
  }
  let at = rest.findIndex((x) => x.id === sub.parent);
  while (rest[at + 1]?.parent === sub.parent) at += 1;
  rest.splice(at + 1, 0, sub);
  task.subtasks = rest;
}

// Checking a subtask off. Repeating ones are checked per day (`iso`); a first-level parent
// checks or unchecks all of its children; a parent whose children are all done is done too.
export function toggleSubDone(task, sub, iso = null) {
  if (sub.repeat && iso && occursOn(sub, iso, task)) {
    toggleSubOn(sub, iso);
    return;
  }
  sub.done = !sub.done;
  if (!sub.parent) {
    for (const c of subChildren(task, sub.id)) {
      c.done = sub.done;
      if (!sub.done) c.doneDays = [];
    }
  } else {
    const parent = subParent(task, sub);
    if (parent) {
      const all = subChildren(task, parent.id).every((c) => c.done);
      if (parent.done !== all) {
        parent.done = all;
        if (all) moveSubToEnd(task, parent);
      }
    }
  }
  if (sub.done) moveSubToEnd(task, sub);
  task.subtasks = orderSubs(task.subtasks); // an unchecked item rejoins the open ones
}

// A repeating subtask counts by the share of its days that were checked off.
export function percent(task) {
  const leaves = task.subtasks?.length ? leafSubs(task) : [];
  if (leaves.length) {
    const sum = leaves.reduce((n, s) => n + subFraction(s, task), 0);
    return Math.round((sum / leaves.length) * 100);
  }
  return task.progress || 0;
}

// Same rules as the spreadsheet's 狀態（自動） column, except that a finished item
// always reads as finished even when its dates were never filled in.
function statusFrom(done, start, end, today) {
  if (done) return 'done';
  if (!start || !end) return 'nodate';
  if (end < start) return 'bad';
  if (end < today) return 'late';
  if (start > today) return 'todo';
  return 'doing';
}
// A task is finished only when it was checked off. Progress reaching 100%, or every subtask
// being checked, does not finish it: past its end date it still reads as overdue.
export const isDone = (task) => task.done === true;
export const statusOf = (task, today) => statusFrom(isDone(task), task.start, task.end, today);
// Every subtask checked while the task itself is still open: worth offering to finish it.
export const allSubsDone = (task) => task.subtasks.length > 0 && leafSubs(task).every((s) => subFraction(s, task) >= 1);
export const subStatusOf = (sub, today, task = null) =>
  statusFrom(sub.done || (!!sub.repeat && subFraction(sub, task) >= 1), sub.start, sub.end, today);

export function setDone(task, done) {
  task.done = done;
  task.progress = done ? 100 : 0;
  task.subtasks.forEach((s) => {
    s.done = done;
    if (!done) s.doneDays = [];
  });
}

/* ---------- Repeating subtasks ---------- */

// A repeating subtask happens on some days of its date range (the parent's, if it has none)
// and each of those days is checked off on its own. `done` ends the whole series.
export const REPEATS = { daily: '每天', weekly: '每週', every: '每隔幾天' };

export function subRange(sub, task) {
  const parent = task && sub.parent ? subParent(task, sub) : null;
  const from = sub.start || parent?.start || task?.start;
  const to = sub.end || parent?.end || task?.end;
  return from && to && to >= from ? { from, to } : null;
}

export function occursOn(sub, iso, task) {
  const r = subRange(sub, task);
  if (!r || iso < r.from || iso > r.to) return false;
  if (sub.repeat === 'weekly') return (sub.repeatDays || []).includes(weekdayIdx(toDay(iso)));
  if (sub.repeat === 'every') return (toDay(iso) - toDay(r.from)) % Math.max(1, sub.repeatEvery || 1) === 0;
  return true;
}

export function occurrences(sub, task) {
  const r = subRange(sub, task);
  if (!r || !sub.repeat) return [];
  const out = [];
  for (let n = toDay(r.from), last = toDay(r.to); n <= last && out.length < 1000; n++) {
    const iso = fromDay(n);
    if (occursOn(sub, iso, task)) out.push(iso);
  }
  return out;
}

export const subDoneOn = (sub, iso) => sub.done || (!!sub.repeat && (sub.doneDays || []).includes(iso));

export function toggleSubOn(sub, iso) {
  if (!sub.repeat) {
    sub.done = !sub.done;
    return;
  }
  const days = sub.doneDays || [];
  sub.doneDays = days.includes(iso) ? days.filter((d) => d !== iso) : [...days, iso];
}

export function subFraction(sub, task) {
  if (sub.done) return 1;
  if (!sub.repeat) return 0;
  const occ = occurrences(sub, task);
  return occ.length ? occ.filter((d) => (sub.doneDays || []).includes(d)).length / occ.length : 0;
}

export function repeatLabel(sub) {
  if (sub.repeat === 'daily') return '每天';
  if (sub.repeat === 'weekly') {
    const days = sub.repeatDays || [];
    return days.length ? `每週${days.map((d) => WEEKDAYS[d]).join('、')}` : '每週（未選星期）';
  }
  if (sub.repeat === 'every') return `每 ${sub.repeatEvery} 天`;
  return '';
}

// One-off subtasks past their end date and not finished. They stay on today's lists until
// they are checked off or given new dates.
export const isSubOverdue = (sub, today) => !sub.repeat && !sub.done && !!sub.end && sub.end < today;

// The subtasks that belong on one day's list.
export function subsForDay(task, iso, today, { withDone = false } = {}) {
  return task.subtasks.filter((s) => {
    if (occursOn(s, iso, task)) return withDone || !subDoneOn(s, iso);
    return iso === today && isSubOverdue(s, today);
  });
}

/* ---------- Keeping a task and its subtasks consistent ---------- */

// A subtask dated outside its parent widens the parent (a second-level one widens its
// first-level parent, when that has dates of its own).
export function fitParentToSubs(task) {
  for (const c of task.subtasks) {
    const p = c.parent ? subParent(task, c) : null;
    if (!p || !p.start || !p.end) continue;
    if (c.start && c.start < p.start) p.start = c.start;
    if (c.end && c.end > p.end) p.end = c.end;
  }
  for (const s of task.subtasks) {
    if (s.start && (!task.start || s.start < task.start)) task.start = s.start;
    if (s.end && (!task.end || s.end > task.end)) task.end = s.end;
  }
}

// Shrinking a parent pulls its subtasks back inside.
export function clampSubsToParent(task) {
  if (!task.start || !task.end) return;
  const clamp = (d) => (d < task.start ? task.start : d > task.end ? task.end : d);
  for (const s of task.subtasks) {
    if (s.start) s.start = clamp(s.start);
    if (s.end) s.end = clamp(s.end);
  }
}

// Moves an overdue item's deadline only; when it started stays part of the record.
export function deferTask(task, iso) {
  task.end = iso;
  if (!task.start || task.start > iso) task.start = iso;
  for (const s of task.subtasks) if (!s.done && s.end && s.end < iso) s.end = iso;
}

export function shiftTask(task, days) {
  if (task.start) task.start = addDays(task.start, days);
  if (task.end) task.end = addDays(task.end, days);
  for (const s of task.subtasks) {
    if (s.start) s.start = addDays(s.start, days);
    if (s.end) s.end = addDays(s.end, days);
  }
}

/* ---------- Data model ---------- */

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* Importance: high priority counts on every day; focusDays marks a task for single days. */

export const isImportant = (task, iso) => task.priority === 3 || (task.focusDays || []).includes(iso);
export const isActiveOn = (task, iso) => !!task.start && !!task.end && task.start <= iso && iso <= task.end;

export function toggleFocusDay(task, iso) {
  const days = task.focusDays || [];
  task.focusDays = days.includes(iso) ? days.filter((d) => d !== iso) : [...days, iso];
}

/* Day plan: time blocks are a separate layer that only points at tasks, so scheduling a
   task at 10:00 never changes the task's own dates, status or progress. */

export const SLOT = 10;
export const DAY_MINUTES = 1440;
export const snapMinute = (m) => Math.max(0, Math.min(DAY_MINUTES, Math.round(m / SLOT) * SLOT));
export const fmtMinute = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const parseMinute = (s) => {
  const [h, m] = String(s).split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};
export function fmtDuration(m) {
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h ? `${h} 小時` : '', rest ? `${rest} 分` : ''].filter(Boolean).join(' ') || '0 分';
}

export function makeBlock(fields = {}) {
  return {
    id: newId(), date: null, start: 540, end: 600, taskId: '', subId: '', title: '', color: '', notes: '',
    done: false, trayHidden: false, updatedAt: Date.now(), ...fields,
  };
}

export const blocksOn = (state, iso) =>
  state.blocks.filter((b) => b.date === iso).sort((a, b) => a.start - b.start || a.end - b.end);

// Overlaps count once: this is time that is spoken for, not the sum of the blocks.
export function plannedMinutes(blocks) {
  let total = 0;
  let reach = 0;
  for (const b of [...blocks].sort((x, y) => x.start - y.start)) {
    if (b.end > reach) {
      total += b.end - Math.max(b.start, reach);
      reach = b.end;
    }
  }
  return total;
}

// Overlapping blocks share a row's height, like events side by side in a calendar.
export function assignLanes(blocks) {
  const out = new Map();
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  let cluster = [];
  let laneEnds = [];
  let reach = -1;
  const flush = () => {
    for (const b of cluster) out.get(b.id).lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const b of sorted) {
    if (b.start >= reach) {
      flush();
      reach = b.end;
    } else reach = Math.max(reach, b.end);
    let lane = laneEnds.findIndex((end) => end <= b.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = b.end;
    out.set(b.id, { lane, lanes: 1 });
    cluster.push(b);
  }
  flush();
  return out;
}

// One piece per hour row of the 10-minute table.
export function blockSegments(start, end) {
  const segs = [];
  for (let m = start; m < end;) {
    const row = Math.floor(m / 60);
    const to = Math.min(end, (row + 1) * 60);
    segs.push({ row, from: m - row * 60, to: to - row * 60, first: m === start, last: to === end });
    m = to;
  }
  return segs;
}

// What the day's tray offers: open tasks planned for that day, plus today's overdue ones.
export function tasksForDay(state, iso, today) {
  return state.tasks
    .filter((t) => !t.archivedAt && !isDone(t) && t.start && t.end && t.end >= t.start
      && (isActiveOn(t, iso) || (iso === today && (t.end < today || t.subtasks.some((s) => isSubOverdue(s, today))))))
    .sort((a, b) => Number(isImportant(b, iso)) - Number(isImportant(a, iso)) || a.end.localeCompare(b.end) || a.order - b.order);
}

// Moves a project one place up or down. Order is a field rather than array position, so a
// reordering on one device carries over through sync.
export function moveProject(projects, id, dir) {
  const i = projects.findIndex((p) => p.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= projects.length) return false;
  const now = Date.now();
  projects.forEach((p, n) => {
    p.order = n;
  });
  projects[i].order = j;
  projects[j].order = i;
  projects[i].updatedAt = now;
  projects[j].updatedAt = now;
  projects.sort(byOrder);
  return true;
}

/* Month calendar */

export function monthWeeks(ym) {
  const first = toDay(`${ym}-01`);
  const [y, m] = ym.split('-').map(Number);
  const last = Math.floor(Date.UTC(y, m, 0) / DAY_MS);
  const weeks = [];
  for (let w = mondayOf(first); w <= last; w += 7) weeks.push(w);
  return weeks;
}

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

// Bars for one week row. Tasks important this week claim the top lanes, so they are the
// last to be pushed into "+n more".
export function layoutWeek(tasks, monday) {
  const sunday = monday + 6;
  const rank = (t) => {
    for (let d = monday; d <= sunday; d++) if (isActiveOn(t, fromDay(d)) && isImportant(t, fromDay(d))) return 1;
    return 0;
  };
  const bars = tasks
    .filter((t) => t.start && t.end && t.end >= t.start && toDay(t.start) <= sunday && toDay(t.end) >= monday)
    .map((t) => ({ task: t, from: Math.max(toDay(t.start), monday) - monday, to: Math.min(toDay(t.end), sunday) - monday, rank: rank(t) }))
    .sort((a, b) => b.rank - a.rank || a.from - b.from || (b.to - b.from) - (a.to - a.from) || a.task.order - b.task.order);
  const laneEnds = [];
  for (const bar of bars) {
    let lane = laneEnds.findIndex((end) => end < bar.from);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = bar.to;
    bar.lane = lane;
  }
  return bars;
}

export function makeTask(fields = {}) {
  const now = Date.now();
  return {
    id: newId(), title: '', projectId: '', start: null, end: null, progress: 0, done: false, priority: 0, leisure: false,
    notes: '', link: '', links: [], files: [], color: '', focusDays: [], archivedAt: 0, subtasks: [], order: now, createdAt: now, updatedAt: now, ...fields,
  };
}

export const makeSub = (fields = {}) => ({
  id: newId(), title: '', start: null, end: null, done: false, notes: '', repeat: '', repeatDays: [], repeatEvery: 2, doneDays: [], parent: '', ...fields,
});

// Defaults carry timestamp 0 so a new device's first sync can never overwrite real edits.
// A project is also a workspace: a goal, a deadline, links, milestones, inspiration notes
// and, optionally, a Google Drive folder with a notes document in it.
export function makeProject(fields = {}) {
  return {
    id: newId(), name: '', color: PALETTE[0], order: 0, goal: '', deadline: null, links: [], milestones: [], notes: '',
    drive: { folderId: '', folderName: '', folderUrl: '', docId: '', docUrl: '', docSyncedAt: 0 }, updatedAt: Date.now(), ...fields,
  };
}

export const makeMilestone = (fields = {}) => ({ id: newId(), title: '', date: null, done: false, ...fields });

export function defaultState() {
  return {
    version: DATA_VERSION,
    projects: ['實習', '學校', '活動', '個人事項', '其他'].map((name, i) => makeProject({
      id: `p${i + 1}`, name, color: PALETTE[i], order: i, updatedAt: 0,
    })),
    tasks: [],
    blocks: [],
    diary: [],
    settings: { baseMonday: '2026-10-19', baseWeek: 7, statusColors: { ...DEFAULT_STATUS_COLORS }, updatedAt: 0 },
    deleted: {},
  };
}

const str = (v, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '');
const httpUrl = (v) => (typeof v === 'string' && /^https?:\/\//i.test(v) ? v.slice(0, 2000) : '');
const driveId = (v) => (typeof v === 'string' && /^[\w-]{10,200}$/.test(v) ? v : '');
// Links are { url, title }; anything that isn't an http(s) address is dropped.
const links = (list) => (Array.isArray(list)
  ? list.filter((l) => l && httpUrl(l.url)).slice(0, 100).map((l) => ({ url: httpUrl(l.url), title: str(l.title, 200) }))
  : []);
// Google Drive files attached to a task.
const files = (list) => (Array.isArray(list)
  ? list.filter((f) => f && driveId(f.id)).slice(0, 100).map((f) => ({ id: f.id, name: str(f.name, 300), url: httpUrl(f.url), mime: str(f.mime, 120) }))
  : []);
const date = (v) => (isDate(v) ? v : null);
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const validId = (v) => typeof v === 'string' && v.length > 0 && v.length < 64;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const hex = (v) => (isHex(v) ? v : '');
const byOrder = (a, b) => a.order - b.order;
const DIARY_MAX = 500000;

// Everything arriving from a file or from sync passes through here.
export function normalize(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const now = Date.now();
  // Only version 1 colors are converted: from version 2 on, any color was picked on purpose.
  const legacy = !(raw.version >= 2);
  const upgradeColor = (c) => (legacy && LEGACY_COLORS[c.toUpperCase()]) || c;

  const projects = Array.isArray(raw.projects)
    ? raw.projects.filter((p) => p && validId(p.id)).map((p, i) => ({
        id: p.id,
        name: str(p.name, 60) || '未命名',
        color: isHex(p.color) ? upgradeColor(p.color) : PALETTE[i % PALETTE.length],
        order: num(p.order, i), // before projects had an order, their position was it
        goal: str(p.goal, 5000),
        deadline: date(p.deadline),
        links: links(p.links),
        milestones: Array.isArray(p.milestones)
          ? p.milestones.filter((m) => m && validId(m.id)).map((m) => ({ id: m.id, title: str(m.title, 300), date: date(m.date), done: m.done === true }))
          : [],
        notes: str(p.notes, 200000),
        drive: {
          folderId: driveId(p.drive?.folderId),
          folderName: str(p.drive?.folderName, 300),
          folderUrl: httpUrl(p.drive?.folderUrl),
          docId: driveId(p.drive?.docId),
          docUrl: httpUrl(p.drive?.docUrl),
          docSyncedAt: num(p.drive?.docSyncedAt, 0),
        },
        updatedAt: num(p.updatedAt, now),
      })).sort(byOrder)
    : base.projects;

  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.filter((t) => t && validId(t.id)).map((t) => ({
        id: t.id,
        title: str(t.title, 300),
        projectId: str(t.projectId, 64),
        start: date(t.start),
        end: date(t.end),
        progress: clamp(num(t.progress, 0), 0, 100),
        done: false, // set below, once the subtasks are in; kept here so keys keep makeTask's order
        priority: clamp(num(t.priority, 0), 0, 3),
        leisure: t.leisure === true, // free time: listed and scheduled, but not counted as work
        notes: str(t.notes),
        link: '', // superseded by links; kept (as the first link) for older copies of the app
        links: Array.isArray(t.links) ? links(t.links) : httpUrl(t.link) ? [{ url: httpUrl(t.link), title: '' }] : [],
        files: files(t.files),
        color: hex(t.color),
        focusDays: Array.isArray(t.focusDays) ? [...new Set(t.focusDays.filter(isDate))] : [],
        archivedAt: num(t.archivedAt, 0),
        subtasks: Array.isArray(t.subtasks)
          ? t.subtasks.filter((s) => s && validId(s.id)).map((s) => ({
              id: s.id, title: str(s.title, 300), start: date(s.start), end: date(s.end), done: s.done === true, notes: str(s.notes),
              repeat: s.repeat in REPEATS ? s.repeat : '',
              repeatDays: Array.isArray(s.repeatDays)
                ? [...new Set(s.repeatDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((x, y) => x - y)
                : [],
              repeatEvery: clamp(Math.round(num(s.repeatEvery, 2)), 1, 365),
              doneDays: Array.isArray(s.doneDays) ? [...new Set(s.doneDays.filter(isDate))].sort().slice(-2000) : [],
              parent: str(s.parent, 64),
            }))
          : [],
        order: num(t.order, now),
        createdAt: num(t.createdAt, now),
        updatedAt: num(t.updatedAt, now),
        rawDone: t.done,
      })).map(({ rawDone, ...t }) => {
        // Data from before the explicit flag: what read as 100% then had been checked off.
        t.subtasks = orderSubs(t.subtasks);
        t.done = typeof rawDone === 'boolean' ? rawDone : percent(t) >= 100;
        t.link = t.links[0]?.url || '';
        return t;
      })
    : [];

  const blocks = Array.isArray(raw.blocks)
    ? raw.blocks.filter((b) => b && validId(b.id) && isDate(b.date)).map((b) => {
        const start = clamp(snapMinute(num(b.start, 0)), 0, DAY_MINUTES - SLOT);
        return {
          id: b.id,
          date: b.date,
          start,
          end: clamp(snapMinute(num(b.end, start + SLOT)), start + SLOT, DAY_MINUTES),
          taskId: str(b.taskId, 64),
          subId: str(b.subId, 64),
          title: str(b.title, 300),
          color: hex(b.color),
          notes: str(b.notes),
          done: b.done === true,
          trayHidden: b.trayHidden === true,
          updatedAt: num(b.updatedAt, now),
        };
      })
    : [];

  const diary = Array.isArray(raw.diary)
    ? raw.diary.filter((d) => d && validId(d.id) && isDate(d.date)).map((d) => ({
        id: d.id, date: d.date, body: str(d.body, DIARY_MAX), updatedAt: num(d.updatedAt, now),
      }))
    : [];

  const s = raw.settings || {};
  const statusColors = {};
  for (const [k, fallback] of Object.entries(DEFAULT_STATUS_COLORS)) statusColors[k] = hex(s.statusColors?.[k]) || fallback;
  const deleted = {};
  if (raw.deleted && typeof raw.deleted === 'object') {
    for (const [k, v] of Object.entries(raw.deleted)) if (Number.isFinite(v)) deleted[k] = v;
  }
  return {
    version: DATA_VERSION,
    projects,
    tasks,
    blocks,
    diary,
    settings: {
      baseMonday: date(s.baseMonday) || base.settings.baseMonday,
      baseWeek: num(s.baseWeek, base.settings.baseWeek),
      statusColors,
      updatedAt: num(s.updatedAt, 0),
    },
    deleted,
  };
}

/* ---------- Merge for multi-device sync: newest edit per item wins, deletions are remembered ---------- */

export function merge(a, b) {
  const deleted = { ...a.deleted };
  for (const [id, at] of Object.entries(b.deleted)) deleted[id] = Math.max(deleted[id] || 0, at);

  const mergeList = (la, lb) => {
    const byId = new Map(la.map((x) => [x.id, x]));
    for (const x of lb) {
      const cur = byId.get(x.id);
      if (!cur || x.updatedAt > cur.updatedAt) byId.set(x.id, x);
    }
    return [...byId.values()].filter((x) => {
      if (!(x.id in deleted)) return true;
      if (x.updatedAt > deleted[x.id]) {
        delete deleted[x.id]; // restored after the deletion
        return true;
      }
      return false;
    });
  };

  return {
    version: DATA_VERSION,
    projects: mergeList(a.projects, b.projects).sort(byOrder),
    tasks: mergeList(a.tasks, b.tasks),
    blocks: mergeList(a.blocks, b.blocks),
    diary: mergeList(a.diary, b.diary),
    settings: b.settings.updatedAt > a.settings.updatedAt ? b.settings : a.settings,
    deleted,
  };
}

// Field and item order must not count as a difference.
export function canonical(d) {
  const byId = (a, b) => (a.id < b.id ? -1 : 1);
  return {
    projects: [...d.projects].sort(byId),
    tasks: [...d.tasks].sort(byId),
    blocks: [...d.blocks].sort(byId),
    diary: [...d.diary].sort(byId),
    settings: d.settings,
    deleted: Object.fromEntries(Object.entries(d.deleted).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

export const sameDocument = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/* ---------- Export ---------- */

export function toCSV(state, today) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const projectName = (id) => state.projects.find((p) => p.id === id)?.name || '';
  const lines = [['專案', '行動事項', '子任務', '開始日期', '結束日期', '完成度', '狀態', '備註'].map(q).join(',')];
  for (const t of [...state.tasks].sort((x, y) => x.order - y.order)) {
    lines.push([projectName(t.projectId), t.title, '', t.start, t.end, `${percent(t)}%`, STATUS[statusOf(t, today)].label, t.notes].map(q).join(','));
    for (const s of t.subtasks) {
      lines.push([projectName(t.projectId), t.title, (s.parent ? '└ ' : '') + s.title + (s.repeat ? `（${repeatLabel(s)}）` : ''), s.start, s.end, `${Math.round(subFraction(s, t) * 100)}%`, STATUS[subStatusOf(s, today, t)].label, s.notes].map(q).join(','));
    }
  }
  return '﻿' + lines.join('\r\n'); // BOM: lets Excel detect UTF-8
}
