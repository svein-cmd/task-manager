// Data layer: Google Sheets.
// The rest of the app only talks to Storage. It has the same functions as the old
// localStorage version (loadTasks, saveTasks, loadTemplates, saveTemplates), plus connect().
//
// Your data lives in the spreadsheet "Svein's Task Manager – Data" in your Google Drive,
// with one tab for tasks and one for templates. Each save writes the whole tab.

const Storage = (() => {
  const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
  const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
  const SPREADSHEET_ID_KEY = 'tm.spreadsheetId';

  const TASK_COLUMNS = ['id', 'title', 'status', 'createdDate', 'statusChangedDate', 'sortOrder',
    'details', 'deliverables', 'dueDate', 'links', 'driveLinks', 'priority'];
  const TEMPLATE_COLUMNS = ['id', 'title', 'body', 'sortOrder'];
  const JSON_COLUMNS = ['deliverables', 'links', 'driveLinks'];
  const DATE_COLUMNS = ['createdDate', 'statusChangedDate', 'dueDate'];

  let spreadsheetId = null;
  let cache = { tasks: [], templates: [] };
  // How many data rows each tab had last time, so old rows can be blanked out when the list shrinks
  const rowCounts = { Tasks: 0, Templates: 0 };

  // ---------- Talking to Google ----------

  async function api(url, options = {}, retried = false) {
    const token = await Auth.getToken();
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    if (response.status === 401 && !retried) {
      // The token was not accepted: get a new one and try once more
      Auth.forgetToken();
      return api(url, options, true);
    }
    if (!response.ok) {
      const text = await response.text();
      const err = new Error(`Google ${response.status}: ${text.slice(0, 300)}`);
      err.status = response.status;
      throw err;
    }
    return response.status === 204 ? null : response.json();
  }

  // ---------- Converting between rows and objects ----------

  // A date typed by hand in Google Sheets can come back as a day number; turn it into "YYYY-MM-DD".
  function toIsoDate(value) {
    if (typeof value === 'number') {
      const d = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
      return d.toISOString().slice(0, 10);
    }
    return value == null ? '' : String(value);
  }

  function rowsToObjects(rows, columns) {
    if (!rows || rows.length < 2) return [];
    const header = rows[0].map((h) => String(h).trim());
    return rows.slice(1)
      .map((row) => {
        const obj = {};
        for (const col of columns) {
          const i = header.indexOf(col);
          let value = i >= 0 ? row[i] : '';
          if (value === undefined || value === null) value = '';
          if (JSON_COLUMNS.includes(col)) {
            try { value = value ? JSON.parse(value) : []; } catch (err) { value = []; }
            if (!Array.isArray(value)) value = [];
          } else if (DATE_COLUMNS.includes(col)) {
            value = toIsoDate(value);
          } else if (col === 'sortOrder') {
            value = Number(value) || 0;
          } else {
            value = String(value);
          }
          obj[col] = value;
        }
        return obj;
      })
      .filter((obj) => obj.id);
  }

  function objectsToRows(items, columns) {
    return items.map((item) => columns.map((col) => {
      const value = item[col];
      if (JSON_COLUMNS.includes(col)) return JSON.stringify(value || []);
      if (col === 'sortOrder') return Number(value) || 0;
      return value == null ? '' : String(value);
    }));
  }

  // ---------- Finding or creating the spreadsheet ----------

  async function stillExists(id) {
    try {
      const file = await api(`${DRIVE_API}/${id}?fields=id,trashed`);
      return !file.trashed;
    } catch (err) {
      if (err.status === 404) return false;
      throw err;
    }
  }

  async function findSpreadsheet() {
    const name = CONFIG.SPREADSHEET_NAME.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const q = `name = '${name}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
    const result = await api(`${DRIVE_API}?q=${encodeURIComponent(q)}&orderBy=createdTime&fields=files(id)`);
    return result.files.length ? result.files[0].id : null;
  }

  async function createSpreadsheet() {
    const sheet = (title, index) => ({ properties: { title, index, gridProperties: { frozenRowCount: 1 } } });
    const created = await api(SHEETS_API, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: CONFIG.SPREADSHEET_NAME },
        sheets: [sheet('Tasks', 0), sheet('Templates', 1)],
      }),
    });
    // Bold header rows
    await api(`${SHEETS_API}/${created.spreadsheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: created.sheets.map((s) => ({
          repeatCell: {
            range: { sheetId: s.properties.sheetId, startRowIndex: 0, endRowIndex: 1 },
            cell: { userEnteredFormat: { textFormat: { bold: true } } },
            fields: 'userEnteredFormat.textFormat.bold',
          },
        })),
      }),
    });
    return created.spreadsheetId;
  }

  // ---------- Writing ----------

  // Writes the header and all rows to a tab in one call. Rows that are no longer used are blanked.
  async function writeTab(tab, columns, items) {
    const rows = objectsToRows(items, columns);
    const blanks = Math.max(0, rowCounts[tab] - rows.length);
    const values = [columns, ...rows, ...Array.from({ length: blanks }, () => columns.map(() => ''))];
    const range = encodeURIComponent(`${tab}!A1`);
    await api(`${SHEETS_API}/${spreadsheetId}/values/${range}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ range: `${tab}!A1`, majorDimension: 'ROWS', values }),
    });
    rowCounts[tab] = rows.length;
  }

  // Makes sure only one save per tab runs at a time. If you change something while a save
  // is running, the newest version is saved right after.
  function makeSaver(tab, columns) {
    let running = null;
    let next = null;
    return function saveTab(items) {
      next = items.map((item) => ({ ...item })); // snapshot of the data right now
      if (!running) {
        running = (async () => {
          try {
            while (next) {
              const batch = next;
              next = null;
              await writeTab(tab, columns, batch);
            }
          } finally {
            running = null;
          }
        })();
      }
      return running;
    };
  }

  const saveTasksTab = makeSaver('Tasks', TASK_COLUMNS);
  const saveTemplatesTab = makeSaver('Templates', TEMPLATE_COLUMNS);

  // ---------- Public functions ----------

  return {
    // Find the spreadsheet (or create it on first sign-in) and load everything.
    // Returns { created } so the app can offer to copy old browser data.
    async connect() {
      let created = false;
      spreadsheetId = localStorage.getItem(SPREADSHEET_ID_KEY);
      if (spreadsheetId && !(await stillExists(spreadsheetId))) spreadsheetId = null;
      if (!spreadsheetId) spreadsheetId = await findSpreadsheet();
      if (!spreadsheetId) {
        spreadsheetId = await createSpreadsheet();
        created = true;
      }
      localStorage.setItem(SPREADSHEET_ID_KEY, spreadsheetId);

      const ranges = ['Tasks!A1:Z', 'Templates!A1:Z'].map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
      const data = await api(`${SHEETS_API}/${spreadsheetId}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE`);
      const [taskRows, templateRows] = data.valueRanges.map((r) => r.values || []);
      rowCounts.Tasks = Math.max(0, taskRows.length - 1);
      rowCounts.Templates = Math.max(0, templateRows.length - 1);
      cache = {
        tasks: rowsToObjects(taskRows, TASK_COLUMNS),
        templates: rowsToObjects(templateRows, TEMPLATE_COLUMNS),
      };
      return { created };
    },

    // Link to open the spreadsheet in Google Sheets
    spreadsheetUrl() {
      return spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : null;
    },

    async loadTasks() {
      return cache.tasks;
    },

    async saveTasks(tasks) {
      cache.tasks = tasks;
      return saveTasksTab(tasks);
    },

    async loadTemplates() {
      return cache.templates;
    },

    async saveTemplates(templates) {
      cache.templates = templates;
      return saveTemplatesTab(templates);
    },

    // Who is signed in: { emailAddress, displayName }
    async whoAmI() {
      const about = await api('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)');
      return about.user;
    },

    // Data saved in this browser before Google Sheets (phase 2–4), for the one-time copy.
    readBrowserData() {
      const read = (key) => {
        try { return JSON.parse(localStorage.getItem(key)) || []; } catch (err) { return []; }
      };
      return { tasks: read('tm.tasks'), templates: read('tm.templates') };
    },
  };
})();
