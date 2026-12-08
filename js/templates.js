// Message Templates panel.
// A list of ready-made replies: add, edit, delete, search, reorder, copy (with {placeholders})
// and import from Notepad .txt files.

const Templates = (() => {
  // A placeholder is text in curly braces, for example {name} or {company name}.
  const PLACEHOLDER = /\{([^{}\n]+)\}/g;
  // In an imported file, a new template starts with a line like "# Title" (hash, space, title).
  // A line like "#basis" (no space) is treated as normal text, so hashtags are safe.
  const HEADING = /^#\s+(.+)$/;

  let templates = [];
  let el = {};
  let sortable = null;
  let editingId = null; // id of the template open in the editor, or null for a new one
  let importItems = []; // templates parsed from a file, waiting for you to confirm

  // ---------- Helpers ----------

  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function sorted() {
    return [...templates].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  function findTemplate(id) {
    return templates.find((t) => t.id === id);
  }

  function sameTitle(a, b) {
    return a.trim().localeCompare(b.trim(), undefined, { sensitivity: 'base' }) === 0;
  }

  function save() {
    return Storage.saveTemplates(templates).catch((err) => {
      console.error(err);
      alert('Could not save your templates.');
    });
  }

  // Unique placeholder names in the order they first appear.
  function placeholdersIn(text) {
    const names = [];
    for (const match of text.matchAll(PLACEHOLDER)) {
      const name = match[1].trim();
      if (name && !names.includes(name)) names.push(name);
    }
    return names;
  }

  function fillPlaceholders(text, values) {
    return text.replace(PLACEHOLDER, (whole, name) => {
      const value = values[name.trim()];
      return value ? value : whole; // leave {name} as it is if you left the field empty
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      // Older fallback in case the clipboard API is not allowed
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
  }

  // Briefly change the Copy button text to "Copied ✓".
  function flashCopied(id) {
    const btn = el.list.querySelector(`.template[data-id="${id}"] .copy-btn`);
    if (!btn) return;
    btn.textContent = 'Copied ✓';
    btn.classList.add('is-copied');
    clearTimeout(btn.resetTimer);
    btn.resetTimer = setTimeout(() => {
      btn.textContent = 'Copy';
      btn.classList.remove('is-copied');
    }, 1500);
  }

  // ---------- Rendering ----------

  function render() {
    const query = el.search.value.trim().toLowerCase();
    const visible = sorted().filter((t) =>
      !query || t.title.toLowerCase().includes(query) || t.body.toLowerCase().includes(query));

    el.list.replaceChildren(...visible.map(renderItem));

    if (templates.length === 0) {
      el.empty.textContent = 'No templates yet. Click "+ New" or "Import".';
    } else if (visible.length === 0) {
      el.empty.textContent = 'No templates match your search.';
    } else {
      el.empty.textContent = '';
    }
    el.empty.hidden = !el.empty.textContent;

    // Reordering only makes sense when the whole list is shown
    sortable.option('disabled', !!query);
    el.list.classList.toggle('is-filtered', !!query);
  }

  function renderItem(t) {
    const li = document.createElement('li');
    li.className = 'template';
    li.dataset.id = t.id;

    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.title = 'Drag to reorder';
    handle.textContent = '⋮⋮';

    const text = document.createElement('button');
    text.type = 'button';
    text.className = 'template-text';
    text.title = 'Click to edit';
    const title = document.createElement('span');
    title.className = 'template-title';
    title.textContent = t.title;
    const preview = document.createElement('span');
    preview.className = 'template-preview';
    preview.textContent = t.body.replace(/\s+/g, ' ').trim();
    text.append(title, preview);

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-secondary btn-small copy-btn';
    copy.textContent = 'Copy';

    li.append(handle, text, copy);
    return li;
  }

  // ---------- Copy ----------

  function startCopy(id) {
    const t = findTemplate(id);
    const names = placeholdersIn(t.body);
    if (names.length === 0) {
      copyText(t.body).then(() => flashCopied(id));
      return;
    }

    // Ask for the placeholder values first
    el.fillTitle.textContent = t.title;
    el.fillFields.replaceChildren(...names.map((name, i) => {
      const label = document.createElement('label');
      label.className = 'fill-field';
      const span = document.createElement('span');
      span.textContent = name;
      const input = document.createElement('input');
      input.type = 'text';
      input.dataset.name = name;
      input.autocomplete = 'off';
      if (i === 0) input.autofocus = true;
      label.append(span, input);
      return label;
    }));
    el.fillDialog.dataset.id = id;
    updateFillPreview();
    el.fillDialog.showModal();
  }

  function fillValues() {
    const values = {};
    el.fillFields.querySelectorAll('input').forEach((input) => {
      values[input.dataset.name] = input.value.trim();
    });
    return values;
  }

  function updateFillPreview() {
    const t = findTemplate(el.fillDialog.dataset.id);
    el.fillPreview.textContent = fillPlaceholders(t.body, fillValues());
  }

  // ---------- Editor ----------

  function openEditor(id) {
    editingId = id;
    const t = id ? findTemplate(id) : null;
    el.editHeading.textContent = t ? 'Edit template' : 'New template';
    el.editTitle.value = t ? t.title : '';
    el.editBody.value = t ? t.body : '';
    el.editDelete.hidden = !t;
    el.editDialog.showModal();
    el.editTitle.focus();
  }

  function saveEditor() {
    const title = el.editTitle.value.trim();
    const body = el.editBody.value.replace(/\s+$/, '');
    if (!title) {
      el.editTitle.focus();
      return false;
    }
    if (editingId) {
      const t = findTemplate(editingId);
      t.title = title;
      t.body = body;
    } else {
      // New templates go to the top of the list
      const top = templates.length ? Math.min(...templates.map((t) => t.sortOrder)) - 1 : 0;
      templates.push({ id: newId(), title, body, sortOrder: top });
    }
    save();
    render();
    return true;
  }

  function deleteFromEditor() {
    const t = findTemplate(editingId);
    if (!confirm(`Delete this template?\n\n"${t.title}"`)) return;
    templates = templates.filter((x) => x.id !== editingId);
    save();
    render();
    el.editDialog.close();
  }

  // ---------- Import ----------

  // Turn Notepad text into templates. Each template starts with "# Title",
  // followed by its text until the next "# ..." line.
  function parseTemplates(text) {
    const result = [];
    let current = null;
    for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
      const heading = line.match(HEADING);
      if (heading) {
        current = { title: heading[1].trim(), lines: [] };
        result.push(current);
      } else if (current) {
        current.lines.push(line);
      }
      // Text before the first "# Title" line is ignored
    }
    return result.map((t) => ({
      title: t.title,
      body: t.lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, ''),
    }));
  }

  // Read a file as UTF-8. Older Notepad files may be saved as "ANSI" (Windows-1252);
  // if the file is not valid UTF-8 we read it that way, so æ, ø and å still work.
  async function readTextFile(file) {
    const bytes = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (err) {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }

  function openImport() {
    el.importText.value = '';
    el.importFile.value = '';
    showImportStep('input');
    el.importDialog.showModal();
  }

  function showImportStep(step) {
    el.importInput.hidden = step !== 'input';
    el.importPreview.hidden = step !== 'preview';
    el.importBack.hidden = step !== 'preview';
    el.importNext.hidden = step !== 'input';
    el.importConfirm.hidden = step !== 'preview';
  }

  async function previewImport() {
    let text = el.importText.value;
    for (const file of el.importFile.files) {
      text += '\n' + (await readTextFile(file));
    }
    importItems = parseTemplates(text).filter((t) => t.title);
    if (importItems.length === 0) {
      alert('No templates found.\n\nEach template must start with a line like:\n# My template title');
      return;
    }

    el.importList.replaceChildren(...importItems.map((item, i) => {
      const exists = templates.some((t) => sameTitle(t.title, item.title));
      const li = document.createElement('li');
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !exists; // duplicates are not imported unless you tick them
      check.dataset.index = i;
      const info = document.createElement('span');
      info.className = 'import-info';
      const title = document.createElement('strong');
      title.textContent = item.title;
      const preview = document.createElement('span');
      preview.className = 'template-preview';
      preview.textContent = item.body.replace(/\s+/g, ' ').trim() || '(empty)';
      info.append(title, preview);
      label.append(check, info);
      if (exists) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = 'Already exists – tick to replace';
        label.append(badge);
      }
      li.append(label);
      return li;
    }));
    updateImportCount();
    showImportStep('preview');
  }

  function updateImportCount() {
    const n = el.importList.querySelectorAll('input:checked').length;
    el.importConfirm.textContent = n === 1 ? 'Import 1 template' : `Import ${n} templates`;
    el.importConfirm.disabled = n === 0;
  }

  function confirmImport() {
    let bottom = templates.length ? Math.max(...templates.map((t) => t.sortOrder)) : 0;
    el.importList.querySelectorAll('input:checked').forEach((check) => {
      const item = importItems[Number(check.dataset.index)];
      const existing = templates.find((t) => sameTitle(t.title, item.title));
      if (existing) {
        existing.body = item.body; // replace the text, keep its place in the list
      } else {
        templates.push({ id: newId(), title: item.title, body: item.body, sortOrder: ++bottom });
      }
    });
    save();
    render();
    el.importDialog.close();
  }

  // ---------- Setup ----------

  async function init() {
    const $ = (id) => document.getElementById(id);
    el = {
      list: $('template-list'),
      empty: $('template-empty'),
      search: $('template-search'),
      newBtn: $('template-new'),
      importBtn: $('template-import'),

      editDialog: $('template-dialog'),
      editForm: $('template-form'),
      editHeading: $('template-dialog-heading'),
      editTitle: $('template-title-input'),
      editBody: $('template-body-input'),
      editDelete: $('template-delete'),

      fillDialog: $('fill-dialog'),
      fillForm: $('fill-form'),
      fillTitle: $('fill-title'),
      fillFields: $('fill-fields'),
      fillPreview: $('fill-preview'),

      importDialog: $('import-dialog'),
      importInput: $('import-step-input'),
      importPreview: $('import-step-preview'),
      importFile: $('import-file'),
      importText: $('import-text'),
      importList: $('import-list'),
      importBack: $('import-back'),
      importNext: $('import-next'),
      importConfirm: $('import-confirm'),
    };

    templates = await Storage.loadTemplates();

    sortable = new Sortable(el.list, {
      handle: '.drag-handle',
      animation: 150,
      ghostClass: 'card-ghost',
      onEnd: () => {
        el.list.querySelectorAll('.template').forEach((li, i) => {
          findTemplate(li.dataset.id).sortOrder = i;
        });
        save();
      },
    });

    // List
    el.search.addEventListener('input', render);
    el.newBtn.addEventListener('click', () => openEditor(null));
    el.importBtn.addEventListener('click', openImport);
    el.list.addEventListener('click', (e) => {
      const li = e.target.closest('.template');
      if (!li) return;
      if (e.target.closest('.copy-btn')) startCopy(li.dataset.id);
      else if (e.target.closest('.template-text')) openEditor(li.dataset.id);
    });

    // Editor dialog
    el.editForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (saveEditor()) el.editDialog.close();
    });
    el.editDelete.addEventListener('click', deleteFromEditor);

    // Placeholder dialog
    el.fillFields.addEventListener('input', updateFillPreview);
    el.fillForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = el.fillDialog.dataset.id;
      copyText(el.fillPreview.textContent).then(() => flashCopied(id));
      el.fillDialog.close();
    });

    // Import dialog
    el.importNext.addEventListener('click', previewImport);
    el.importBack.addEventListener('click', () => showImportStep('input'));
    el.importConfirm.addEventListener('click', confirmImport);
    el.importList.addEventListener('change', updateImportCount);

    // Every "Cancel" button closes its dialog
    document.querySelectorAll('dialog [data-close]').forEach((btn) => {
      btn.addEventListener('click', () => btn.closest('dialog').close());
    });

    render();
  }

  return { init };
})();
