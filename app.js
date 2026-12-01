/* global pdfjsLib */
(() => {
  "use strict";

  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  // ---------- IndexedDB (lưu file sách) ----------
  const DB_NAME = "PdfReaderDB";
  const DB_VERSION = 1;
  const STORE_NAME = "books";
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  function dbReq(mode, fn) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, mode);
          const req = fn(tx.objectStore(STORE_NAME));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
    );
  }
  const dbGetAll = () => dbReq("readonly", (s) => s.getAll()).then((r) => r || []);
  const dbGet = (id) => dbReq("readonly", (s) => s.get(id));
  const dbPut = (book) => dbReq("readwrite", (s) => s.put(book));
  const dbDelete = (id) => dbReq("readwrite", (s) => s.delete(id));

  // ---------- localStorage (vị trí đọc + cài đặt giọng) ----------
  const LS_LAST = "thanh.lastBook";
  const LS_TTS = "thanh.tts";
  const posKey = (id) => `thanh.pos.${id}`;

  function lsGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function lsSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const libraryView = $("library-view");
  const readerView = $("reader-view");
  const pdfInput = $("pdf-input");
  const dropZone = $("drop-zone");
  const bookGrid = $("book-grid");
  const emptyState = $("empty-state");
  const installBtn = $("install-btn");

  const resumeBanner = $("resume-banner");
  const resumeCover = $("resume-cover");
  const resumeTitle = $("resume-title");
  const resumeMeta = $("resume-meta");
  const resumeBtn = $("resume-btn");

  const backBtn = $("back-btn");
  const readerTitle = $("reader-title");
  const bookmarkBtn = $("bookmark-btn");
  const bookmarksPanelBtn = $("bookmarks-panel-btn");
  const themeBtn = $("theme-btn");

  const canvasWrap = $("canvas-wrap");
  const canvasStage = $("canvas-stage");
  const pdfCanvas = $("pdf-canvas");
  const textLayer = $("text-layer");
  const readerLoader = $("reader-loader");

  const bookmarksDrawer = $("bookmarks-drawer");
  const closeDrawerBtn = $("close-drawer-btn");
  const bookmarksList = $("bookmarks-list");

  const voiceDrawer = $("voice-drawer");
  const closeVoiceBtn = $("close-voice-btn");
  const voiceEngine = $("voice-engine");
  const browserVoicePanel = $("browser-voice-panel");
  const openaiVoicePanel = $("openai-voice-panel");
  const elevenVoicePanel = $("eleven-voice-panel");
  const gFemale = $("g-female");
  const gMale = $("g-male");
  const voiceSelect = $("voice-select");
  const voiceShowAll = $("voice-show-all");
  const voicePitch = $("voice-pitch");
  const voicePitchVal = $("voice-pitch-val");
  const openaiVoice = $("openai-voice");
  const openaiKey = $("openai-key");
  const elevenVoice = $("eleven-voice");
  const elevenKey = $("eleven-key");
  const voiceNote = $("voice-note");
  const voiceTest = $("voice-test");

  const ttsPrev = $("tts-prev");
  const ttsPlay = $("tts-play");
  const ttsPlayIcon = $("tts-play-icon");
  const ttsPlayLabel = $("tts-play-label");
  const ttsStop = $("tts-stop");
  const ttsNext = $("tts-next");
  const speedDown = $("speed-down");
  const speedUp = $("speed-up");
  const speedLabel = $("speed-label");
  const voiceBtn = $("voice-btn");
  const voiceBtnLabel = $("voice-btn-label");

  const prevBtn = $("prev-btn");
  const nextBtn = $("next-btn");
  const pageSlider = $("page-slider");
  const pageInfo = $("page-info");
  const zoomOutBtn = $("zoom-out");
  const zoomFitBtn = $("zoom-fit");
  const zoomInBtn = $("zoom-in");
  const toastEl = $("toast");

  // ---------- State ----------
  let deferredInstallPrompt = null;
  let currentBook = null;
  let pdfDoc = null;
  let currentPage = 1;
  let totalPages = 1;
  let zoomFactor = 1.0;
  let currentTheme = "light";
  let renderTask = null;
  let renderSeq = 0;

  // page text model: { items:[{str,sep,sent,span}], sentences:[{start,end}] }
  let pageData = null;

  const THEMES = ["light", "sepia", "dark"];
  const THEME_ICONS = { light: "#i-sun", sepia: "#i-paper", dark: "#i-moon" };

  // ---------- Helpers ----------
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
  }

  function setIcon(btn, href) {
    const use = btn.querySelector("use");
    if (use) use.setAttribute("href", href);
  }

  function applyTheme(theme) {
    currentTheme = THEMES.includes(theme) ? theme : "light";
    document.body.setAttribute("data-theme", currentTheme);
    setIcon(themeBtn, THEME_ICONS[currentTheme]);
  }

  function getPos(id) {
    return lsGet(posKey(id), null);
  }
  function savePos(extra) {
    if (!currentBook) return;
    const prev = getPos(currentBook.id) || {};
    // sang trang khác thì vị trí câu cũ không còn đúng
    if (prev.page !== currentPage && !(extra && "item" in extra)) prev.item = null;
    const pos = Object.assign(prev, {
      page: currentPage,
      zoom: zoomFactor,
      theme: currentTheme,
      t: Date.now(),
    }, extra || {});
    lsSet(posKey(currentBook.id), pos);
    lsSet(LS_LAST, currentBook.id);
  }

  // =====================================================
  //  TỦ SÁCH
  // =====================================================
  async function renderLibrary() {
    const books = await dbGetAll();
    const withPos = books.map((b) => {
      const p = getPos(b.id);
      return {
        book: b,
        page: (p && p.page) || b.currentPage || 1,
        t: (p && p.t) || b.updatedAt || 0,
      };
    });
    withPos.sort((a, b) => b.t - a.t);

    // Banner "Đọc tiếp"
    const lastId = lsGet(LS_LAST, null);
    const last = withPos.find((x) => x.book.id === lastId);
    if (last) {
      resumeBanner.classList.remove("hidden");
      resumeCover.src = last.book.cover || "./icon-192.png";
      resumeTitle.textContent = last.book.title;
      const p = getPos(last.book.id);
      const hasSentence = p && p.item != null;
      resumeMeta.textContent = `Trang ${last.page} / ${last.book.totalPages || "?"}` +
        (hasSentence ? " · nhớ đúng câu đang đọc" : "");
      resumeBtn.onclick = () => openBook(last.book.id, { autoplay: true });
    } else {
      resumeBanner.classList.add("hidden");
    }

    bookGrid.innerHTML = "";
    if (withPos.length === 0) {
      emptyState.classList.remove("hidden");
      return;
    }
    emptyState.classList.add("hidden");

    for (const { book, page } of withPos) {
      const card = document.createElement("article");
      card.className = "book-card";

      const coverWrap = document.createElement("div");
      coverWrap.className = "book-cover-wrap";
      coverWrap.addEventListener("click", () => openBook(book.id));

      const img = document.createElement("img");
      img.className = "book-cover";
      img.alt = book.title;
      img.src = book.cover || "./icon-192.png";

      const delBtn = document.createElement("button");
      delBtn.className = "book-delete";
      delBtn.type = "button";
      delBtn.title = "Xóa sách";
      delBtn.innerHTML = '<svg class="ico"><use href="#i-close"/></svg>';
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (confirm(`Xóa "${book.title}" khỏi tủ sách?`)) {
          await dbDelete(book.id);
          localStorage.removeItem(posKey(book.id));
          if (lsGet(LS_LAST, null) === book.id) localStorage.removeItem(LS_LAST);
          await renderLibrary();
          showToast("Đã xóa sách");
        }
      });
      coverWrap.append(img, delBtn);

      const info = document.createElement("div");
      info.className = "book-info";
      info.addEventListener("click", () => openBook(book.id));

      const title = document.createElement("h3");
      title.className = "book-title";
      title.textContent = book.title;

      const pct = book.totalPages ? Math.min(100, Math.round((page / book.totalPages) * 100)) : 0;
      const meta = document.createElement("div");
      meta.className = "book-meta";
      meta.textContent = `Trang ${page}/${book.totalPages || "?"} · ${pct}%`;

      const bar = document.createElement("div");
      bar.className = "progress-bar";
      const fill = document.createElement("div");
      fill.className = "progress-fill";
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);

      info.append(title, meta, bar);
      card.append(coverWrap, info);
      bookGrid.appendChild(card);
    }
  }

  async function importPdfFiles(fileList) {
    const files = Array.from(fileList).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );
    if (files.length === 0) {
      showToast("Chị chọn file PDF (.pdf) nha");
      return;
    }
    for (const file of files) {
      try {
        showToast(`Đang cất "${file.name}" vào tủ...`);
        const arrayBuffer = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
        const page1 = await doc.getPage(1);
        const vp = page1.getViewport({ scale: 1 });
        const thumbVp = page1.getViewport({ scale: 240 / vp.width });
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.floor(thumbVp.width));
        off.height = Math.max(1, Math.floor(thumbVp.height));
        await page1.render({ canvasContext: off.getContext("2d"), viewport: thumbVp }).promise;
        const cover = off.toDataURL("image/jpeg", 0.75);

        const book = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: file.name.replace(/\.pdf$/i, ""),
          fileName: file.name,
          data: arrayBuffer,
          cover,
          totalPages: doc.numPages,
          currentPage: 1,
          bookmarks: [],
          updatedAt: Date.now(),
        };
        await dbPut(book);
        await doc.destroy();
        showToast(`Đã thêm "${book.title}"`);
      } catch (err) {
        console.error(err);
        showToast(`Không đọc được file "${file.name}"`);
      }
    }
    await renderLibrary();
  }

  // =====================================================
  //  TRÌNH ĐỌC
  // =====================================================
  async function openBook(id, opts = {}) {
    const book = await dbGet(id);
    if (!book) return;
    ttsHardStop();

    currentBook = book;
    const pos = getPos(id) || {};
    currentPage = pos.page || book.currentPage || 1;
    zoomFactor = pos.zoom || book.zoom || 1.0;
    applyTheme(pos.theme || book.theme || "light");
    lsSet(LS_LAST, id);

    libraryView.classList.add("hidden");
    readerView.classList.remove("hidden");
    closeDrawers();
    readerTitle.textContent = book.title;
    readerLoader.classList.remove("hidden");

    try {
      if (pdfDoc) {
        await pdfDoc.destroy();
        pdfDoc = null;
      }
      pdfDoc = await pdfjsLib.getDocument({ data: book.data.slice(0) }).promise;
      totalPages = pdfDoc.numPages;
      if (currentPage > totalPages) currentPage = totalPages;
      pageSlider.min = 1;
      pageSlider.max = totalPages;
      pageSlider.value = currentPage;

      await renderPage(currentPage);
      renderBookmarksList();

      const resumeItem = pos.page === currentPage && pos.item != null ? pos.item : null;
      if (resumeItem != null && pageData && pageData.items[resumeItem]) {
        markResume(resumeItem);
        if (opts.autoplay) {
          startReading(resumeItem);
        } else {
          showToast("Bấm ▶ Đọc để nghe tiếp từ chỗ cũ nha");
        }
      } else if (opts.autoplay) {
        startReading(0);
      }
    } catch (err) {
      console.error(err);
      showToast("Lỗi khi mở sách PDF");
      closeReader();
    }
  }

  async function renderPage(num) {
    if (!pdfDoc) return;
    const seq = ++renderSeq;
    readerLoader.classList.remove("hidden");
    if (renderTask) {
      try { renderTask.cancel(); } catch (_) {}
      renderTask = null;
    }
    try {
      const page = await pdfDoc.getPage(num);
      const baseVp = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(280, canvasWrap.clientWidth - 40);
      const scale = (availableWidth / baseVp.width) * zoomFactor;
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      pdfCanvas.width = Math.floor(viewport.width * dpr);
      pdfCanvas.height = Math.floor(viewport.height * dpr);
      const cssW = Math.floor(viewport.width);
      const cssH = Math.floor(viewport.height);
      pdfCanvas.style.width = `${cssW}px`;
      pdfCanvas.style.height = `${cssH}px`;
      canvasStage.style.width = `${cssW}px`;
      canvasStage.style.height = `${cssH}px`;

      const ctx = pdfCanvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport });
      const textPromise = page.getTextContent();
      await renderTask.promise;
      renderTask = null;
      const textContent = await textPromise;
      if (seq !== renderSeq) return;

      const pageChanged = num !== currentPage || !pageData || pageData.page !== num;
      currentPage = num;
      buildPageData(textContent, viewport, num);

      pageSlider.value = num;
      pageInfo.textContent = `${num} / ${totalPages}`;
      prevBtn.disabled = num <= 1;
      nextBtn.disabled = num >= totalPages;
      updateBookmarkButton();
      if (pageChanged) canvasWrap.scrollTop = 0;

      // khôi phục highlight sau khi zoom
      if (hl && hl.page === num) applyHighlight(hl.start, hl.end, false);
      savePos();
    } catch (err) {
      if (err && err.name !== "RenderingCancelledException") console.error(err);
    } finally {
      if (seq === renderSeq) readerLoader.classList.add("hidden");
    }
  }

  // Tách chữ của trang thành từng mảnh + câu, dựng lớp chữ trong suốt để bấm chọn
  function buildPageData(textContent, viewport, num) {
    // Một dòng PDF có thể chứa nhiều câu → cắt nhỏ theo dấu câu, chia bề rộng theo số ký tự
    const raw = [];
    textContent.items.forEach((it) => {
      if (typeof it.str !== "string") return;
      const parts = it.str.split(/(?<=[.!?…;:]["'”’»)\]]*\s)/);
      if (parts.length <= 1) {
        raw.push(it);
        return;
      }
      const total = it.str.length || 1;
      let acc = 0;
      parts.forEach((p, pi) => {
        if (!p) return;
        const fx = acc / total;
        const tr = it.transform.slice();
        tr[4] += it.width * fx * (tr[0] / (Math.hypot(tr[0], tr[1]) || 1));
        tr[5] += it.width * fx * (tr[1] / (Math.hypot(tr[0], tr[1]) || 1));
        raw.push({ str: p, transform: tr, width: it.width * (p.length / total), hasEOL: pi === parts.length - 1 ? it.hasEOL : false });
        acc += p.length;
      });
    });
    const items = [];
    const sentences = [];
    textLayer.innerHTML = "";
    const frag = document.createDocumentFragment();

    let prev = null;
    let sentStart = 0;
    let sentLen = 0;

    raw.forEach((it, i) => {
      const tr = it.transform;
      const x = tr[4];
      const y = tr[5];
      const fs = Math.hypot(tr[2], tr[3]) || 10;
      let sep = "";
      if (prev) {
        const newLine = prev.eol || Math.abs(y - prev.y) > prev.fs * 0.5;
        const gap = x - (prev.x + prev.w);
        if (newLine || gap > Math.max(0.8, prev.fs * 0.12)) sep = " ";
        if (/\s$/.test(prev.str) || /^\s/.test(it.str)) sep = "";
        // nối từ bị ngắt bằng gạch nối cuối dòng
        if (newLine && /[A-Za-zÀ-ỹ]-$/.test(prev.str)) sep = "\u0000";
      }
      const item = { str: it.str, sep, sent: sentences.length, span: null, x, y, w: it.width, fs, eol: !!it.hasEOL };
      items.push(item);
      sentLen += it.str.length;

      if (it.str.trim()) {
        const t = pdfjsLib.Util.transform(viewport.transform, tr);
        const fh = Math.hypot(t[2], t[3]);
        const span = document.createElement("span");
        span.dataset.i = String(i);
        span.style.left = `${t[4]}px`;
        span.style.top = `${t[5] - fh * 0.95}px`;
        span.style.width = `${Math.max(2, it.width * viewport.scale)}px`;
        span.style.height = `${fh * 1.2}px`;
        item.span = span;
        frag.appendChild(span);
      }

      const endsSentence = /[.!?…;:]["'”’»)\]]*\s*$/.test(it.str);
      if (endsSentence || sentLen >= 220 || i === raw.length - 1) {
        sentences.push({ start: sentStart, end: i });
        sentStart = i + 1;
        sentLen = 0;
      }
      prev = item;
    });
    textLayer.appendChild(frag);

    // loại câu rỗng
    pageData = { page: num, items, sentences: sentences.filter((s) => {
      let txt = "";
      for (let k = s.start; k <= s.end; k++) txt += items[k].str;
      return txt.trim().length > 0;
    }) };
    // sửa lại chỉ số câu cho từng mảnh
    pageData.sentences.forEach((s, si) => {
      for (let k = s.start; k <= s.end; k++) items[k].sent = si;
    });
    items.forEach((it, k) => {
      if (!pageData.sentences[it.sent] || k < pageData.sentences[it.sent].start || k > pageData.sentences[it.sent].end) {
        it.sent = -1;
      }
    });
  }

  function textOf(start, end) {
    const items = pageData.items;
    let s = "";
    for (let k = start; k <= end; k++) {
      const it = items[k];
      if (k > start) {
        if (it.sep === "\u0000") s = s.replace(/-$/, "");
        else s += it.sep;
      }
      s += it.str;
    }
    return s.replace(/\s+/g, " ").trim();
  }

  function sentenceOfItem(idx) {
    if (!pageData) return -1;
    const ss = pageData.sentences;
    for (let si = 0; si < ss.length; si++) {
      if (idx <= ss[si].end) return si;
    }
    return -1;
  }

  function goToPage(num) {
    const target = Math.max(1, Math.min(totalPages, num));
    if (target === currentPage) return;
    const wasPlaying = ttsState === "playing";
    ttsHardStop();
    renderPage(target).then(() => {
      if (wasPlaying) startReading(0);
    });
  }

  // ---------- Bookmarks ----------
  function updateBookmarkButton() {
    if (!currentBook) return;
    const saved = (currentBook.bookmarks || []).includes(currentPage);
    setIcon(bookmarkBtn, saved ? "#i-ribbon-on" : "#i-ribbon");
    bookmarkBtn.classList.toggle("active", saved);
  }

  function renderBookmarksList() {
    if (!currentBook) return;
    const list = (currentBook.bookmarks || []).slice().sort((a, b) => a - b);
    bookmarksList.innerHTML = "";
    if (list.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "Chưa có trang nào được đánh dấu";
      bookmarksList.appendChild(li);
      return;
    }
    for (const p of list) {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.innerHTML = `<svg class="ico tiny"><use href="#i-heart"/></svg> Trang ${p}`;
      const remove = document.createElement("button");
      remove.className = "round-btn small";
      remove.type = "button";
      remove.innerHTML = '<svg class="ico"><use href="#i-close"/></svg>';
      remove.addEventListener("click", async (e) => {
        e.stopPropagation();
        currentBook.bookmarks = currentBook.bookmarks.filter((x) => x !== p);
        await dbPut(currentBook);
        updateBookmarkButton();
        renderBookmarksList();
      });
      li.addEventListener("click", () => {
        closeDrawers();
        goToPage(p);
      });
      li.append(label, remove);
      bookmarksList.appendChild(li);
    }
  }

  async function closeReader() {
    ttsHardStop();
    savePos();
    closeDrawers();
    readerView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    if (pdfDoc) {
      try { await pdfDoc.destroy(); } catch (_) {}
      pdfDoc = null;
    }
    currentBook = null;
    pageData = null;
    hl = null;
    await renderLibrary();
  }

  function closeDrawers() {
    bookmarksDrawer.classList.add("hidden");
    voiceDrawer.classList.add("hidden");
  }

  // =====================================================
  //  ĐỌC THÀNH TIẾNG
  // =====================================================
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  const ttsSettings = Object.assign(
    {
      engine: "browser",
      gender: "female",
      voiceURI: "",
      rate: 1.0,
      pitch: 1.0,
      showAllVoices: false,
      openaiVoice: "nova",
      openaiKey: "",
      elevenVoiceId: "",
      elevenKey: "",
    },
    lsGet(LS_TTS, {})
  );
  let ttsState = "idle"; // idle | playing | paused
  let ttsGen = 0;
  let curItem = 0; // mảnh chữ bắt đầu câu đang đọc
  let hl = null; // {page,start,end}
  let viVoices = [];
  let allVoices = [];
  let emptyPagesSkipped = 0;
  let currentAudio = null;
  let currentAudioUrl = null;
  let ttsAbort = null;

  function stopExternalAudio() {
    if (ttsAbort) {
      ttsAbort.abort();
      ttsAbort = null;
    }
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.src = "";
      currentAudio = null;
    }
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }
  }

  const MALE_RE = /(nam\s?minh|\ban\b|minh|male|\bnam\b|đức|duc|tuấn|tuan|quang)/i;
  function voiceGender(v) {
    const n = v.name.replace(/vietnam(ese)?/gi, "");
    return MALE_RE.test(n) ? "male" : "female";
  }
  function voiceNiceName(v) {
    let n = v.name
      .replace(/^Microsoft\s+/i, "")
      .replace(/\s*-\s*Vietnamese.*$/i, "")
      .replace(/\(Natural\)/i, "")
      .replace(/Online/i, "")
      .trim();
    if (/hoaimy/i.test(n)) n = "Hoài My";
    if (/namminh/i.test(n)) n = "Nam Minh";
    if (/^an$/i.test(n)) n = "An";
    return n;
  }
  const isNatural = (v) => /natural|online|neural|enhanced|premium/i.test(v.name);

  function refreshVoices() {
    if (!synth) return;
    const all = synth.getVoices() || [];
    viVoices = all.filter((v) => /^vi/i.test(v.lang) || /vietnam|tiếng việt/i.test(v.name));
    allVoices = [...all].sort((a, b) => {
      const aVi = /^vi/i.test(a.lang) ? 0 : 1;
      const bVi = /^vi/i.test(b.lang) ? 0 : 1;
      if (aVi !== bVi) return aVi - bVi;
      return (a.lang || "").localeCompare(b.lang || "") || (a.name || "").localeCompare(b.name || "");
    });
    renderVoicePanel();
  }

  function pickVoice() {
    const pool = ttsSettings.showAllVoices ? allVoices : viVoices;
    const g = ttsSettings.gender;
    let voice = pool.find((v) => v.voiceURI === ttsSettings.voiceURI);
    if (!voice) {
      const ofGender = viVoices.filter((v) => voiceGender(v) === g);
      voice = ofGender.find(isNatural) || ofGender[0];
    }
    const userPitch = Number(ttsSettings.pitch) || 1.0;
    if (voice) return { voice, pitch: userPitch, simulated: false };
    // không có giọng đúng giới tính → giả lập bằng cao độ
    const any = viVoices.find(isNatural) || viVoices[0] || null;
    if (!any) return { voice: null, pitch: g === "male" ? 0.7 : userPitch, simulated: false };
    const anyG = voiceGender(any);
    const pitch = g === anyG ? userPitch : g === "male" ? 0.62 : 1.3;
    return { voice: any, pitch, simulated: true };
  }

  function renderVoicePanel() {
    const eng = ttsSettings.engine || "browser";
    voiceEngine.value = eng;
    browserVoicePanel.classList.toggle("hidden", eng !== "browser");
    openaiVoicePanel.classList.toggle("hidden", eng !== "openai");
    elevenVoicePanel.classList.toggle("hidden", eng !== "elevenlabs");

    openaiVoice.value = ttsSettings.openaiVoice || "nova";
    if (openaiKey.value !== (ttsSettings.openaiKey || "")) openaiKey.value = ttsSettings.openaiKey || "";
    if (elevenVoice.value !== (ttsSettings.elevenVoiceId || "")) elevenVoice.value = ttsSettings.elevenVoiceId || "";
    if (elevenKey.value !== (ttsSettings.elevenKey || "")) elevenKey.value = ttsSettings.elevenKey || "";

    gFemale.classList.toggle("active", ttsSettings.gender === "female");
    gMale.classList.toggle("active", ttsSettings.gender === "male");
    if (eng === "openai") {
      const ov = ttsSettings.openaiVoice || "nova";
      voiceBtnLabel.textContent = ov.charAt(0).toUpperCase() + ov.slice(1);
    } else if (eng === "elevenlabs") {
      voiceBtnLabel.textContent = "Eleven";
    } else {
      voiceBtnLabel.textContent = ttsSettings.gender === "male" ? "Nam" : "Nữ";
    }
    speedLabel.textContent = `${ttsSettings.rate.toFixed(1)}×`;
    voiceShowAll.checked = !!ttsSettings.showAllVoices;
    voicePitch.value = String(ttsSettings.pitch || 1.0);
    voicePitchVal.textContent = (Number(ttsSettings.pitch) || 1.0).toFixed(2).replace(/\.?0+$/, "");

    const list = ttsSettings.showAllVoices ? allVoices : viVoices;
    voiceSelect.innerHTML = "";
    const picked = pickVoice();
    if (list.length === 0) {
      const o = document.createElement("option");
      o.textContent = "Máy chưa có giọng tiếng Việt";
      voiceSelect.appendChild(o);
      voiceSelect.disabled = true;
    } else {
      voiceSelect.disabled = false;
      for (const v of list) {
        const o = document.createElement("option");
        o.value = v.voiceURI;
        const isVi = /^vi/i.test(v.lang) || /vietnam|tiếng việt/i.test(v.name);
        o.textContent = isVi
          ? `${voiceNiceName(v)} · ${voiceGender(v) === "male" ? "Nam" : "Nữ"}${isNatural(v) ? " ✨" : ""}`
          : `[${v.lang}] ${v.name.replace(/^Microsoft\s+/i, "")}${isNatural(v) ? " ✨" : ""}`;
        if (picked.voice && v.voiceURI === picked.voice.voiceURI) o.selected = true;
        voiceSelect.appendChild(o);
      }
    }

    let note = "";
    if (eng === "openai") {
      note = "Dùng OpenAI TTS (cần mạng & API Key cá nhân, đọc tiếng Việt rất tự nhiên với giọng Nova / Shimmer / Onyx).";
    } else if (eng === "elevenlabs") {
      note = "Dùng ElevenLabs Multilingual v2 (cần mạng, Voice ID & API Key cá nhân).";
    } else if (!synth) {
      note = "Trình duyệt này không hỗ trợ đọc thành tiếng.";
    } else if (viVoices.length === 0) {
      note = "Máy chưa cài giọng tiếng Việt. Trên Windows chị mở app bằng Microsoft Edge (có sẵn giọng Hoài My & Nam Minh); trên iPhone vào Cài đặt › Trợ năng › Nội dung được đọc › Giọng nói › Tiếng Việt.";
    } else if (picked.simulated) {
      note = `Máy này chưa có giọng ${ttsSettings.gender === "male" ? "nam" : "nữ"} tiếng Việt thật, bé đang giả giọng bằng cách đổi tông.`;
    } else {
      note = `Đang có ${viVoices.length} giọng tiếng Việt (${allVoices.length} giọng tổng cộng). Chị có thể chỉnh Cao độ hoặc chọn OpenAI/ElevenLabs ở mục Nguồn giọng đọc để thêm nhiều giọng AI khác.`;
    }
    voiceNote.textContent = note;
    voiceNote.classList.toggle("hidden", !note);
  }

  function saveTts() {
    lsSet(LS_TTS, ttsSettings);
    renderVoicePanel();
  }

  function setTtsState(s) {
    ttsState = s;
    const playing = s === "playing";
    ttsPlayIcon.setAttribute("href", playing ? "#i-pause" : "#i-play");
    ttsPlayLabel.textContent = playing ? "Tạm dừng" : s === "paused" ? "Tiếp tục" : "Đọc";
    ttsPlay.classList.toggle("active", playing);
    ttsPlay.classList.toggle("paused", s === "paused");
    readerView.classList.toggle("is-reading", playing);
  }

  function clearHighlight() {
    textLayer.querySelectorAll(".reading").forEach((el) => el.classList.remove("reading"));
  }
  function applyHighlight(start, end, scroll) {
    clearHighlight();
    if (!pageData) return;
    let first = null;
    for (let k = start; k <= end && k < pageData.items.length; k++) {
      const sp = pageData.items[k].span;
      if (sp) {
        sp.classList.add("reading");
        if (!first) first = sp;
      }
    }
    if (scroll && first) {
      const r = first.getBoundingClientRect();
      const w = canvasWrap.getBoundingClientRect();
      if (r.top < w.top + 40 || r.bottom > w.bottom - 40) {
        first.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }
  }
  function markResume(idx) {
    textLayer.querySelectorAll(".resume").forEach((el) => el.classList.remove("resume"));
    const si = sentenceOfItem(idx);
    if (si < 0) return;
    const s = pageData.sentences[si];
    for (let k = Math.max(idx, s.start); k <= s.end; k++) {
      const sp = pageData.items[k].span;
      if (sp) sp.classList.add("resume");
    }
    const first = pageData.items[idx] && pageData.items[idx].span;
    if (first) first.scrollIntoView({ block: "center" });
  }

  function startReading(idx) {
    if (ttsSettings.engine === "browser" && !synth) {
      showToast("Trình duyệt không hỗ trợ đọc thành tiếng");
      return;
    }
    emptyPagesSkipped = 0;
    setTtsState("playing");
    speakFrom(idx);
  }

  // Gom nhiều câu thành một đoạn (~400 ký tự) để giọng đọc không ngắt hơi giữa các câu
  function chunkLimit(voice) {
    if (ttsSettings.engine !== "browser") return 1200;
    // giọng Google trên Chrome hay tự tắt nếu đoạn quá dài
    return voice && /google/i.test(voice.name) ? 180 : 420;
  }
  function buildChunk(idx, limit) {
    if (!pageData) return null;
    const ss = pageData.sentences;
    const si = sentenceOfItem(idx);
    if (si < 0) return null;
    let text = "";
    const parts = [];
    let s = si;
    for (; s < ss.length; s++) {
      const st = s === si ? Math.max(idx, ss[s].start) : ss[s].start;
      const t = textOf(st, ss[s].end);
      if (t) {
        if (text) text += " ";
        parts.push({ start: st, end: ss[s].end, offset: text.length });
        text += t;
      }
      if (text.length >= limit) {
        s++;
        break;
      }
    }
    return { text, parts, lastEnd: ss[s - 1].end, next: null };
  }

  function setActive(part) {
    curItem = part.start;
    hl = { page: currentPage, start: part.start, end: part.end };
    applyHighlight(part.start, part.end, true);
    savePos({ item: part.start });
  }

  async function goNextPageAndRead() {
    if (currentPage < totalPages) {
      if (pageData && !pageData.sentences.length) emptyPagesSkipped++;
      if (emptyPagesSkipped > 30) {
        showToast("Nhiều trang liền là ảnh scan, không có chữ để đọc");
        ttsHardStop();
        return;
      }
      const myGen = ttsGen;
      await renderPage(currentPage + 1);
      if (myGen !== ttsGen || ttsState !== "playing") return;
      speakFrom(0, false);
    } else {
      ttsHardStop();
      savePos({ item: null });
      showToast("Đã đọc hết sách rồi nè!");
    }
  }

  async function fetchExternalTtsBlob(text) {
    ttsAbort = new AbortController();
    const signal = ttsAbort.signal;
    if (ttsSettings.engine === "openai") {
      const key = (ttsSettings.openaiKey || "").trim();
      if (!key) throw new Error("Chị chưa nhập OpenAI API Key trong mục Giọng đọc");
      const res = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: "tts-1",
          voice: ttsSettings.openaiVoice || "nova",
          input: text,
          speed: Math.min(4.0, Math.max(0.25, Number(ttsSettings.rate) || 1.0)),
        }),
        signal,
      });
      if (!res.ok) throw new Error(`Lỗi OpenAI TTS (${res.status})`);
      return await res.blob();
    }
    const key = (ttsSettings.elevenKey || "").trim();
    const vid = (ttsSettings.elevenVoiceId || "").trim();
    if (!key || !vid) throw new Error("Chị chưa nhập ElevenLabs Voice ID và API Key");
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vid)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": key,
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
      }),
      signal,
    });
    if (!res.ok) throw new Error(`Lỗi ElevenLabs (${res.status})`);
    return await res.blob();
  }

  async function speakExternalChunk(chunk, myGen) {
    const alive = () => myGen === ttsGen && ttsState === "playing";
    try {
      setActive(chunk.parts[0]);
      const blob = await fetchExternalTtsBlob(chunk.text);
      ttsAbort = null;
      if (!alive()) return;
      const url = URL.createObjectURL(blob);
      currentAudioUrl = url;
      const audio = new Audio(url);
      if (ttsSettings.engine === "elevenlabs") {
        audio.playbackRate = Number(ttsSettings.rate) || 1.0;
      }
      currentAudio = audio;
      audio.onended = () => {
        stopExternalAudio();
        if (!alive()) return;
        const after = buildChunk(chunk.lastEnd + 1, chunkLimit(null));
        if (after && after.text) speakFrom(after.parts[0].start, false);
        else goNextPageAndRead();
      };
      audio.onerror = () => {
        stopExternalAudio();
        if (myGen !== ttsGen) return;
        setTtsState("paused");
        showToast("Không phát được âm thanh, chị bấm Tiếp tục thử lại nha");
      };
      await audio.play();
    } catch (err) {
      ttsAbort = null;
      if (err && err.name === "AbortError") return;
      if (myGen !== ttsGen) return;
      console.warn("External TTS error", err);
      setTtsState("paused");
      showToast(err.message || "Lỗi đọc giọng AI");
    }
  }

  function speakFrom(idx, fresh = true) {
    if (ttsState !== "playing" || !pageData) return;
    const { voice } = pickVoice();
    const chunk = buildChunk(idx, chunkLimit(voice));
    if (!chunk) {
      goNextPageAndRead();
      return;
    }
    if (!chunk.text) {
      speakFrom(chunk.lastEnd + 1, fresh);
      return;
    }
    emptyPagesSkipped = 0;
    textLayer.querySelectorAll(".resume").forEach((el) => el.classList.remove("resume"));
    setActive(chunk.parts[0]);
    const myGen = ++ttsGen;
    if (fresh) {
      if (synth) synth.cancel();
      stopExternalAudio();
    }
    if (ttsSettings.engine !== "browser") {
      speakExternalChunk(chunk, myGen);
      return;
    }
    speakChunk(chunk, myGen, fresh ? 60 : 0);
  }

  function speakChunk(chunk, myGen, delay) {
    const { voice, pitch } = pickVoice();
    const u = new SpeechSynthesisUtterance(chunk.text);
    u.lang = voice ? voice.lang : "vi-VN";
    if (voice) u.voice = voice;
    u.rate = ttsSettings.rate;
    u.pitch = pitch;

    const alive = () => myGen === ttsGen && ttsState === "playing";
    u.onstart = () => {
      if (!alive()) return;
      setActive(chunk.parts[0]);
      // xếp sẵn đoạn kế tiếp (cùng trang) để không bị khựng giữa các đoạn
      if (!chunk.next) {
        const nxt = buildChunk(chunk.lastEnd + 1, chunkLimit(voice));
        if (nxt && nxt.text) {
          chunk.next = nxt;
          speakChunk(nxt, myGen, 0);
        }
      }
    };
    u.onboundary = (e) => {
      if (!alive() || typeof e.charIndex !== "number") return;
      let p = chunk.parts[0];
      for (const part of chunk.parts) if (part.offset <= e.charIndex) p = part;
      if (p.start !== curItem) setActive(p);
    };
    u.onend = () => {
      if (!alive() || chunk.next) return;
      // hết phần chữ của trang → sang trang sau
      const after = buildChunk(chunk.lastEnd + 1, chunkLimit(voice));
      if (after && after.text) speakFrom(after.parts[0].start, false);
      else goNextPageAndRead();
    };
    u.onerror = (e) => {
      if (myGen !== ttsGen) return;
      if (e.error === "interrupted" || e.error === "canceled") return;
      console.warn("TTS error", e.error);
      setTtsState("paused");
      showToast("Giọng đọc bị lỗi, chị bấm Tiếp tục thử lại nha");
    };
    if (delay) {
      setTimeout(() => {
        if (alive()) synth.speak(u);
      }, delay);
    } else {
      synth.speak(u);
    }
  }

  function ttsPause() {
    ttsGen++;
    if (synth) synth.cancel();
    stopExternalAudio();
    setTtsState("paused");
    savePos({ item: curItem });
  }
  function ttsResume() {
    if (!hl || hl.page !== currentPage) {
      const pos = currentBook && getPos(currentBook.id);
      const idx = pos && pos.page === currentPage && pos.item != null ? pos.item : 0;
      startReading(idx);
    } else {
      startReading(curItem);
    }
  }
  // Ngừng hẳn: tắt tiếng, bỏ tô sáng, nhưng vẫn nhớ vị trí để lần sau đọc tiếp
  function ttsHardStop() {
    ttsGen++;
    if (synth) synth.cancel();
    stopExternalAudio();
    if (ttsState !== "idle" && currentBook && hl) savePos({ item: curItem });
    setTtsState("idle");
    clearHighlight();
  }
  function restartIfPlaying() {
    if (ttsState === "playing") speakFrom(curItem);
  }

  function onPlayClick() {
    if (ttsState === "playing") ttsPause();
    else if (ttsState === "paused") ttsResume();
    else {
      const pos = currentBook && getPos(currentBook.id);
      const idx = pos && pos.page === currentPage && pos.item != null ? pos.item : 0;
      startReading(idx);
    }
  }

  function jumpSentence(dir) {
    if (!pageData) return;
    const si = sentenceOfItem(curItem);
    const ss = pageData.sentences;
    let target;
    if (dir > 0) {
      target = si >= 0 && si + 1 < ss.length ? ss[si + 1].start : null;
      if (target == null) {
        if (currentPage < totalPages) {
          const was = ttsState;
          ttsHardStop();
          renderPage(currentPage + 1).then(() => (was === "playing" ? startReading(0) : null));
        }
        return;
      }
    } else {
      target = si > 0 ? ss[si - 1].start : ss.length ? ss[0].start : 0;
    }
    curItem = target;
    if (ttsState === "playing") speakFrom(target);
    else {
      hl = { page: currentPage, start: target, end: ss[sentenceOfItem(target)].end };
      applyHighlight(hl.start, hl.end, true);
      savePos({ item: target });
      if (ttsState === "idle") setTtsState("paused");
    }
  }

  // Bấm vào chữ trên trang PDF → đọc từ đó
  function itemAtPoint(clientX, clientY) {
    if (!pageData) return -1;
    let best = -1;
    let bestD = Infinity;
    pageData.items.forEach((it, k) => {
      if (!it.span) return;
      const r = it.span.getBoundingClientRect();
      const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
      const d = dy * 3 + dx; // ưu tiên cùng dòng
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    });
    return bestD < 90 ? best : -1;
  }

  canvasStage.addEventListener("click", (e) => {
    const sel = window.getSelection && window.getSelection();
    if (sel && String(sel).length > 0) return;
    let idx = -1;
    if (e.target && e.target.dataset && e.target.dataset.i != null) idx = Number(e.target.dataset.i);
    else idx = itemAtPoint(e.clientX, e.clientY);
    if (idx < 0) {
      if (pageData && pageData.sentences.length === 0) showToast("Trang này là ảnh scan, không có chữ để đọc");
      return;
    }
    // bắt đầu từ đầu câu chứa chữ được bấm
    const si = sentenceOfItem(idx);
    const from = si >= 0 ? pageData.sentences[si].start : idx;
    showToast("Bé đọc từ đây nha ♡");
    startReading(from);
  });

  // =====================================================
  //  SỰ KIỆN
  // =====================================================
  pdfInput.addEventListener("change", (e) => {
    if (e.target.files.length) {
      importPdfFiles(e.target.files);
      e.target.value = "";
    }
  });
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    if (e.dataTransfer.files.length) importPdfFiles(e.dataTransfer.files);
  });

  backBtn.addEventListener("click", closeReader);
  prevBtn.addEventListener("click", () => goToPage(currentPage - 1));
  nextBtn.addEventListener("click", () => goToPage(currentPage + 1));
  pageSlider.addEventListener("input", (e) => {
    pageInfo.textContent = `${e.target.value} / ${totalPages}`;
  });
  pageSlider.addEventListener("change", (e) => goToPage(Number(e.target.value)));
  pageInfo.addEventListener("click", () => {
    const val = prompt(`Nhập số trang (1 - ${totalPages}):`, String(currentPage));
    if (val !== null) {
      const n = parseInt(val, 10);
      if (!Number.isNaN(n)) goToPage(n);
    }
  });

  const zoomBy = (d) => {
    zoomFactor = Math.max(0.6, Math.min(2.5, +(zoomFactor + d).toFixed(2)));
    renderPage(currentPage);
  };
  zoomInBtn.addEventListener("click", () => zoomBy(0.2));
  zoomOutBtn.addEventListener("click", () => zoomBy(-0.2));
  zoomFitBtn.addEventListener("click", () => {
    zoomFactor = 1.0;
    renderPage(currentPage);
  });

  themeBtn.addEventListener("click", () => {
    applyTheme(THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length]);
    savePos();
  });

  bookmarkBtn.addEventListener("click", async () => {
    if (!currentBook) return;
    const list = currentBook.bookmarks || [];
    if (list.includes(currentPage)) {
      currentBook.bookmarks = list.filter((x) => x !== currentPage);
      showToast(`Đã bỏ dấu trang ${currentPage}`);
    } else {
      currentBook.bookmarks = [...list, currentPage];
      showToast(`Đã đánh dấu trang ${currentPage} ♡`);
    }
    await dbPut(currentBook);
    updateBookmarkButton();
    renderBookmarksList();
  });
  bookmarksPanelBtn.addEventListener("click", () => {
    voiceDrawer.classList.add("hidden");
    bookmarksDrawer.classList.toggle("hidden");
  });
  closeDrawerBtn.addEventListener("click", closeDrawers);

  // Player
  ttsPlay.addEventListener("click", onPlayClick);
  ttsStop.addEventListener("click", () => {
    if (ttsState === "idle") return;
    ttsHardStop();
    showToast("Đã ngừng. Bé nhớ chỗ này rồi nha");
  });
  ttsPrev.addEventListener("click", () => jumpSentence(-1));
  ttsNext.addEventListener("click", () => jumpSentence(1));

  const setRate = (r) => {
    ttsSettings.rate = Math.max(0.5, Math.min(2.5, Math.round(r * 10) / 10));
    saveTts();
    restartIfPlaying();
  };
  speedUp.addEventListener("click", () => setRate(ttsSettings.rate + 0.1));
  speedDown.addEventListener("click", () => setRate(ttsSettings.rate - 0.1));
  speedLabel.addEventListener("click", () => setRate(1.0));

  voiceBtn.addEventListener("click", () => {
    bookmarksDrawer.classList.add("hidden");
    refreshVoices();
    voiceDrawer.classList.toggle("hidden");
  });
  closeVoiceBtn.addEventListener("click", closeDrawers);
  voiceEngine.addEventListener("change", () => {
    ttsSettings.engine = voiceEngine.value;
    saveTts();
    restartIfPlaying();
  });
  [gFemale, gMale].forEach((b) =>
    b.addEventListener("click", () => {
      ttsSettings.gender = b.dataset.gender;
      ttsSettings.voiceURI = "";
      saveTts();
      restartIfPlaying();
    })
  );
  voiceSelect.addEventListener("change", () => {
    const pool = ttsSettings.showAllVoices ? allVoices : viVoices;
    const v = pool.find((x) => x.voiceURI === voiceSelect.value);
    if (!v) return;
    ttsSettings.voiceURI = v.voiceURI;
    if (/^vi/i.test(v.lang) || /vietnam|tiếng việt/i.test(v.name)) {
      ttsSettings.gender = voiceGender(v);
    }
    saveTts();
    restartIfPlaying();
  });
  voiceShowAll.addEventListener("change", () => {
    ttsSettings.showAllVoices = voiceShowAll.checked;
    saveTts();
  });
  voicePitch.addEventListener("input", () => {
    ttsSettings.pitch = Number(voicePitch.value);
    saveTts();
  });
  voicePitch.addEventListener("change", () => {
    restartIfPlaying();
  });
  openaiVoice.addEventListener("change", () => {
    ttsSettings.openaiVoice = openaiVoice.value;
    saveTts();
    restartIfPlaying();
  });
  openaiKey.addEventListener("input", () => {
    ttsSettings.openaiKey = openaiKey.value;
    lsSet(LS_TTS, ttsSettings);
  });
  elevenVoice.addEventListener("input", () => {
    ttsSettings.elevenVoiceId = elevenVoice.value;
    lsSet(LS_TTS, ttsSettings);
  });
  elevenKey.addEventListener("input", () => {
    ttsSettings.elevenKey = elevenKey.value;
    lsSet(LS_TTS, ttsSettings);
  });
  voiceTest.addEventListener("click", async () => {
    if (ttsState === "playing") ttsPause();
    const sample = "Xin chào chị Thanh, bé đọc sách cho chị nghe nha.";
    if (ttsSettings.engine !== "browser") {
      stopExternalAudio();
      if (synth) synth.cancel();
      ttsGen++;
      try {
        const blob = await fetchExternalTtsBlob(sample);
        const url = URL.createObjectURL(blob);
        currentAudioUrl = url;
        const audio = new Audio(url);
        if (ttsSettings.engine === "elevenlabs") audio.playbackRate = Number(ttsSettings.rate) || 1.0;
        currentAudio = audio;
        audio.onended = () => stopExternalAudio();
        await audio.play();
      } catch (err) {
        if (err && err.name !== "AbortError") showToast(err.message || "Không thể phát giọng thử");
      }
      return;
    }
    if (!synth) return;
    const { voice, pitch } = pickVoice();
    const u = new SpeechSynthesisUtterance(sample);
    u.lang = voice ? voice.lang : "vi-VN";
    if (voice) u.voice = voice;
    u.rate = ttsSettings.rate;
    u.pitch = pitch;
    ttsGen++;
    synth.cancel();
    setTimeout(() => synth.speak(u), 60);
  });

  if (synth) {
    refreshVoices();
    if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", refreshVoices);
    else synth.onvoiceschanged = refreshVoices;
  } else {
    renderVoicePanel();
  }

  // Phím tắt
  window.addEventListener("keydown", (e) => {
    if (readerView.classList.contains("hidden")) return;
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "range") return;
    if (e.key === "ArrowLeft") goToPage(currentPage - 1);
    else if (e.key === "ArrowRight") goToPage(currentPage + 1);
    else if (e.key === "+" || e.key === "=") zoomBy(0.2);
    else if (e.key === "-") zoomBy(-0.2);
    else if (e.key === " ") {
      e.preventDefault();
      onPlayClick();
    } else if (e.key === "Escape") closeDrawers();
  });

  // Vuốt trên iPhone
  let touchStartX = 0;
  let touchStartY = 0;
  canvasWrap.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });
  canvasWrap.addEventListener("touchend", (e) => {
    if (e.changedTouches.length !== 1 || zoomFactor > 1.15) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      goToPage(currentPage + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (readerView.classList.contains("hidden") || !pdfDoc) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderPage(currentPage), 180);
  });

  // Lưu vị trí khi tắt app / chuyển tab
  const persistNow = () => {
    if (currentBook) savePos(hl ? { item: curItem } : {});
  };
  window.addEventListener("pagehide", persistNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistNow();
  });

  // Cài PWA
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove("hidden");
  });
  installBtn.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.classList.add("hidden");
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("SW failed:", err));
  }

  renderLibrary();
})();
