// Svein's Task Manager – kanban board (phase 2)

const STATUSES = ['todo', 'followup', 'done'];
const COLUMN_WIDTHS_KEY = 'tm.columnWidths';
const DEFAULT_WIDTHS = [3, 4, 2]; // To Do : Active Follow-Up : Tasks Completed
const MIN_COLUMN_PX = 180;
const FOLLOWUP_WARN_DAYS = 7; // highlight the day count in Active Follow-Up from this many days

let tasks = [];
let currentSort = null; // { field: 'title' | 'createdDate', direction: 1 | -1 } after a sort click

// ---------- Helpers ----------

// Today's date as "YYYY-MM-DD" in local time (no time of day).
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// "2026-12-08" -> "8 Dec 2026"
function formatDate(iso) {
  return parseDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysSince(iso) {
  const ms = parseDate(today()) - parseDate(iso);
  return Math.max(0, Math.round(ms / 86400000));
}

function daysLabel(days) {
  if (days === 0) return 'Today';
  return days === 1 ? '1 day' : `${days} days`;
}

function newId() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function tasksIn(status) {
  return tasks
    .filter((t) => t.status === status)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

function save() {
  Storage.saveTasks(tasks).catch((err) => {
    console.error(err);
    alert('Could not save your changes.');
  });
}

// ---------- Rendering ----------

function renderBoard() {
  for (const status of STATUSES) {
    const list = document.querySelector(`.card-list[data-status="${status}"]`);
    const items = tasksIn(status);
    list.replaceChildren(...items.map(renderCard));
    document.querySelector(`.count[data-status="${status}"]`).textContent = items.length;
    list.closest('.column').classList.toggle('is-empty', items.length === 0);
  }
  renderSortButtons();
}

function renderCard(task) {
  const li = document.createElement('li');
  li.className = 'card';
  if (task.status === 'done') li.classList.add('card-done');
  li.dataset.id = task.id;

  const title = document.createElement('div');
  title.className = 'card-title';
  title.textContent = task.title;
  title.title = 'Double-click to edit';

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'card-delete';
  del.setAttribute('aria-label', 'Delete task');
  del.title = 'Delete task';
  del.textContent = '×';

  const days = daysSince(task.statusChangedDate);
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  const date = document.createElement('span');
  date.textContent = formatDate(task.createdDate);
  date.title = 'Created';
  const age = document.createElement('span');
  age.className = 'age';
  if (task.status === 'followup' && days >= FOLLOWUP_WARN_DAYS) age.classList.add('age-warn');
  age.textContent = daysLabel(days);
  age.title = 'Time in this column';
  meta.append(date, age);

  li.append(title, del, meta);
  return li;
}

function renderSortButtons() {
  document.querySelectorAll('.sort-buttons .chip').forEach((btn) => {
    const active = currentSort && currentSort.field === btn.dataset.sort;
    btn.classList.toggle('chip-active', !!active);
    const arrow = btn.querySelector('.arrow');
    arrow.textContent = active ? (currentSort.direction === 1 ? ' ↑' : ' ↓') : '';
  });
}

// ---------- Actions ----------

function addTask(title) {
  const date = today();
  // New tasks go to the top of To Do: give them a sortOrder lower than all others.
  const todo = tasksIn('todo');
  const top = todo.length ? todo[0].sortOrder - 1 : 0;
  tasks.push({
    id: newId(),
    title,
    status: 'todo',
    createdDate: date,
    statusChangedDate: date,
    sortOrder: top,
    details: '',
    deliverables: [],
    dueDate: '',
  });
  currentSort = null;
  save();
  renderBoard();
}

function deleteTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  if (!confirm(`Delete this task?\n\n"${task.title}"`)) return;
  tasks = tasks.filter((t) => t.id !== id);
  save();
  renderBoard();
}

// One-time sort of To Do. Clicking the same button again reverses the order.
function sortTodo(field) {
  if (currentSort && currentSort.field === field) {
    currentSort.direction *= -1;
  } else {
    // Name: A→Z first. Date: newest first.
    currentSort = { field, direction: field === 'title' ? 1 : -1 };
  }
  const { direction } = currentSort;
  const sorted = tasksIn('todo').sort((a, b) => {
    const result = field === 'title'
      ? a.title.localeCompare(b.title, 'en', { sensitivity: 'base' })
      : a.createdDate.localeCompare(b.createdDate) || a.sortOrder - b.sortOrder;
    return result * direction;
  });
  sorted.forEach((t, i) => { t.sortOrder = i; });
  save();
  renderBoard();
}

// After a drag: read the new order and column of every card from the page.
function syncFromDom() {
  for (const status of STATUSES) {
    const cards = document.querySelectorAll(`.card-list[data-status="${status}"] .card`);
    cards.forEach((card, i) => {
      const task = tasks.find((t) => t.id === card.dataset.id);
      if (task.status !== status) {
        task.status = status;
        task.statusChangedDate = today();
      }
      task.sortOrder = i;
    });
  }
  currentSort = null;
  save();
  renderBoard();
}

function startEditTitle(titleEl) {
  const card = titleEl.closest('.card');
  const task = tasks.find((t) => t.id === card.dataset.id);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'card-title-input';
  input.value = task.title;
  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (keep && value && value !== task.title) {
      task.title = value;
      save();
    }
    renderBoard();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// ---------- Column widths ----------

function applyColumnWidths(widths) {
  const board = document.querySelector('.board');
  board.style.setProperty('--col-todo', widths[0] + 'fr');
  board.style.setProperty('--col-followup', widths[1] + 'fr');
  board.style.setProperty('--col-done', widths[2] + 'fr');
}

function loadColumnWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMN_WIDTHS_KEY));
    if (Array.isArray(saved) && saved.length === 3 && saved.every((n) => n > 0)) return saved;
  } catch (err) { /* ignore and use defaults */ }
  return DEFAULT_WIDTHS;
}

function setupResizers() {
  applyColumnWidths(loadColumnWidths());
  const columns = [...document.querySelectorAll('.board .column')];

  document.querySelectorAll('.board .resizer').forEach((resizer, index) => {
    // Resizer 0 sits between column 0 and 1, resizer 1 between column 1 and 2.
    resizer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      resizer.setPointerCapture(e.pointerId);
      document.body.classList.add('is-resizing');
      const startX = e.clientX;
      const widths = columns.map((c) => c.getBoundingClientRect().width);
      const pair = widths[index] + widths[index + 1];

      const onMove = (ev) => {
        let left = widths[index] + (ev.clientX - startX);
        left = Math.min(Math.max(left, MIN_COLUMN_PX), pair - MIN_COLUMN_PX);
        const next = [...widths];
        next[index] = left;
        next[index + 1] = pair - left;
        applyColumnWidths(next.map((w) => Math.round(w)));
      };
      const onUp = () => {
        resizer.removeEventListener('pointermove', onMove);
        resizer.removeEventListener('pointerup', onUp);
        document.body.classList.remove('is-resizing');
        const saved = columns.map((c) => Math.round(c.getBoundingClientRect().width));
        localStorage.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(saved));
      };
      resizer.addEventListener('pointermove', onMove);
      resizer.addEventListener('pointerup', onUp);
    });

    // Double-click a divider to go back to the default widths.
    resizer.addEventListener('dblclick', () => {
      localStorage.removeItem(COLUMN_WIDTHS_KEY);
      applyColumnWidths(DEFAULT_WIDTHS);
    });
  });
}

// ---------- Start ----------

function setupEvents() {
  document.querySelector('.new-task').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    const title = input.value.trim();
    if (!title) return;
    addTask(title);
    input.value = '';
    input.focus();
  });

  document.querySelectorAll('.sort-buttons .chip').forEach((btn) => {
    btn.addEventListener('click', () => sortTodo(btn.dataset.sort));
  });

  const board = document.querySelector('.board');
  board.addEventListener('click', (e) => {
    const del = e.target.closest('.card-delete');
    if (del) deleteTask(del.closest('.card').dataset.id);
  });
  board.addEventListener('dblclick', (e) => {
    const title = e.target.closest('.card-title');
    if (title) startEditTitle(title);
  });

  document.querySelectorAll('.card-list').forEach((list) => {
    new Sortable(list, {
      group: 'tasks',
      animation: 150,
      ghostClass: 'card-ghost',
      filter: '.card-delete, .card-title-input',
      preventOnFilter: false,
      delay: 150,
      delayOnTouchOnly: true, // on phones, hold briefly before dragging so the page can still scroll
      onEnd: syncFromDom,
    });
  });
}

async function init() {
  tasks = await Storage.loadTasks();
  setupEvents();
  setupResizers();
  renderBoard();
}

init();
