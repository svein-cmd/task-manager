// Task Breakdown & Deliverables panel.
// Shows the selected task: description, checklist of deliverables, email and Drive links, and due date.
// Every change is saved automatically.

const Breakdown = (() => {
  const STATUS_NAMES = { todo: 'To Do', followup: 'Active Follow-Up', done: 'Tasks Completed' };
  const DETAILS_SAVE_DELAY = 500; // ms to wait after you stop typing before saving
  const DETAILS_SIZE_KEY = 'tm.detailsSize'; // { width, height } of the description box, saved in this browser
  const MIN_DETAILS_PX = 200;
  const MIN_RIGHT_COLUMN_PX = 240; // keep at least this much room for deliverables and links

  // The two kinds of links. Each is a list of { text, url } on the task.
  const LINK_KINDS = {
    links: { what: 'Email', label: (link) => '✉ ' + (link.text || 'Email') },
    driveLinks: { what: 'Drive link', label: (link) => driveIcon(link.url) + ' ' + (link.text || driveName(link.url)) },
  };

  let el = {};
  let detailsTimer = null;
  let savedTimer = null;

  function current() {
    return selectedId ? findTask(selectedId) : null;
  }

  // Save, then show a short "Saved ✓" in the panel header.
  function saveAndConfirm() {
    save().then((ok) => {
      if (!ok) return;
      el.status.textContent = 'Saved ✓';
      el.status.classList.add('visible');
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => el.status.classList.remove('visible'), 1500);
    });
  }

  // Only allow normal web links (no "javascript:" or other tricks).
  function safeUrl(text) {
    try {
      const url = new URL(text.trim());
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch (err) {
      return null;
    }
  }

  // A folder gets a folder icon, everything else a document icon.
  function driveIcon(url) {
    return /\/folders\//.test(url) ? '📁' : '📄';
  }

  // A sensible name when you leave the label empty.
  function driveName(url) {
    if (/\/folders\//.test(url)) return 'Drive folder';
    if (/\/document\//.test(url)) return 'Google Doc';
    if (/\/spreadsheets\//.test(url)) return 'Google Sheet';
    if (/\/presentation\//.test(url)) return 'Google Slides';
    if (/\/forms\//.test(url)) return 'Google Form';
    return 'Drive file';
  }

  // ---------- Rendering ----------

  function render() {
    // If you are typing a description for another task, save it first.
    flushDetails();

    const task = current();
    el.empty.hidden = !!task;
    el.body.hidden = !task;
    if (!task) return;

    if (!task.deliverables) task.deliverables = [];
    if (!task.links) task.links = [];
    if (!task.driveLinks) task.driveLinks = [];

    el.title.textContent = task.title;
    renderPriority(task);
    const days = daysSince(task.statusChangedDate);
    el.meta.textContent =
      `${STATUS_NAMES[task.status]} · ${daysLabel(days).toLowerCase()} in column · created ${formatDate(task.createdDate)}`;

    if (document.activeElement !== el.details) el.details.value = task.details || '';
    el.details.dataset.taskId = task.id;
    applySavedDetailsSize();
    el.due.value = task.dueDate || '';
    el.dueClear.hidden = !task.dueDate;

    renderDeliverables(task);
    renderLinks(task, 'links');
    renderLinks(task, 'driveLinks');
  }

  // Priority: coloured stripe next to the title and a label you can click to change it
  function renderPriority(task) {
    const p = priorityOf(task);
    if (p) el.head.dataset.priority = p;
    else delete el.head.dataset.priority;
    el.priority.textContent = p ? `${PRIORITY_NAMES[p]} priority` : 'Set priority';
    el.priority.title = priorityTooltip(task);
  }

  function renderDeliverables(task) {
    const items = task.deliverables.map((d, i) => {
      const li = document.createElement('li');
      li.dataset.index = i;
      if (d.done) li.classList.add('is-done');

      const handle = document.createElement('span');
      handle.className = 'drag-handle';
      handle.title = 'Drag to reorder';
      handle.textContent = '⋮⋮';

      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !!d.done;
      check.setAttribute('aria-label', 'Done');

      const text = document.createElement('span');
      text.className = 'checklist-text';
      text.textContent = d.text;
      text.title = 'Double-click to edit';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn';
      del.setAttribute('aria-label', 'Delete deliverable');
      del.title = 'Delete';
      del.textContent = '×';

      li.append(handle, check, text, del);
      return li;
    });
    el.deliverables.replaceChildren(...items);

    const total = task.deliverables.length;
    const done = task.deliverables.filter((d) => d.done).length;
    el.progress.textContent = total ? `${done}/${total}` : '';
  }

  function renderLinks(task, field) {
    const items = task[field].map((link, i) => {
      const li = document.createElement('li');
      li.dataset.index = i;

      const a = document.createElement('a');
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = LINK_KINDS[field].label(link);
      a.title = link.url;

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn';
      del.setAttribute('aria-label', 'Delete link');
      del.title = 'Delete';
      del.textContent = '×';

      li.append(a, del);
      return li;
    });
    el.linkLists[field].replaceChildren(...items);
  }

  // Add and delete for one link list ('links' or 'driveLinks')
  function setupLinkList(field, list, form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const urlInput = form.elements.url;
      const textInput = form.elements.text;
      const url = safeUrl(urlInput.value);
      if (!url) {
        alert('Please paste a full link that starts with https://');
        urlInput.focus();
        return;
      }
      current()[field].push({ text: textInput.value.trim(), url });
      urlInput.value = '';
      textInput.value = '';
      saveAndConfirm();
      render();
    });

    list.addEventListener('click', (e) => {
      const btn = e.target.closest('.icon-btn');
      if (!btn) return;
      const index = Number(btn.closest('li').dataset.index);
      const link = current()[field][index];
      if (!confirm(`Remove this link?\n\n${LINK_KINDS[field].label(link)}`)) return;
      current()[field].splice(index, 1);
      saveAndConfirm();
      render();
    });
  }

  // ---------- Description box size ----------
  // You can drag the corner of the description box to make it wider/narrower and taller/shorter.
  // The left column follows the box, and the size is remembered in this browser.

  function savedDetailsSize() {
    try { return JSON.parse(localStorage.getItem(DETAILS_SIZE_KEY)); } catch (err) { return null; }
  }

  function applyDetailsWidth(px) {
    // While the app is still hidden the panel has no width yet; then skip the limit
    const max = el.grid.clientWidth ? el.grid.clientWidth - MIN_RIGHT_COLUMN_PX - 20 : Infinity;
    const width = Math.round(Math.max(MIN_DETAILS_PX, Math.min(px, max)));
    el.grid.style.setProperty('--details-width', width + 'px');
    el.details.style.width = width + 'px';
  }

  function applySavedDetailsSize() {
    const size = savedDetailsSize();
    if (!size || el.body.hidden) return;
    if (size.width) applyDetailsWidth(size.width);
    if (size.height) el.details.style.height = size.height + 'px';
  }

  function setupDetailsResize() {
    let resizing = false;
    el.details.addEventListener('pointerdown', () => { resizing = true; });
    window.addEventListener('pointerup', () => {
      if (!resizing) return;
      resizing = false;
      const size = { width: el.details.offsetWidth, height: el.details.offsetHeight };
      const old = savedDetailsSize() || {};
      if (size.width !== old.width || size.height !== old.height) {
        localStorage.setItem(DETAILS_SIZE_KEY, JSON.stringify(size));
      }
    });
    // While you drag the corner, let the column follow the box
    new ResizeObserver(() => {
      if (resizing && !isSingleColumn()) applyDetailsWidth(el.details.offsetWidth);
    }).observe(el.details);
    window.addEventListener('resize', applySavedDetailsSize);
  }

  // On phones the panel is one column, and the box always uses the full width
  function isSingleColumn() {
    return getComputedStyle(el.grid).gridTemplateColumns.split(' ').length < 2;
  }

  // ---------- Description ----------

  function flushDetails() {
    if (!detailsTimer) return;
    clearTimeout(detailsTimer);
    detailsTimer = null;
    saveAndConfirm();
  }

  function onDetailsInput() {
    const task = findTask(el.details.dataset.taskId);
    if (!task) return;
    const hadDetails = !!(task.details || '').trim();
    task.details = el.details.value;
    // Update the card icon when the description goes from empty to filled or back.
    if (hadDetails !== !!task.details.trim()) renderBoard();
    clearTimeout(detailsTimer);
    detailsTimer = setTimeout(() => { detailsTimer = null; saveAndConfirm(); }, DETAILS_SAVE_DELAY);
  }

  // ---------- Setup ----------

  function init() {
    el = {
      empty: document.getElementById('breakdown-empty'),
      body: document.getElementById('breakdown-body'),
      status: document.getElementById('save-status'),
      head: document.getElementById('bd-head'),
      title: document.getElementById('bd-title'),
      priority: document.getElementById('bd-priority'),
      meta: document.getElementById('bd-meta'),
      details: document.getElementById('bd-details'),
      grid: document.querySelector('#breakdown-body .breakdown-grid'),
      deliverables: document.getElementById('bd-deliverables'),
      progress: document.getElementById('bd-progress'),
      newDeliverable: document.getElementById('bd-new-deliverable'),
      linkLists: {
        links: document.getElementById('bd-links'),
        driveLinks: document.getElementById('bd-drive-links'),
      },
      newLink: document.getElementById('bd-new-link'),
      due: document.getElementById('bd-due'),
      dueClear: document.getElementById('bd-due-clear'),
    };

    // Priority label: click to change, same as the stripe on the card
    el.priority.addEventListener('click', () => {
      const task = current();
      if (task) cyclePriority(task.id);
    });

    // Title: double-click to edit, same as on the card
    el.title.addEventListener('dblclick', () => {
      const task = current();
      inlineEdit(el.title, task.title, (text) => {
        // inlineEdit replaced the heading with an input; put the heading back
        document.querySelector('#breakdown-body .inline-edit-input').replaceWith(el.title);
        if (text) {
          task.title = text;
          saveAndConfirm();
          renderBoard();
        }
        render();
      });
    });

    // Description
    setupDetailsResize();
    el.details.addEventListener('input', onDetailsInput);
    el.details.addEventListener('blur', flushDetails);

    // Deliverables: add
    el.newDeliverable.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = el.newDeliverable.querySelector('input');
      const text = input.value.trim();
      if (!text) return;
      current().deliverables.push({ text, done: false });
      input.value = '';
      saveAndConfirm();
      render();
      input.focus();
    });

    // Deliverables: tick off
    el.deliverables.addEventListener('change', (e) => {
      if (e.target.type !== 'checkbox') return;
      const index = Number(e.target.closest('li').dataset.index);
      current().deliverables[index].done = e.target.checked;
      saveAndConfirm();
      render();
    });

    // Deliverables: delete
    el.deliverables.addEventListener('click', (e) => {
      const btn = e.target.closest('.icon-btn');
      if (!btn) return;
      const index = Number(btn.closest('li').dataset.index);
      current().deliverables.splice(index, 1);
      saveAndConfirm();
      render();
    });

    // Deliverables: double-click to edit the text
    el.deliverables.addEventListener('dblclick', (e) => {
      const span = e.target.closest('.checklist-text');
      if (!span) return;
      const item = current().deliverables[Number(span.closest('li').dataset.index)];
      inlineEdit(span, item.text, (text) => {
        if (text) {
          item.text = text;
          saveAndConfirm();
        }
        render();
      });
    });

    // Deliverables: drag to reorder
    new Sortable(el.deliverables, {
      handle: '.drag-handle',
      animation: 150,
      ghostClass: 'card-ghost',
      onEnd: (e) => {
        if (e.oldIndex === e.newIndex) return;
        const list = current().deliverables;
        const [moved] = list.splice(e.oldIndex, 1);
        list.splice(e.newIndex, 0, moved);
        saveAndConfirm();
        render();
      },
    });

    // Email links and Drive links
    setupLinkList('links', el.linkLists.links, el.newLink);
    setupLinkList('driveLinks', el.linkLists.driveLinks, document.getElementById('bd-new-drive-link'));

    // Due date
    el.due.addEventListener('change', () => {
      current().dueDate = el.due.value;
      saveAndConfirm();
      render();
    });
    el.dueClear.addEventListener('click', () => {
      current().dueDate = '';
      saveAndConfirm();
      render();
    });

    // Save a half-typed description if the page is closed
    window.addEventListener('beforeunload', flushDetails);
  }

  return { init, render };
})();
