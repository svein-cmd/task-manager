# Svein's Task Manager

A personal kanban task manager that runs as a web page in Chrome. Built by "vibe coding" with Claude Code.

## About me and how we work

- I'm Svein. I'm not a developer. **One goal of this project is for me to learn git.**
- Talk to me in **Norwegian**. Code, comments, commit messages and the app's UI are in **English**.
- Before running a git command, explain in one or two sentences what it does and why. Do this for each new command the first few times. After that, a short reminder is enough.
- Now and then, let me type git commands myself (for example the first `git commit`, `git push`, creating a branch and merging). Tell me exactly what to type and check the result afterwards.
- Work in small steps. Commit often, with clear messages. Each phase below gets its own branch (`feature/<name>`), and we merge it into `main` with a pull request on GitHub, so I learn the whole flow.
- After each phase, I should see the result live on GitHub Pages before we continue.
- Ask me if something is unclear. Don't guess about how things should look or behave.

## Technical choices

- **Plain HTML, CSS and JavaScript.** No build step and no framework, so it runs directly on GitHub Pages and stays easy to follow. Small libraries from a CDN are fine (for example SortableJS for drag-and-drop).
- **Hosting:** GitHub Pages from the `main` branch. The repo can be public, since no data is stored in the repo. The Google OAuth client ID is not a secret.
- **Sign-in:** My **private Google account** via Google Identity Services (token model) in the browser.
- **Data storage:** A Google Sheet in my Google Drive, used as the database.
  - Use the scope `https://www.googleapis.com/auth/drive.file`, so the app only gets access to files it creates itself. This avoids Google's app verification.
  - On first sign-in, the app creates the spreadsheet "Svein's Task Manager – Data" with the tabs `Tasks` and `Templates`. On later sign-ins, the app finds it again.
  - Suggested columns:
    - `Tasks`: id, title, status (todo | followup | done), createdDate, statusChangedDate, sortOrder, details, deliverables (JSON list with text and done flag), dueDate, links (JSON list with text and url, used for Gmail links), driveLinks (JSON list with text and url, for Google Docs/Drive links)
    - `Templates`: id, title, body, sortOrder
- **Development order:** Build the UI first with `localStorage` as temporary storage, behind a small data layer (`storage.js`). Then replace it with Google Sheets without changing the rest of the code.
- **Logo:** `assets/logo.png` (I'll add it to the repo).
- **Cache busting:** `index.html` loads our CSS and JS files with a version number (for example `?v=8`). Bump it in all places in every change to CSS or JS, so the browser does not use old cached files from GitHub Pages.

## Google setup (guide me step by step when we get there)

1. Create a project in Google Cloud Console.
2. Enable the Google Sheets API and the Google Drive API.
3. Set up the OAuth consent screen as "External", in testing mode, with my own Gmail address as a test user.
4. Create an OAuth Client ID of type "Web application", with authorized JavaScript origins for `http://localhost:<port>` and `https://<username>.github.io`.

## Layout (see sketch.png)

- **Header:** a small logo with the title "Svein's Task Manager" and the tagline "Plan it. Track it. Done." in teal below it. Sign out on the right.
- **Top row: three kanban columns**
  - **To Do:** an input field for a new task. The date (no time) is set automatically when a task is added. Can be sorted by name or by date.
  - **Active Follow-Up:** tasks that are in progress or waiting on input from others.
  - **Tasks Completed:** finished tasks.
  - The columns have a fixed height (about half the screen). Long lists scroll inside the column.
  - Tasks can be dragged between all columns, in both directions, and reordered within a column.
  - Each card shows the title and date, plus how many days it has been in its current column. This is especially useful in Active Follow-Up.
  - I can adjust the width of the columns by dragging the dividers between them. The widths are saved in the browser.
- **Bottom row: two panels**
  - **Task Breakdown & Deliverables:** shows details for the task I click on, in any column. It has a free-text description (the box can be resized in both directions), a checklist of deliverables (add, tick off, delete), email links, Drive links, and an optional due date. Changes are saved automatically. The selected card is highlighted.
    - Version 1 is **text only**. Images (pasting screenshots, stored in a Drive folder) come in a later version.
  - **Message Templates:** independent of the tasks. This is a list of ready-made replies I use often.
    - Each template has a title and text. A **Copy** button puts the text on the clipboard and briefly shows "Copied ✓".
    - I can add, edit, delete and search templates.
    - Placeholders like `{name}`: when I copy a template that contains placeholders, the app asks me for the values first.
    - **Import from Notepad:** I keep my templates in `.txt` files today. Support uploading or pasting a text file where each template starts with a line `# Title`, followed by the template text until the next `#` line.
- Ability to delete a task (with confirmation) and to edit the title (double-click).

## Phases (one branch each)

0. **Setup:** repo, `README.md`, `.gitignore`, first commit, push to GitHub, turn on GitHub Pages. Go through the git basics with me.
1. **Layout:** header, logo, the five panels, responsive. Static content. Deploy and check it live.
2. **Kanban:** add, drag, sort, delete and edit tasks, column widths, with `localStorage`.
3. **Task Breakdown & Deliverables.**
4. **Message Templates**, including Notepad import and placeholders.
5. **Google sign-in and Google Sheets as storage**, replacing `localStorage`.
6. ~~**Export** (CSV and JSON).~~ Dropped: not needed, since the data is already in Google Sheets.
7. **Polish:** look and feel, keyboard shortcuts, error messages when the network or sign-in fails.

Later ideas (not now): images in Breakdown, due-date reminders, dark mode, export (CSV of tasks, JSON backup).
