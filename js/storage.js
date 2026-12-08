// Data layer.
// The rest of the app only talks to Storage, never to localStorage directly.
// In phase 5 this file is replaced with a Google Sheets version that has the same functions.
// All functions return Promises, because Google Sheets calls will be asynchronous.

const Storage = (() => {
  const TASKS_KEY = 'tm.tasks';
  const TEMPLATES_KEY = 'tm.templates';

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      console.error('Could not read ' + key, err);
      return fallback;
    }
  }

  return {
    // Returns an array of task objects:
    // { id, title, status, createdDate, statusChangedDate, sortOrder, details, deliverables, dueDate, links }
    async loadTasks() {
      return read(TASKS_KEY, []);
    },

    // Saves the full list of tasks.
    async saveTasks(tasks) {
      localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    },

    // Returns an array of template objects: { id, title, body, sortOrder }
    async loadTemplates() {
      return read(TEMPLATES_KEY, []);
    },

    // Saves the full list of templates.
    async saveTemplates(templates) {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
    },
  };
})();
