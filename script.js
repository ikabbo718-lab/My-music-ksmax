const form = document.getElementById("search-form");
const queryInput = document.getElementById("query");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");
const playlistEl = document.getElementById("playlist");
const playerSection = document.getElementById("player-section");
const playerFrame = document.getElementById("player");
const nowPlayingEl = document.getElementById("now-playing");

const STORAGE_KEY = "webapp-playlist";

function loadPlaylist() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function savePlaylist(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    /* সেভ না হলে সমস্যা নেই */
  }
}

let playlist = loadPlaylist();

function play(song) {
  playerSection.hidden = false;
  playerFrame.src =
    "https://www.youtube.com/embed/" +
    encodeURIComponent(song.id) +
    "?autoplay=1&rel=0";
  nowPlayingEl.textContent = song.title;
  playerSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

function makeItem(song, actionLabel, onAction) {
  const li = document.createElement("li");
  li.className = "item";

  const img = document.createElement("img");
  img.src = song.thumbnail;
  img.alt = "";
  img.loading = "lazy";
  img.addEventListener("click", () => play(song));

  const info = document.createElement("div");
  info.className = "info";
  info.addEventListener("click", () => play(song));

  const title = document.createElement("div");
  title.className = "title";
  title.textContent = song.title;

  const channel = document.createElement("div");
  channel.className = "channel";
  channel.textContent = song.channel;

  info.append(title, channel);

  const btn = document.createElement("button");
  btn.className = "ghost";
  btn.type = "button";
  btn.textContent = actionLabel;
  btn.addEventListener("click", onAction);

  li.append(img, info, btn);
  return li;
}

function renderResults(songs) {
  resultsEl.replaceChildren();
  if (!songs.length) {
    const p = document.createElement("li");
    p.className = "empty";
    p.textContent = "কিছু পাওয়া যায়নি।";
    resultsEl.append(p);
    return;
  }
  songs.forEach((song) => {
    resultsEl.append(
      makeItem(song, "+ প্লেলিস্ট", () => {
        if (!playlist.some((s) => s.id === song.id)) {
          playlist.push(song);
          savePlaylist(playlist);
          renderPlaylist();
        }
      })
    );
  });
}

function renderPlaylist() {
  playlistEl.replaceChildren();
  if (!playlist.length) {
    const p = document.createElement("li");
    p.className = "empty";
    p.textContent = "প্লেলিস্ট এখনো খালি।";
    playlistEl.append(p);
    return;
  }
  playlist.forEach((song) => {
    playlistEl.append(
      makeItem(song, "মুছুন", () => {
        playlist = playlist.filter((s) => s.id !== song.id);
        savePlaylist(playlist);
        renderPlaylist();
      })
    );
  });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const q = queryInput.value.trim();
  if (!q) return;

  statusEl.textContent = "খোঁজা হচ্ছে...";
  resultsEl.replaceChildren();

  try {
    const res = await fetch("/api/search?q=" + encodeURIComponent(q));
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "সমস্যা হয়েছে");
    }
    statusEl.textContent = "";
    renderResults(data.songs);
  } catch (err) {
    statusEl.textContent = "ত্রুটি: " + err.message;
  }
});

renderPlaylist();
