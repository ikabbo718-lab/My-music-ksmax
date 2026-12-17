"use strict";

/* =====================================================
   ছোট সাহায্যকারী ফাংশন
   ===================================================== */
const NS = "http://www.w3.org/2000/svg";
const FALLBACK = "images/cover.svg";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

// নিরাপদে এলিমেন্ট বানানো (টেক্সট সবসময় textContent দিয়ে বসে)
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  }
  return el;
}

function icon(name) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "ic");
  const use = document.createElementNS(NS, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
}

function imgFallback(e) {
  if (!e.target.src.endsWith(FALLBACK)) e.target.src = FALLBACK;
}

function empty(text) {
  return h("div", { class: "empty", text });
}

function loading(box) {
  box.replaceChildren(empty("লোড হচ্ছে..."));
}

function showError(box, err, retry) {
  box.replaceChildren(
    h(
      "div",
      { class: "empty" },
      h("p", { text: (err && err.message) || "সমস্যা হয়েছে" }),
      h("button", { class: "btn small", type: "button", onclick: retry, text: "আবার চেষ্টা করুন" })
    )
  );
}

function btn(iconName, label, fn) {
  return h(
    "button",
    {
      class: "icon-btn",
      type: "button",
      "aria-label": label,
      title: label,
      onclick: (e) => {
        e.stopPropagation();
        fn();
      },
    },
    icon(iconName)
  );
}

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

/* =====================================================
   ব্রাউজারে সেভ (localStorage)
   ===================================================== */
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem("wa:" + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("wa:" + key, JSON.stringify(value));
    } catch (e) {
      /* সেভ না হলেও অ্যাপ চলবে */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem("wa:" + key);
    } catch (e) {
      /* কিছু করার নেই */
    }
  },
};

const REGIONS = { BD: "বাংলাদেশ", IN: "ভারত", US: "যুক্তরাষ্ট্র", GB: "যুক্তরাজ্য", PK: "পাকিস্তান" };
const ACCENTS = { violet: ["#7c5cff", "বেগুনি"], mint: ["#1fd1a5", "পুদিনা"], amber: ["#ffb020", "হলুদ"], rose: ["#ff5d8f", "গোলাপি"] };

let settings = Object.assign({ region: "BD", accent: "violet", theme: "dark" }, store.get("settings", {}));
let playlist = store.get("playlist", []);
let history = store.get("history", []);

function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.accent = settings.accent;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", settings.theme === "light" ? "#f6f6fb" : "#0b0b12");
}

function saveSettings() {
  store.set("settings", settings);
  applySettings();
}

const slim = (s) => ({
  id: s.id,
  title: s.title,
  channel: s.channel || "",
  thumbnail: s.thumbnail || "",
  kind: s.kind || "yt",
  url: s.url,
  fileId: s.fileId,
});

function addToPlaylist(song) {
  if (playlist.some((s) => s.id === song.id)) {
    toast("আগে থেকেই প্লেলিস্টে আছে");
    return;
  }
  playlist.push(slim(song));
  store.set("playlist", playlist);
  toast("প্লেলিস্টে যোগ হয়েছে");
}

function removeFromPlaylist(id) {
  playlist = playlist.filter((s) => s.id !== id);
  store.set("playlist", playlist);
  renderGallery();
}

function addHistory(song) {
  history = [slim(song)].concat(history.filter((x) => x.id !== song.id)).slice(0, 20);
  store.set("history", history);
}

/* =====================================================
   সার্ভারের এপিআই কল
   ===================================================== */
async function api(path, params) {
  let res;
  try {
    res = await fetch(path + "?" + new URLSearchParams(params));
  } catch (e) {
    throw new Error("সার্ভারের সাথে যোগাযোগ হয়নি। ইন্টারনেট দেখুন।");
  }
  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    /* JSON না এলে নিচে সাধারণ বার্তা যাবে */
  }
  if (!res.ok) throw new Error(data.error || "সমস্যা হয়েছে (কোড " + res.status + ")");
  return data;
}

const trendCache = {};
async function getTrending(region) {
  if (trendCache[region]) return trendCache[region];
  const data = await api("/api/trending", { region });
  trendCache[region] = data.songs;
  return data.songs;
}

/* =====================================================
   গানের UI অংশ (সারি, কার্ড, ফিড আইটেম)
   ===================================================== */
function songRow(song, list, index, actions) {
  const play = () => playQueue(list, index);
  const row = h(
    "div",
    { class: "row", "data-id": song.id },
    h(
      "div",
      { class: "thumb", onclick: play },
      h("img", { src: song.thumbnail || FALLBACK, alt: "", loading: "lazy", onerror: imgFallback })
    ),
    h(
      "div",
      { class: "info", onclick: play },
      h("div", { class: "title", text: song.title }),
      h("div", { class: "sub", text: song.channel || "" })
    ),
    h("div", { class: "acts" }, (actions || []).map((a) => btn(a.icon, a.label, a.fn)))
  );
  if (current() && current().id === song.id) row.classList.add("now");
  return row;
}

const plusAction = (song) => ({ icon: "plus", label: "প্লেলিস্টে যোগ করুন", fn: () => addToPlaylist(song) });

function card(song, list, index) {
  return h(
    "button",
    { class: "card", type: "button", onclick: () => playQueue(list, index) },
    h(
      "div",
      { class: "card-img" },
      h("img", { src: song.thumbnail || FALLBACK, alt: "", loading: "lazy", onerror: imgFallback }),
      h("span", { class: "play-badge" }, icon("play"))
    ),
    h("div", { class: "card-title", text: song.title }),
    h("div", { class: "card-sub", text: song.channel || "" })
  );
}

function feedItem(song, list, index) {
  return h(
    "article",
    { class: "feed-item" },
    h(
      "div",
      { class: "feed-img", onclick: () => playQueue(list, index) },
      h("img", { src: song.thumbnail || FALLBACK, alt: "", loading: "lazy", onerror: imgFallback }),
      h("span", { class: "play-badge" }, icon("play"))
    ),
    h(
      "div",
      { class: "feed-meta" },
      h(
        "div",
        { class: "feed-text" },
        h("div", { class: "title", text: song.title }),
        h("div", { class: "sub", text: song.channel || "" })
      ),
      btn("plus", "প্লেলিস্টে যোগ করুন", () => addToPlaylist(song))
    )
  );
}

function markNow() {
  const id = current() ? current().id : null;
  $$(".row[data-id]").forEach((r) => r.classList.toggle("now", r.dataset.id === id));
}

/* =====================================================
   স্ক্রিন বদল
   ===================================================== */
const loaders = {
  home: loadHome,
  feed: loadFeed,
  gallery: renderGallery,
  downloads: renderDownloads,
  settings: renderSettings,
};

function go(name) {
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
  $$("#tabbar .tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (player.classList.contains("full")) setSize("mini");
  window.scrollTo(0, 0);
  if (loaders[name]) loaders[name]();
}

/* ---------- হোম ---------- */
let homeRegion = null;

async function loadHome() {
  const hr = new Date().getHours();
  $("#hero-hi").textContent =
    hr < 5 ? "শুভ রাত্রি" : hr < 12 ? "সুপ্রভাত" : hr < 16 ? "শুভ দুপুর" : hr < 19 ? "শুভ বিকেল" : "শুভ সন্ধ্যা";
  $("#home-region").textContent = "· " + REGIONS[settings.region];

  const recent = $("#home-recent");
  recent.replaceChildren(
    ...(history.length
      ? history.slice(0, 6).map((s, i) => songRow(s, history, i, [plusAction(s)]))
      : [empty("এখনো কিছু শোনেননি।")])
  );

  const pl = $("#home-playlist");
  pl.replaceChildren(
    ...(playlist.length
      ? playlist.slice(0, 12).map((s, i) => card(s, playlist, i))
      : [empty("প্লেলিস্ট খালি। গানের পাশের + চাপুন।")])
  );

  if (homeRegion === settings.region) return;
  const box = $("#home-trending");
  loading(box);
  try {
    const region = settings.region;
    const songs = await getTrending(region);
    homeRegion = region;
    box.replaceChildren(
      ...(songs.length ? songs.slice(0, 12).map((s, i) => card(s, songs, i)) : [empty("কিছু পাওয়া যায়নি।")])
    );
  } catch (err) {
    showError(box, err, loadHome);
  }
}

/* ---------- সার্চ ---------- */
const SUGGESTIONS = ["বাংলা গান", "লোফাই", "রবীন্দ্রসংগীত", "হিন্দি হিট", "ইংরেজি পপ"];

async function doSearch(q) {
  q = (q || "").trim();
  if (!q) return;
  $("#query").value = q;
  const box = $("#search-results");
  loading(box);
  try {
    const data = await api("/api/search", { q });
    const songs = data.songs || [];
    box.replaceChildren(
      ...(songs.length ? songs.map((s, i) => songRow(s, songs, i, [plusAction(s)])) : [empty("কিছু পাওয়া যায়নি।")])
    );
  } catch (err) {
    showError(box, err, () => doSearch(q));
  }
}

/* ---------- ফিড ---------- */
let feedRegion = null;
let feedToken = 0;

async function loadFeed() {
  if (!feedRegion) feedRegion = settings.region;
  const region = feedRegion;
  $("#feed-chips").replaceChildren(
    ...Object.entries(REGIONS).map(([code, name]) =>
      h("button", {
        class: "chip" + (code === region ? " on" : ""),
        type: "button",
        text: name,
        onclick: () => {
          feedRegion = code;
          loadFeed();
        },
      })
    )
  );
  const box = $("#feed-list");
  const my = ++feedToken;
  loading(box);
  try {
    const songs = await getTrending(region);
    if (my !== feedToken) return;
    box.replaceChildren(...(songs.length ? songs.map((s, i) => feedItem(s, songs, i)) : [empty("কিছু পাওয়া যায়নি।")]));
  } catch (err) {
    if (my === feedToken) showError(box, err, loadFeed);
  }
}

/* ---------- গ্যালারি ---------- */
function renderGallery() {
  const box = $("#gallery-grid");
  $("#gallery-count").textContent = playlist.length ? playlist.length + "টি গান" : "";
  $("#gallery-actions").hidden = !playlist.length;
  if (!playlist.length) {
    box.replaceChildren(empty("প্লেলিস্ট খালি। সার্চ বা হোম থেকে + চাপুন।"));
    return;
  }
  box.replaceChildren(
    ...playlist.map((s, i) =>
      h(
        "div",
        { class: "tile" },
        h(
          "button",
          { class: "tile-main", type: "button", onclick: () => playQueue(playlist, i) },
          h("img", { src: s.thumbnail || FALLBACK, alt: "", loading: "lazy", onerror: imgFallback }),
          h("div", { class: "tile-title", text: s.title }),
          h("div", { class: "tile-sub", text: s.channel || "" })
        ),
        h(
          "button",
          { class: "icon-btn tile-x", type: "button", "aria-label": "প্লেলিস্ট থেকে সরান", onclick: () => removeFromPlaylist(s.id) },
          icon("close")
        )
      )
    )
  );
}

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ---------- ডাউনলোডস ---------- */
let dlTab = "mine";

function renderDownloads() {
  $$("#dl-tabs .seg-btn").forEach((b) => b.classList.toggle("on", b.dataset.tab === dlTab));
  $("#dl-mine").hidden = dlTab !== "mine";
  $("#dl-free").hidden = dlTab !== "free";
  if (dlTab === "mine") renderLocal();
}

// নিজের ফাইল রাখার ছোট ডাটাবেস (IndexedDB)
const db = {
  _p: null,
  open() {
    if (!this._p) {
      this._p = new Promise((resolve, reject) => {
        const r = indexedDB.open("webapp-db", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "id", autoIncrement: true });
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return this._p;
  },
  async tx(mode, fn) {
    const d = await this.open();
    return new Promise((resolve, reject) => {
      const t = d.transaction("files", mode);
      const req = fn(t.objectStore("files"));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  },
  add(rec) { return this.tx("readwrite", (s) => s.add(rec)); },
  all() { return this.tx("readonly", (s) => s.getAll()); },
  get(id) { return this.tx("readonly", (s) => s.get(id)); },
  remove(id) { return this.tx("readwrite", (s) => s.delete(id)); },
  clear() { return this.tx("readwrite", (s) => s.clear()); },
};

function localSong(rec) {
  return {
    id: "local:" + rec.id,
    fileId: rec.id,
    title: rec.name.replace(/\.[^.]+$/, ""),
    channel: "আমার ফাইল",
    thumbnail: "",
    kind: "local",
  };
}

async function renderLocal() {
  const box = $("#local-list");
  try {
    const songs = (await db.all()).map(localSong);
    if (!songs.length) {
      box.replaceChildren(empty("এখনো কোনো ফাইল নেই।"));
      return;
    }
    box.replaceChildren(
      ...songs.map((s, i) =>
        songRow(s, songs, i, [
          {
            icon: "trash",
            label: "মুছুন",
            fn: async () => {
              await db.remove(s.fileId);
              renderLocal();
            },
          },
        ])
      )
    );
  } catch (e) {
    box.replaceChildren(empty("এই ব্রাউজারে ফাইল সেভ করা যাচ্ছে না (প্রাইভেট মোড হতে পারে)।"));
  }
}

async function onFilesPicked(e) {
  const files = Array.from(e.target.files || []);
  let added = 0;
  try {
    for (const f of files) {
      const ok = f.type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(f.name);
      if (!ok) continue;
      await db.add({ name: f.name, type: f.type, blob: f, added: Date.now() });
      added++;
    }
    toast(added ? added + "টি গান যোগ হয়েছে" : "কোনো গানের ফাইল পাওয়া যায়নি");
  } catch (err) {
    toast("ফাইল সেভ করা যায়নি");
  }
  e.target.value = "";
  renderLocal();
}

// ফ্রি গান (ক্রিয়েটিভ কমন্স, Internet Archive)
async function doFree(q) {
  q = (q || "").trim();
  if (!q) return;
  const box = $("#free-list");
  loading(box);
  try {
    const data = await api("/api/free-music", { q });
    const items = data.items || [];
    box.replaceChildren(...(items.length ? items.map(freeRow) : [empty("কিছু পাওয়া যায়নি।")]));
  } catch (err) {
    showError(box, err, () => doFree(q));
  }
}

async function resolveFree(item) {
  const d = await api("/api/free-music", { id: item.id });
  return {
    id: "ia:" + item.id,
    title: item.title,
    channel: item.creator || "Internet Archive",
    thumbnail: "",
    kind: "web",
    url: d.url,
  };
}

function freeRow(item) {
  const hasLicense = /^https?:\/\//.test(item.license || "");
  const sub = h("div", { class: "sub" }, item.creator || "অজানা");
  if (hasLicense) {
    sub.append(" · ", h("a", { href: item.license, target: "_blank", rel: "noopener noreferrer", text: "লাইসেন্স" }));
  }
  return h(
    "div",
    { class: "row" },
    h("div", { class: "thumb" }, h("img", { src: FALLBACK, alt: "" })),
    h("div", { class: "info" }, h("div", { class: "title", text: item.title }), sub),
    h(
      "div",
      { class: "acts" },
      btn("play", "চালান", async () => {
        try {
          playQueue([await resolveFree(item)], 0);
        } catch (e) {
          toast(e.message);
        }
      }),
      btn("download", "ডাউনলোড", async () => {
        try {
          const s = await resolveFree(item);
          const a = h("a", { href: s.url, target: "_blank", rel: "noopener", download: "" });
          document.body.append(a);
          a.click();
          a.remove();
        } catch (e) {
          toast(e.message);
        }
      })
    )
  );
}

/* ---------- সেটিংস ---------- */
function group(title, ...kids) {
  return h("div", { class: "group" }, h("h3", { text: title }), ...kids);
}

function renderSettings() {
  const region = h(
    "select",
    {
      class: "select",
      "aria-label": "অঞ্চল",
      onchange: (e) => {
        settings.region = e.target.value;
        saveSettings();
        homeRegion = null;
        feedRegion = null;
        toast("সেভ হয়েছে");
      },
    },
    ...Object.entries(REGIONS).map(([code, name]) => h("option", { value: code, selected: code === settings.region, text: name }))
  );

  const swatches = h(
    "div",
    { class: "swatches" },
    ...Object.entries(ACCENTS).map(([key, [hex, name]]) =>
      h("button", {
        class: "swatch" + (key === settings.accent ? " on" : ""),
        type: "button",
        style: "background:" + hex,
        "aria-label": name,
        title: name,
        onclick: () => {
          settings.accent = key;
          saveSettings();
          renderSettings();
        },
      })
    )
  );

  const themeBtn = (value, label) =>
    h("button", {
      class: "seg-btn" + (settings.theme === value ? " on" : ""),
      type: "button",
      text: label,
      onclick: () => {
        settings.theme = value;
        saveSettings();
        renderSettings();
      },
    });

  const clearBtn = (label, fn) => h("button", { class: "btn small ghost", type: "button", text: label, onclick: fn });

  $("#settings-body").replaceChildren(
    group("পছন্দের অঞ্চল (ট্রেন্ডিং গানের জন্য)", region),
    group("রং", swatches),
    group("থিম", h("div", { class: "seg" }, themeBtn("dark", "ডার্ক"), themeBtn("light", "লাইট"))),
    group(
      "ডেটা",
      h(
        "div",
        { class: "btn-col" },
        clearBtn("প্লেলিস্ট মুছুন", () => {
          if (!confirm("পুরো প্লেলিস্ট মুছে ফেলবেন?")) return;
          playlist = [];
          store.remove("playlist");
          toast("প্লেলিস্ট মোছা হয়েছে");
        }),
        clearBtn("শোনার ইতিহাস মুছুন", () => {
          if (!confirm("শোনার ইতিহাস মুছে ফেলবেন?")) return;
          history = [];
          store.remove("history");
          toast("ইতিহাস মোছা হয়েছে");
        }),
        clearBtn("আমার ফাইলগুলো মুছুন", async () => {
          if (!confirm("এই ব্রাউজারে সেভ করা সব গানের ফাইল মুছে ফেলবেন?")) return;
          try {
            await db.clear();
            toast("ফাইল মোছা হয়েছে");
          } catch (e) {
            toast("মোছা যায়নি");
          }
        })
      )
    ),
    group(
      "সম্পর্কে",
      h("p", {
        text: "ওয়েব অ্যাপ, সংস্করণ ১.০। ইউটিউবের গান শুধু ইউটিউবের নিজস্ব প্লেয়ারে চলে, ডাউনলোড হয় না। ডাউনলোড শুধু আপনার নিজের ফাইল আর ক্রিয়েটিভ কমন্স লাইসেন্সের ফ্রি গানের জন্য।",
      })
    )
  );
}

/* =====================================================
   প্লেয়ার (ইউটিউব + নিজের ফাইল + ফ্রি গান)
   ===================================================== */
const player = $("#player");
const audio = $("#audio");
const seek = $("#pl-seek");

let queue = [];
let qi = 0;
let playing = false;
let loadToken = 0;
let objectUrl = null;
let seeking = false;

let ytPlayer = null;
let ytReady = false;
let ytLoading = false;
let pendingYT = null;

function current() {
  return queue[qi];
}

function playQueue(list, index) {
  queue = list.slice();
  qi = index;
  loadCurrent();
}

function setSize(size) {
  player.className = size;
  $("#pl-size use").setAttribute("href", size === "full" ? "#i-minimize" : "#i-expand");
  document.body.classList.toggle("noscroll", size === "full");
}

function setPlaying(v) {
  playing = v;
  $("#pl-play use").setAttribute("href", v ? "#i-pause" : "#i-play");
}

function renderPlayerInfo(s) {
  $("#pl-title").textContent = s.title;
  $("#pl-sub").textContent = s.channel || "";
  $("#pl-queue").replaceChildren(...queue.slice(0, 60).map((song, i) => songRow(song, queue, i)));
  $(".queue-wrap").hidden = queue.length < 2;
}

function pauseAll() {
  audio.pause();
  if (ytReady && ytPlayer && ytPlayer.pauseVideo) {
    try {
      ytPlayer.pauseVideo();
    } catch (e) {
      /* ঠিক আছে */
    }
  }
}

async function loadCurrent() {
  const s = current();
  if (!s) return;
  const token = ++loadToken;
  player.hidden = false;
  addHistory(s);
  renderPlayerInfo(s);
  markNow();
  pauseAll();

  if (s.kind === "yt") {
    $("#yt-holder").hidden = false;
    $("#audio-cover").hidden = true;
    playYT(s.id);
    return;
  }

  pendingYT = null;
  $("#yt-holder").hidden = true;
  $("#audio-cover").hidden = false;
  $("#cover-img").src = s.thumbnail || FALLBACK;
  try {
    let url = s.url;
    if (s.kind === "local") {
      const rec = await db.get(s.fileId);
      if (!rec) throw new Error("ফাইল পাওয়া যায়নি");
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(rec.blob);
      url = objectUrl;
    }
    if (token !== loadToken) return;
    audio.src = url;
    await audio.play();
  } catch (e) {
    if (token === loadToken) toast("গানটি চালানো যায়নি");
  }
}

function playYT(id) {
  if (ytReady) {
    ytPlayer.loadVideoById(id);
    return;
  }
  pendingYT = id;
  if (ytLoading) return;
  ytLoading = true;
  window.onYouTubeIframeAPIReady = () => {
    ytPlayer = new YT.Player("yt-player", {
      width: "100%",
      height: "100%",
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => {
          ytReady = true;
          if (pendingYT) {
            ytPlayer.loadVideoById(pendingYT);
            pendingYT = null;
          }
        },
        onStateChange: (e) => {
          if (e.data === 0) next();
          else if (e.data === 1) setPlaying(true);
          else if (e.data === 2) setPlaying(false);
        },
        onError: () => {
          toast("এই ভিডিও এখানে চালানো যাচ্ছে না");
          if (qi < queue.length - 1) setTimeout(next, 1200);
        },
      },
    });
  };
  const sc = document.createElement("script");
  sc.src = "https://www.youtube.com/iframe_api";
  sc.onerror = () => {
    ytLoading = false;
    toast("ইউটিউব প্লেয়ার লোড হয়নি");
  };
  document.head.append(sc);
}

function togglePlay() {
  const s = current();
  if (!s) return;
  if (s.kind === "yt") {
    if (!ytReady) return;
    if (ytPlayer.getPlayerState() === 1) ytPlayer.pauseVideo();
    else ytPlayer.playVideo();
  } else if (audio.paused) {
    audio.play().catch(() => {});
  } else {
    audio.pause();
  }
}

function getTime() {
  const s = current();
  if (!s) return 0;
  if (s.kind === "yt") return ytReady && ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() || 0 : 0;
  return audio.currentTime || 0;
}

function getDur() {
  const s = current();
  if (!s) return 0;
  if (s.kind === "yt") return ytReady && ytPlayer.getDuration ? ytPlayer.getDuration() || 0 : 0;
  return isFinite(audio.duration) ? audio.duration : 0;
}

function seekTo(t) {
  const s = current();
  if (!s) return;
  if (s.kind === "yt") {
    if (ytReady) ytPlayer.seekTo(t, true);
  } else {
    audio.currentTime = t;
  }
}

function next() {
  if (qi < queue.length - 1) {
    qi++;
    loadCurrent();
  } else {
    setPlaying(false);
  }
}

function prev() {
  if (getTime() > 3) {
    seekTo(0);
    return;
  }
  if (qi > 0) {
    qi--;
    loadCurrent();
  }
}

function closePlayer() {
  loadToken++;
  pauseAll();
  if (ytReady && ytPlayer.stopVideo) {
    try {
      ytPlayer.stopVideo();
    } catch (e) {
      /* ঠিক আছে */
    }
  }
  queue = [];
  qi = 0;
  setPlaying(false);
  player.hidden = true;
  setSize("mini");
  markNow();
}

audio.addEventListener("play", () => setPlaying(true));
audio.addEventListener("pause", () => {
  if (current() && current().kind !== "yt") setPlaying(false);
});
audio.addEventListener("ended", next);
audio.addEventListener("error", () => {
  if (audio.getAttribute("src")) toast("গানটি চালানো যায়নি");
});

$("#pl-play").addEventListener("click", togglePlay);
$("#pl-next").addEventListener("click", next);
$("#pl-prev").addEventListener("click", prev);
$("#pl-close").addEventListener("click", closePlayer);
$("#pl-size").addEventListener("click", () => setSize(player.classList.contains("full") ? "mini" : "full"));

seek.addEventListener("input", () => {
  seeking = true;
  $("#pl-cur").textContent = fmt((getDur() * seek.value) / 1000);
});
seek.addEventListener("change", () => {
  seekTo((getDur() * seek.value) / 1000);
  seeking = false;
});

setInterval(() => {
  if (!current() || seeking) return;
  const cur = getTime();
  const dur = getDur();
  $("#pl-cur").textContent = fmt(cur);
  $("#pl-dur").textContent = fmt(dur);
  seek.value = dur ? Math.round((cur / dur) * 1000) : 0;
}, 500);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && player.classList.contains("full")) setSize("mini");
});

/* =====================================================
   শুরু
   ===================================================== */
function init() {
  applySettings();

  $("#tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]");
    if (b) go(b.dataset.view);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b) go(b.dataset.go);
  });

  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    doSearch($("#query").value);
  });
  $("#search-chips").replaceChildren(
    ...SUGGESTIONS.map((t) => h("button", { class: "chip", type: "button", text: t, onclick: () => doSearch(t) }))
  );

  $("#gallery-play").addEventListener("click", () => playlist.length && playQueue(playlist, 0));
  $("#gallery-shuffle").addEventListener("click", () => playlist.length && playQueue(shuffled(playlist), 0));

  $("#dl-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    dlTab = b.dataset.tab;
    renderDownloads();
  });
  $("#file-input").addEventListener("change", onFilesPicked);
  $("#free-form").addEventListener("submit", (e) => {
    e.preventDefault();
    doFree($("#free-q").value);
  });

  go("home");
}

init();
