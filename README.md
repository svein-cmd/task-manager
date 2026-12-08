# Svein's Task Manager

A personal kanban task manager that runs as a web page in the browser.

- **To Do**, **Active Follow-Up** and **Tasks Completed** columns with drag-and-drop
- **Task Breakdown & Deliverables** for details, checklists and due dates
- **Message Templates** with copy-to-clipboard and placeholders
- Sign in with Google; data is stored in a Google Sheet in your own Google Drive
- Export to CSV or JSON

## Tech

Plain HTML, CSS and JavaScript. No build step and no framework.
Hosted on GitHub Pages from the `main` branch.

## Run locally

Open `index.html` in Chrome, or start a small local web server in the project folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Status

Built in phases, one branch per phase. See `CLAUDE.md` for the full plan.
