# Year in a page

A one-page year calendar that runs in the browser. Paint days with your own categories (project phases, habits, bills, birthdays, holidays), switch between five layouts, and print it.

No build step: it's plain HTML, CSS and JavaScript, so any static host works (GitHub Pages, Netlify, Cloudflare Pages).

## Run it locally

Browsers won't load the modules from a `file://` address, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Publish on GitHub Pages

Push this folder to a repo, then in the repo's Settings › Pages pick "Deploy from a branch", branch `main`, folder `/ (root)`.

## Where things are

| File | What it does |
|---|---|
| `index.html`, `style.css` | Page and look |
| `app.js` | Calendar, painting, dialogs, setup wizard, sync |
| `lib.js` | Date maths, layouts, .ics reader, notes reader for smart presets (no browser code) |
| `services.js` | Public holidays, smart presets, GitHub Gist sync |
| `test.mjs` | Checks for `lib.js`: `node test.mjs` |

## Services it talks to

- Public holidays: [Nager.Date](https://date.nager.at), free, no key.
- Sync: a private GitHub Gist, using a token with only the `gist` permission.

Your data and token stay in your browser's storage. Nothing is stored in the repo.
