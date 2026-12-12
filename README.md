# Filling Meals

A small web app for searching and keeping recipes – including the recipes from your own copy of the
*Filling Meals* cookbook.

**Live site:** https://yara-youssef.github.io/fillingmeals/

## How it works

- **Load the book:** on first visit, choose the cookbook PDF. It is read *in your browser* with
  [pdf.js](https://mozilla.github.io/pdf.js/) and split into recipes (title, chapter, servings, time,
  ingredients, method, tip). Nothing is uploaded, and no book content is stored in this repository or
  on the website.
- **Search:** type ingredients or names, e.g. `tofu` or `chicken spinach`. Every word must match;
  title and ingredient matches rank first, and matching ingredients are shown on each card.
  Filter by chapter with the chips.
- **Pictures:** any recipe can have an optional picture link (Edit → "Picture link"). It shows at the top of
  the recipe and as a thumbnail on its card; recipes without one look as before. Picture links on book
  recipes are kept when the book is re-imported.
- **Add your own:** "+ Add recipe". Any recipe (book ones too) can be edited or deleted.
- **Storage:** everything is saved in your browser (`localStorage`). Turn on **Google Drive sync** (the ☁
  button) to keep all your devices in step, or use **Export backup** / **Restore backup** by hand.

## Google Drive sync

The app signs in with Google in the browser and keeps a file called **Filling Meals recipes.json** in your
Drive. Every device signed in to the same Google account reads and updates it. There is no server: the app
talks to Google directly.

- **What's synced:** recipes (book and your own), picture links, favorites, and deletions.
- **When:** a couple of seconds after each change, when you open or return to the app, and every few minutes
  while it's open. Changes are merged recipe by recipe, so edits on different devices are all kept; if the
  same recipe is edited on two devices before they sync, the latest edit wins.
- **Permissions:** the app asks only for `drive.file`, which lets it see the files it created itself, not
  the rest of your Drive.
- **Sign-in:** Google's sign-in from a website lasts about an hour. After that the ☁ button says
  **Tap to sync**; one tap carries on (usually without asking anything).

### One-time setup (Google Cloud)

Drive sync needs a Google "OAuth client ID" for this website. It's free and takes about 5 minutes.
Google renames these console pages from time to time, so the labels may differ slightly.

1. Go to <https://console.cloud.google.com/>, sign in, and create a project (e.g. "Filling Meals").
2. **APIs & Services → Library**: search for **Google Drive API** and click **Enable**.
3. **Google Auth Platform** (or **APIs & Services → OAuth consent screen**): click **Get started**,
   enter an app name ("Filling Meals") and your email, choose **External** as the audience, and finish.
4. **Audience**: under **Test users**, add your own Google account (and anyone else who will use sync).
5. **Clients → Create client**: type **Web application**. Under **Authorized JavaScript origins** add
   `https://yara-youssef.github.io` (and `http://localhost:5173` for local development). Create it and copy
   the **Client ID** (it ends in `.apps.googleusercontent.com`). The client ID is not a secret.
6. Put the client ID in `DEFAULT_CLIENT_ID` in `src/lib/sync/index.ts` (this site's ID is already there).
   Alternatively, set it as a repository variable named `GOOGLE_CLIENT_ID` (**Settings → Secrets and
   variables → Actions → Variables**), which overrides the one in the code; then re-run the deploy workflow. For local development, put `VITE_GOOGLE_CLIENT_ID=…` in a
`.env.local` file.

## Code

- `src/lib/pdfLines.ts` – turns PDF pages into text lines
- `src/lib/parseBook.ts` – splits those lines into recipes (anchored on the "Serves N | Prep …" line)
- `src/lib/search.ts` – search and ranking
- `src/lib/store.ts` – saving, add/edit/delete, backup import/export
- `src/lib/sync/` – Google Drive sync: `merge.ts` (combining two copies), `drive.ts` (sign-in and the Drive
  file), `index.ts` (when to sync)
- `src/App.vue`, `src/components/` – the UI

## Development

```sh
npm install
npm run dev      # local dev server
npm run build    # type-check + production build into dist/
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`
(repository Settings → Pages → Source must be **GitHub Actions**).
