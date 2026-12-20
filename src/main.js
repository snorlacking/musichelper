import "./styles.css";
import { persistLibrary, listPieces, savePiece, deletePiece } from "./library.js";
import { getPhotoImporter, getSearchImporter } from "./importers.js";
import { PracticeSession } from "./practice.js";
import { midiToName } from "./notes.js";

const views = ["library", "photo", "search", "practice"];
let selectedId = null;
let session = null;

const els = {
  libraryList: document.querySelector("#library-list"),
  photoInput: document.querySelector("#photo-input"),
  photoRead: document.querySelector("#photo-read"),
  photoStatus: document.querySelector("#photo-status"),
  photoError: document.querySelector("#photo-error"),
  searchForm: document.querySelector("#search-form"),
  searchInput: document.querySelector("#search-input"),
  searchStatus: document.querySelector("#search-status"),
  searchResults: document.querySelector("#search-results"),
  practiceTitle: document.querySelector("#practice-title"),
  practiceMeta: document.querySelector("#practice-meta"),
  practiceScore: document.querySelector("#practice-score"),
  practiceStart: document.querySelector("#practice-start"),
  practiceStop: document.querySelector("#practice-stop"),
  practiceStatus: document.querySelector("#practice-status"),
  heardNote: document.querySelector("#heard-note"),
  expectedNote: document.querySelector("#expected-note"),
  lastGrade: document.querySelector("#last-grade"),
  keyboard: document.querySelector("#keyboard"),
  noteLane: document.querySelector("#note-lane"),
  summary: document.querySelector("#summary"),
};

function showView(name) {
  for (const view of views) {
    document.querySelector(`#view-${view}`).classList.toggle("hidden", view !== name);
    document.querySelector(`.tab[data-view="${view}"]`).classList.toggle("active", view === name);
  }
}

function selectedPiece() {
  return listPieces().find((piece) => piece.id === selectedId) || listPieces()[0];
}

function renderLibrary() {
  const pieces = persistLibrary();
  if (!selectedId) selectedId = pieces[0]?.id || null;
  els.libraryList.innerHTML = pieces
    .map((piece) => {
      const canDelete = piece.source !== "sample";
      return `<li>
        <div>
          <strong>${escapeHtml(piece.title)}</strong>
          <span>${piece.source} · ${piece.tempoBpm} BPM · ${piece.notes.length} notes</span>
        </div>
        <div class="piece-actions">
          <button data-play="${piece.id}">Practice</button>
          ${canDelete ? `<button data-delete="${piece.id}">Remove</button>` : ""}
        </div>
      </li>`;
    })
    .join("");
}

function renderPracticePiece() {
  const piece = selectedPiece();
  if (!piece) return;
  selectedId = piece.id;
  els.practiceTitle.textContent = piece.title;
  els.practiceMeta.textContent = `${piece.source} · ${piece.tempoBpm} BPM · ${piece.notes.length} notes`;
  els.noteLane.innerHTML = piece.notes
    .map(
      (note, index) =>
        `<li data-index="${index}"><strong>${note.name}</strong><span class="grade"> </span></li>`,
    )
    .join("");
  renderKeyboard(piece.notes[0]?.midi, null);
}

function renderKeyboard(expectedMidi, heardMidi) {
  const start = 60;
  const keys = [];
  for (let midi = start; midi <= 76; midi += 1) {
    const name = midiToName(midi);
    const black = name.includes("#");
    const classes = ["key", black ? "black" : "white"];
    if (midi === expectedMidi) classes.push("expected");
    if (midi === heardMidi) classes.push("heard");
    keys.push(`<div class="${classes.join(" ")}" title="${name}"></div>`);
  }
  els.keyboard.innerHTML = keys.join("");
}

function renderPractice(snapshot) {
  const piece = selectedPiece();
  els.practiceScore.textContent = String(snapshot.score);
  els.practiceStatus.textContent = snapshot.message;
  els.heardNote.textContent = snapshot.heardName;
  const current = snapshot.results[snapshot.currentIndex];
  els.expectedNote.textContent = current?.name || "—";
  const last = [...snapshot.results].reverse().find((item) => item.grade);
  els.lastGrade.textContent = last?.grade || "—";
  els.lastGrade.className = last?.grade || "";
  renderKeyboard(current?.midi, snapshot.heardMidi);
  [...els.noteLane.children].forEach((item, index) => {
    const result = snapshot.results[index];
    item.classList.toggle("current", snapshot.state === "playing" && index === snapshot.currentIndex);
    const gradeEl = item.querySelector(".grade");
    gradeEl.textContent = result?.grade || "";
    gradeEl.className = `grade ${result?.grade || ""}`;
  });
  if (snapshot.summary) {
    const { counts, score, maxScore, accuracy } = snapshot.summary;
    els.summary.classList.remove("hidden");
    els.summary.innerHTML = `<h3>End summary</h3>
      <p>Score ${score} / ${maxScore} · ${accuracy}%</p>
      <p>Perfect ${counts.Perfect} · Great ${counts.Great} · Good ${counts.Good} · Miss ${counts.Miss}</p>`;
  } else {
    els.summary.classList.add("hidden");
    els.summary.innerHTML = "";
  }
  if (piece && snapshot.state === "waiting") {
    els.practiceStatus.dataset.state = "waiting";
  } else {
    els.practiceStatus.dataset.state = snapshot.state;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function setupPhoto() {
  const photo = await getPhotoImporter();
  if (!photo) {
    els.photoStatus.textContent = "Photo import is not wired yet.";
    els.photoRead.disabled = true;
    els.photoInput.disabled = true;
    return;
  }
  els.photoStatus.textContent = "Choose a piano sheet photo to import.";
  els.photoInput.disabled = false;
  els.photoRead.disabled = false;
}

async function setupSearch() {
  const search = await getSearchImporter();
  if (!search) {
    els.searchStatus.textContent = "Name search is not wired yet.";
    els.searchInput.disabled = true;
    els.searchForm.querySelector("button").disabled = true;
    return;
  }
  els.searchStatus.textContent = "Search by piece name.";
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => showView(tab.dataset.view));
});

els.libraryList.addEventListener("click", (event) => {
  const playId = event.target.dataset.play;
  const deleteId = event.target.dataset.delete;
  if (playId) {
    selectedId = playId;
    renderPracticePiece();
    showView("practice");
  }
  if (deleteId) {
    deletePiece(deleteId);
    if (selectedId === deleteId) selectedId = listPieces()[0]?.id || null;
    renderLibrary();
    renderPracticePiece();
  }
});

els.photoRead.addEventListener("click", async () => {
  els.photoError.classList.add("hidden");
  const photo = await getPhotoImporter();
  if (!photo) {
    els.photoStatus.textContent = "Photo import is not wired yet.";
    return;
  }
  const file = els.photoInput.files?.[0];
  if (!file) {
    els.photoError.textContent = "Choose a photo first.";
    els.photoError.classList.remove("hidden");
    return;
  }
  try {
    els.photoStatus.textContent = "Importing photo…";
    const piece = await photo.importFromPhoto(file);
    persistLibrary();
    if (piece) savePiece({ ...piece, source: piece.source || "photo" });
    renderLibrary();
    els.photoStatus.textContent = "Photo import finished. Check the library.";
  } catch (error) {
    els.photoError.textContent = error.message || "Photo import failed.";
    els.photoError.classList.remove("hidden");
    els.photoStatus.textContent = "";
  }
});

els.searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const search = await getSearchImporter();
  if (!search) {
    els.searchStatus.textContent = "Name search is not wired yet.";
    return;
  }
  try {
    els.searchStatus.textContent = "Searching…";
    const results = await search.searchPieces(els.searchInput.value);
    const list = Array.isArray(results) ? results : [];
    els.searchResults.innerHTML = list
      .map(
        (item) => `<li>
          <div><strong>${escapeHtml(item.title || item.id)}</strong><span>${escapeHtml(item.composer || item.source || "search")}</span></div>
          <button data-import="${escapeHtml(item.id)}">Import</button>
        </li>`,
      )
      .join("");
    els.searchStatus.textContent = list.length ? `${list.length} result(s).` : "No matching pieces.";
  } catch (error) {
    els.searchStatus.textContent = error.message || "Search failed.";
  }
});

els.searchResults.addEventListener("click", async (event) => {
  const id = event.target.dataset.import;
  if (!id) return;
  const search = await getSearchImporter();
  if (!search) {
    els.searchStatus.textContent = "Name search is not wired yet.";
    return;
  }
  try {
    const piece = await search.importSearchResult(id);
    persistLibrary();
    if (piece) savePiece({ ...piece, source: piece.source || "search" });
    renderLibrary();
    els.searchStatus.textContent = "Imported into the library.";
  } catch (error) {
    els.searchStatus.textContent = error.message || "Import failed.";
  }
});

els.practiceStart.addEventListener("click", async () => {
  const piece = selectedPiece();
  if (!piece) return;
  if (session) session.stop();
  session = new PracticeSession({
    piece,
    onUpdate: renderPractice,
  });
  renderPracticePiece();
  try {
    await session.startMic();
  } catch {
    // Status text already explains the microphone failure.
  }
});

els.practiceStop.addEventListener("click", () => {
  session?.stop();
});

persistLibrary();
renderLibrary();
renderPracticePiece();
setupPhoto();
setupSearch();
showView("library");
