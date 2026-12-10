// Svein's Task Manager – kanban board

const STATUSES = ['todo', 'followup', 'done'];
const COLUMN_WIDTHS_KEY = 'tm.columnWidths';
const DEFAULT_WIDTHS = [3, 4, 2]; // To Do : Active Follow-Up : Tasks Completed
const MIN_COLUMN_PX = 180;
const FOLLOWUP_WARN_DAYS = 7; // highlight the day count in Active Follow-Up from this many days
const SELECTED_KEY = 'tm.selectedTaskId';
const BROWSER_DATA_COPIED_KEY = 'tm.browserDataCopied';

// Priority levels. Clicking the stripe on a card goes to the next one: none → low → medium → high → none.
const PRIORITIES = ['', 'low', 'medium', 'high'];
const PRIORITY_NAMES = { '': 'No priority', low: 'Low', medium: 'Medium', high: 'High' };

let tasks = [];
let currentSort = null; // { field: 'title' | 'createdDate', direction: 1 | -1 } after a sort click
let selectedId = localStorage.getItem(SELECTED_KEY);
let appStarted = false; // the board's buttons and lists are set up only once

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

function findTask(id) {
  return tasks.find((t) => t.id === id);
}

function priorityOf(task) {
  return PRIORITIES.includes(task.priority) ? task.priority : '';
}

// Tooltip for the priority stripe, e.g. "Priority: High – click to change"
function priorityTooltip(task) {
  const p = priorityOf(task);
  return (p ? `Priority: ${PRIORITY_NAMES[p]}` : 'No priority') + ' – click to change';
}

// ---------- Saving to Google Sheets ----------

let savesRunning = 0;
const failedSaves = new Map(); // 'tasks' / 'templates' -> function that tries the save again
let lastSaveError = null;
let savedTimer = null;

// Runs a save and keeps the status in the header up to date.
// Resolves to true if it worked, false if not.
function trackSave(key, run) {
  savesRunning++;
  renderSyncStatus();
  return run()
    .then(() => {
      failedSaves.delete(key);
      return true;
    })
    .catch((err) => {
      console.error(err);
      lastSaveError = err;
      failedSaves.set(key, run);
      return false;
    })
    .finally(() => {
      savesRunning--;
      renderSyncStatus();
    });
}

// Saves all tasks. Resolves to true if it worked, false if not.
function save() {
  return trackSave('tasks', () => Storage.saveTasks(tasks));
}

function renderSyncStatus() {
  const box = document.getElementById('sync-status');
  const text = box.querySelector('.sync-text');
  const retry = box.querySelector('.sync-retry');
  clearTimeout(savedTimer);
  box.className = 'sync-status';

  if (failedSaves.size && !navigator.onLine) {
    // No internet: we save automatically when it comes back, so no button is needed
    box.classList.add('is-error');
    text.textContent = 'Offline – not saved yet';
    text.title = '';
    retry.hidden = true;
  } else if (failedSaves.size) {
    const signedOut = lastSaveError instanceof Auth.AuthError;
    box.classList.add('is-error');
    text.textContent = signedOut ? 'Not saved – sign-in expired' : 'Not saved';
    text.title = String(lastSaveError && lastSaveError.message || '');
    retry.textContent = signedOut ? 'Sign in again' : 'Try again';
    retry.hidden = false;
  } else if (savesRunning) {
    text.textContent = 'Saving…';
    retry.hidden = true;
  } else {
    text.textContent = 'All changes saved';
    retry.hidden = true;
    box.classList.add('is-saved');
    savedTimer = setTimeout(() => box.classList.add('is-faded'), 2000);
  }
}

// Try failed saves again without asking, e.g. when the internet comes back.
// Not when the sign-in has expired: that needs a click so the Google window may open.
function retryFailedSavesQuietly() {
  if (!failedSaves.size || lastSaveError instanceof Auth.AuthError) return;
  for (const [key, run] of [...failedSaves]) trackSave(key, run);
}

function updateOnlineState() {
  document.getElementById('offline-banner').hidden = navigator.onLine;
  renderSyncStatus();
  if (navigator.onLine) retryFailedSavesQuietly();
}

async function retryFailedSaves() {
  if (lastSaveError instanceof Auth.AuthError) {
    try {
      await Auth.signIn(); // runs from the button click, so the Google window may open
    } catch (err) {
      alert('Could not sign in: ' + err.message);
      return;
    }
  }
  for (const [key, run] of [...failedSaves]) trackSave(key, run);
}

// Replace an element with a text field to edit its text.
// Enter or clicking elsewhere saves, Escape cancels. onSave gets the new, trimmed text.
function inlineEdit(el, value, onSave, className = 'inline-edit-input') {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = className;
  input.value = value;
  el.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    const text = input.value.trim();
    onSave(keep && text && text !== value ? text : null);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

// ---------- Selection ----------

function selectTask(id) {
  selectedId = id;
  if (id) localStorage.setItem(SELECTED_KEY, id);
  else localStorage.removeItem(SELECTED_KEY);
  document.querySelectorAll('.board .card').forEach((card) => {
    card.classList.toggle('card-selected', card.dataset.id === id);
  });
  Breakdown.render();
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
  if (task.id === selectedId) li.classList.add('card-selected');
  li.dataset.id = task.id;
  const priority = priorityOf(task);
  if (priority) li.dataset.priority = priority;

  // The stripe on the left edge shows the priority. Click it to change.
  const stripe = document.createElement('button');
  stripe.type = 'button';
  stripe.className = 'card-priority';
  stripe.title = priorityTooltip(task);
  stripe.setAttribute('aria-label', priorityTooltip(task));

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
  const left = document.createElement('span');
  left.className = 'card-meta-left';
  left.append(date);
  if (task.details && task.details.trim()) {
    const icon = document.createElement('span');
    icon.className = 'card-icon';
    icon.title = 'Has a description';
    icon.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>';
    left.append(icon);
  }
  const age = document.createElement('span');
  age.className = 'age';
  if (task.status === 'followup' && days >= FOLLOWUP_WARN_DAYS) age.classList.add('age-warn');
  age.textContent = daysLabel(days);
  age.title = 'Time in this column';
  meta.append(left, age);

  li.append(stripe, title, del, meta);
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
    links: [],
    driveLinks: [],
    priority: '',
  });
  currentSort = null;
  save();
  renderBoard();
}

// Go to the next priority level: none → low → medium → high → none.
function cyclePriority(id) {
  const task = findTask(id);
  if (!task) return;
  const next = (PRIORITIES.indexOf(priorityOf(task)) + 1) % PRIORITIES.length;
  task.priority = PRIORITIES[next];
  save();
  renderBoard();
  if (selectedId === id) Breakdown.render();
}

function deleteTask(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  if (!confirm(`Delete this task?\n\n"${task.title}"`)) return;
  tasks = tasks.filter((t) => t.id !== id);
  save();
  renderBoard();
  if (selectedId === id) selectTask(null);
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
      const task = findTask(card.dataset.id);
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
  Breakdown.render(); // the status and day count may have changed
}

function startEditTitle(titleEl) {
  const task = findTask(titleEl.closest('.card').dataset.id);
  inlineEdit(titleEl, task.title, (text) => {
    if (text) {
      task.title = text;
      save();
    }
    renderBoard();
    Breakdown.render();
  }, 'card-title-input');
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
    if (del) {
      deleteTask(del.closest('.card').dataset.id);
      return;
    }
    const stripe = e.target.closest('.card-priority');
    if (stripe) {
      cyclePriority(stripe.closest('.card').dataset.id);
      return;
    }
    const card = e.target.closest('.card');
    if (card && !e.target.closest('input')) selectTask(card.dataset.id);
  });

  // Keyboard shortcuts. They do nothing while you type in a field or a dialog is open.
  //   N              jump to "Add a new task"
  //   Delete         delete the selected task (asks first). On a Mac keyboard this key is called "delete".
  //   Escape         clear the selection
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === 'n' || e.key === 'N') {
      e.preventDefault(); // don't type the "n" into the field
      const input = document.querySelector('.new-task input');
      input.focus();
      input.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
      e.preventDefault();
      deleteTask(selectedId);
    } else if (e.key === 'Escape' && selectedId) {
      selectTask(null);
    }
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
      filter: '.card-delete, .card-priority, .card-title-input',
      preventOnFilter: false,
      delay: 150,
      delayOnTouchOnly: true, // on phones, hold briefly before dragging so the page can still scroll
      onEnd: syncFromDom,
    });
  });
}

// ---------- Screens: sign-in, loading and the app ----------

// Screens: 'loading', 'signin', 'error' (could not load, with a Try again button) and 'app'
function showScreen(name, message = '') {
  document.body.dataset.screen = name;
  document.getElementById('loading-text').textContent = message || 'Loading…';
  const error = document.getElementById('signin-error');
  error.textContent = name === 'signin' ? message : '';
  error.hidden = !error.textContent;
  if (name === 'error') document.getElementById('error-text').textContent = message;
}

function loadErrorMessage(err) {
  if (!navigator.onLine) return 'You are offline. Connect to the internet and try again.';
  return 'Could not load your data from Google Sheets. Please try again in a moment. (' + err.message + ')';
}

// Before Google Sheets, data was saved in this browser. Offer to copy it once,
// if the spreadsheet is still empty.
async function offerBrowserDataCopy() {
  if (localStorage.getItem(BROWSER_DATA_COPIED_KEY)) return;
  const sheetTasks = await Storage.loadTasks();
  const sheetTemplates = await Storage.loadTemplates();
  const local = Storage.readBrowserData();
  if (sheetTasks.length || sheetTemplates.length || (!local.tasks.length && !local.templates.length)) {
    localStorage.setItem(BROWSER_DATA_COPIED_KEY, 'not needed');
    return;
  }
  const what = `${local.tasks.length} task(s) and ${local.templates.length} template(s)`;
  if (confirm(`Copy ${what} from this browser to Google Sheets?\n\n(If you click Cancel, you start with an empty board.)`)) {
    showScreen('loading', 'Copying your data to Google Sheets…');
    await Storage.saveTasks(local.tasks);
    await Storage.saveTemplates(local.templates);
  }
  localStorage.setItem(BROWSER_DATA_COPIED_KEY, 'yes');
}

async function openApp() {
  showScreen('loading', 'Loading your data from Google Sheets…');
  try {
    await Storage.connect();
    await offerBrowserDataCopy();
    const user = await Storage.whoAmI();
    Auth.rememberEmail(user.emailAddress);
    document.getElementById('user-email').textContent = user.emailAddress;
  } catch (err) {
    console.error(err);
    if (err instanceof Auth.AuthError) {
      showScreen('signin', 'Please sign in again.');
    } else {
      showScreen('error', loadErrorMessage(err));
    }
    return;
  }

  document.getElementById('sheet-link').href = Storage.spreadsheetUrl();
  tasks = await Storage.loadTasks();
  if (selectedId && !findTask(selectedId)) {
    selectedId = null;
    localStorage.removeItem(SELECTED_KEY);
  }
  if (!appStarted) {
    appStarted = true;
    setupEvents();
    setupResizers();
    Breakdown.init();
    await Templates.init();
  }
  renderBoard();
  Breakdown.render();
  showScreen('app');
}

async function init() {
  showScreen('loading');

  document.getElementById('signin-button').addEventListener('click', async () => {
    try {
      await Auth.signIn();
    } catch (err) {
      showScreen('signin', 'Sign-in did not work: ' + err.message);
      return;
    }
    openApp();
  });

  document.getElementById('signout-button').addEventListener('click', () => {
    if (savesRunning || failedSaves.size) {
      if (!confirm('Some changes are not saved yet. Sign out anyway?')) return;
    }
    Auth.signOut();
    location.reload();
  });

  document.querySelector('#sync-status .sync-retry').addEventListener('click', retryFailedSaves);

  // "Try again" on the error screen. If Google's sign-in script never loaded, reload the page.
  document.getElementById('error-retry').addEventListener('click', () => {
    if (!window.google) location.reload();
    else if (Auth.isSignedIn()) openApp();
    else showScreen('signin');
  });

  window.addEventListener('online', updateOnlineState);
  window.addEventListener('offline', updateOnlineState);
  document.getElementById('offline-banner').hidden = navigator.onLine;

  // Warn before closing the page while something is still being saved
  window.addEventListener('beforeunload', (e) => {
    if (savesRunning || failedSaves.size) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  try {
    await Auth.init();
  } catch (err) {
    showScreen('error', navigator.onLine ? err.message : 'You are offline. Connect to the internet and try again.');
    return;
  }

  if (Auth.isSignedIn()) openApp();
  else showScreen('signin');
}

init();
