// Task Breakdown & Deliverables panel.
// Shows the selected task: description, checklist of deliverables, email links and due date.
// Every change is saved automatically.

const Breakdown = (() => {
  const STATUS_NAMES = { todo: 'To Do', followup: 'Active Follow-Up', done: 'Tasks Completed' };
  const DETAILS_SAVE_DELAY = 500; // ms to wait after you stop typing before saving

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

    el.title.textContent = task.title;
    const days = daysSince(task.statusChangedDate);
    el.meta.textContent =
      `${STATUS_NAMES[task.status]} · ${daysLabel(days).toLowerCase()} in column · created ${formatDate(task.createdDate)}`;

    if (document.activeElement !== el.details) el.details.value = task.details || '';
    el.details.dataset.taskId = task.id;
    el.due.value = task.dueDate || '';
    el.dueClear.hidden = !task.dueDate;

    renderDeliverables(task);
    renderLinks(task);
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

  function renderLinks(task) {
    const items = task.links.map((link, i) => {
      const li = document.createElement('li');
      li.dataset.index = i;

      const a = document.createElement('a');
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = '✉ ' + (link.text || 'Email');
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
    el.links.replaceChildren(...items);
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
      title: document.getElementById('bd-title'),
      meta: document.getElementById('bd-meta'),
      details: document.getElementById('bd-details'),
      deliverables: document.getElementById('bd-deliverables'),
      progress: document.getElementById('bd-progress'),
      newDeliverable: document.getElementById('bd-new-deliverable'),
      links: document.getElementById('bd-links'),
      newLink: document.getElementById('bd-new-link'),
      due: document.getElementById('bd-due'),
      dueClear: document.getElementById('bd-due-clear'),
    };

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

    // Email links: add
    el.newLink.addEventListener('submit', (e) => {
      e.preventDefault();
      const urlInput = el.newLink.elements.url;
      const textInput = el.newLink.elements.text;
      const url = safeUrl(urlInput.value);
      if (!url) {
        alert('Please paste a full link that starts with https://');
        urlInput.focus();
        return;
      }
      current().links.push({ text: textInput.value.trim(), url });
      urlInput.value = '';
      textInput.value = '';
      saveAndConfirm();
      render();
    });

    // Email links: delete
    el.links.addEventListener('click', (e) => {
      const btn = e.target.closest('.icon-btn');
      if (!btn) return;
      const link = current().links[Number(btn.closest('li').dataset.index)];
      if (!confirm(`Remove this link?\n\n${link.text || 'Email'}`)) return;
      current().links.splice(Number(btn.closest('li').dataset.index), 1);
      saveAndConfirm();
      render();
    });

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
