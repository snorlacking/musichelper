# Music Helper

Browser piano practice demo. This package contains the app shell, local library, and microphone scoring.

## Run

```bash
npm install
npm run dev
```

Open the local Vite URL, choose the built-in **Ode to Joy** sample, start practice, allow the microphone, and play the first note.

## Shared library contract

Saved pieces live in `localStorage` under `musichelper.pieces` as a JSON array of:

```ts
{ id, title, source, tempoBpm, notes }
```

`source` is `photo`, `search`, or `sample`. Each note is `{ midi, name, startBeat, durationBeats }`.

Photo import and name search are separate modules:

- `src/import/photo` exports `importFromPhoto(file)`
- `src/import/search` exports `searchPieces(query)` and `importSearchResult(id)`

If those modules are absent, the shell says the feature is not wired yet.
