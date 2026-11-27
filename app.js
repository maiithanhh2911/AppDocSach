/* global pdfjsLib */
(() => {
  "use strict";

  // Configure PDF.js worker
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  // ---------- IndexedDB Wrapper ----------
  const DB_NAME = "PdfReaderDB";
  const DB_VERSION = 1;
  const STORE_NAME = "books";

  function openDB() {
    return new Promise((resolve, reject) => {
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
  }

  async function dbGetAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGet(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbPut(book) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).put(book);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function dbDelete(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- DOM Elements ----------
  const libraryView = document.getElementById("library-view");
  const readerView = document.getElementById("reader-view");
  const pdfInput = document.getElementById("pdf-input");
  const dropZone = document.getElementById("drop-zone");
  const bookGrid = document.getElementById("book-grid");
  const emptyState = document.getElementById("empty-state");
  const installBtn = document.getElementById("install-btn");

  const backBtn = document.getElementById("back-btn");
  const readerTitle = document.getElementById("reader-title");
  const ttsBtn = document.getElementById("tts-btn");
  const bookmarkBtn = document.getElementById("bookmark-btn");
  const bookmarksPanelBtn = document.getElementById("bookmarks-panel-btn");
  const themeBtn = document.getElementById("theme-btn");

  const canvasWrap = document.getElementById("canvas-wrap");
  const pdfCanvas = document.getElementById("pdf-canvas");
  const readerLoader = document.getElementById("reader-loader");

  const bookmarksDrawer = document.getElementById("bookmarks-drawer");
  const closeDrawerBtn = document.getElementById("close-drawer-btn");
  const bookmarksList = document.getElementById("bookmarks-list");

  const prevBtn = document.getElementById("prev-btn");
  const nextBtn = document.getElementById("next-btn");
  const pageSlider = document.getElementById("page-slider");
  const pageInfo = document.getElementById("page-info");
  const zoomOutBtn = document.getElementById("zoom-out");
  const zoomFitBtn = document.getElementById("zoom-fit");
  const zoomInBtn = document.getElementById("zoom-in");
  const toastEl = document.getElementById("toast");

  // ---------- App State ----------
  let deferredInstallPrompt = null;
  let currentBook = null;
  let pdfDoc = null;
  let currentPage = 1;
  let totalPages = 1;
  let zoomFactor = 1.0; // 1.0 = fit width
  let currentTheme = "light";
  let renderTask = null;
  let isSpeaking = false;

  const THEMES = ["light", "sepia", "dark"];
  const THEME_ICONS = { light: "☀️", sepia: "📜", dark: "🌙" };

  // ---------- Helpers ----------
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
  }

  function applyTheme(theme) {
    currentTheme = THEMES.includes(theme) ? theme : "light";
    document.body.setAttribute("data-theme", currentTheme);
    themeBtn.textContent = THEME_ICONS[currentTheme];
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    isSpeaking = false;
    ttsBtn.classList.remove("active");
  }

  // ---------- Library Logic ----------
  async function renderLibrary() {
    const books = await dbGetAll();
    books.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    bookGrid.innerHTML = "";
    if (books.length === 0) {
      emptyState.classList.remove("hidden");
      return;
    }
    emptyState.classList.add("hidden");

    for (const book of books) {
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
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (confirm(`Xóa "${book.title}" khỏi tủ sách?`)) {
          await dbDelete(book.id);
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

      const pct = book.totalPages
        ? Math.min(100, Math.round(((book.currentPage || 1) / book.totalPages) * 100))
        : 0;

      const meta = document.createElement("div");
      meta.className = "book-meta";
      meta.textContent = `Trang ${book.currentPage || 1}/${book.totalPages || "?"} (${pct}%)`;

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
      showToast("Vui lòng chọn file PDF (.pdf)");
      return;
    }

    for (const file of files) {
      try {
        showToast(`Đang nhập "${file.name}"...`);
        const arrayBuffer = await file.arrayBuffer();
        // Pass a copy so PDF.js worker does not detach stored buffer
        const doc = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
        const page1 = await doc.getPage(1);
        const vp = page1.getViewport({ scale: 1 });
        const thumbScale = 240 / vp.width;
        const thumbVp = page1.getViewport({ scale: thumbScale });

        const offCanvas = document.createElement("canvas");
        offCanvas.width = Math.max(1, Math.floor(thumbVp.width));
        offCanvas.height = Math.max(1, Math.floor(thumbVp.height));
        const ctx = offCanvas.getContext("2d");
        await page1.render({ canvasContext: ctx, viewport: thumbVp }).promise;
        const cover = offCanvas.toDataURL("image/jpeg", 0.75);

        const book = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: file.name.replace(/\.pdf$/i, ""),
          fileName: file.name,
          data: arrayBuffer,
          cover,
          totalPages: doc.numPages,
          currentPage: 1,
          bookmarks: [],
          zoom: 1.0,
          theme: currentTheme,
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

  // ---------- Reader Logic ----------
  async function openBook(id) {
    const book = await dbGet(id);
    if (!book) return;

    currentBook = book;
    currentPage = book.currentPage || 1;
    zoomFactor = book.zoom || 1.0;
    applyTheme(book.theme || "light");

    libraryView.classList.add("hidden");
    readerView.classList.remove("hidden");
    bookmarksDrawer.classList.add("hidden");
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
    } catch (err) {
      console.error(err);
      showToast("Lỗi khi mở sách PDF");
      closeReader();
    }
  }

  async function renderPage(num) {
    if (!pdfDoc) return;
    readerLoader.classList.remove("hidden");

    if (renderTask) {
      try {
        renderTask.cancel();
      } catch (_) {}
      renderTask = null;
    }

    try {
      const page = await pdfDoc.getPage(num);
      const baseVp = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(280, canvasWrap.clientWidth - 24);
      const fitScale = availableWidth / baseVp.width;
      const scale = fitScale * zoomFactor;
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      pdfCanvas.width = Math.floor(viewport.width * dpr);
      pdfCanvas.height = Math.floor(viewport.height * dpr);
      pdfCanvas.style.width = `${Math.floor(viewport.width)}px`;
      pdfCanvas.style.height = `${Math.floor(viewport.height)}px`;

      const ctx = pdfCanvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      renderTask = page.render({ canvasContext: ctx, viewport });
      await renderTask.promise;
      renderTask = null;

      currentPage = num;
      pageSlider.value = num;
      pageInfo.textContent = `Trang ${num} / ${totalPages}`;
      prevBtn.disabled = num <= 1;
      nextBtn.disabled = num >= totalPages;
      updateBookmarkButton();

      // Persist reading progress
      if (currentBook) {
        currentBook.currentPage = num;
        currentBook.zoom = zoomFactor;
        currentBook.theme = currentTheme;
        currentBook.updatedAt = Date.now();
        await dbPut(currentBook);
      }
      canvasWrap.scrollTop = 0;
    } catch (err) {
      if (err && err.name !== "RenderingCancelledException") {
        console.error(err);
      }
    } finally {
      readerLoader.classList.add("hidden");
    }
  }

  function goToPage(num) {
    const target = Math.max(1, Math.min(totalPages, num));
    if (target !== currentPage) {
      stopSpeaking();
      renderPage(target);
    }
  }

  function updateBookmarkButton() {
    if (!currentBook) return;
    const saved = (currentBook.bookmarks || []).includes(currentPage);
    bookmarkBtn.textContent = saved ? "★" : "☆";
    bookmarkBtn.classList.toggle("active", saved);
  }

  function renderBookmarksList() {
    if (!currentBook) return;
    const list = (currentBook.bookmarks || []).slice().sort((a, b) => a - b);
    bookmarksList.innerHTML = "";
    if (list.length === 0) {
      const li = document.createElement("li");
      li.textContent = "Chưa có trang nào được đánh dấu";
      li.style.color = "var(--muted)";
      bookmarksList.appendChild(li);
      return;
    }
    for (const p of list) {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = `Trang ${p}`;
      const remove = document.createElement("button");
      remove.className = "icon-btn small";
      remove.type = "button";
      remove.textContent = "✕";
      remove.addEventListener("click", async (e) => {
        e.stopPropagation();
        currentBook.bookmarks = currentBook.bookmarks.filter((x) => x !== p);
        await dbPut(currentBook);
        updateBookmarkButton();
        renderBookmarksList();
      });
      li.addEventListener("click", () => {
        bookmarksDrawer.classList.add("hidden");
        goToPage(p);
      });
      li.append(label, remove);
      bookmarksList.appendChild(li);
    }
  }

  async function speakCurrentPage(autoAdvance = false) {
    if (!("speechSynthesis" in window) || !pdfDoc) return;

    try {
      const page = await pdfDoc.getPage(currentPage);
      const textContent = await page.getTextContent();
      const text = textContent.items.map((item) => item.str).join(" ").trim();

      if (!text) {
        if (autoAdvance && currentPage < totalPages && isSpeaking) {
          await renderPage(currentPage + 1);
          await speakCurrentPage(true);
          return;
        }
        showToast("Trang này là ảnh scan, không có chữ để đọc");
        stopSpeaking();
        return;
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "vi-VN";
      utter.onend = async () => {
        if (!isSpeaking) return;
        if (currentPage < totalPages) {
          await renderPage(currentPage + 1);
          if (isSpeaking) {
            await speakCurrentPage(true);
          }
        } else {
          stopSpeaking();
          showToast("Đã đọc hết sách");
        }
      };
      utter.onerror = () => {
        if (isSpeaking) stopSpeaking();
      };

      isSpeaking = true;
      ttsBtn.classList.add("active");
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    } catch (err) {
      console.error(err);
      stopSpeaking();
    }
  }

  async function toggleSpeakCurrentPage() {
    if (!("speechSynthesis" in window)) {
      showToast("Trình duyệt không hỗ trợ đọc thành tiếng");
      return;
    }
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    isSpeaking = true;
    await speakCurrentPage(false);
  }

  async function closeReader() {
    stopSpeaking();
    bookmarksDrawer.classList.add("hidden");
    readerView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch (_) {}
      pdfDoc = null;
    }
    currentBook = null;
    await renderLibrary();
  }

  // ---------- Event Listeners ----------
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
    if (e.dataTransfer.files.length) {
      importPdfFiles(e.dataTransfer.files);
    }
  });

  backBtn.addEventListener("click", closeReader);
  prevBtn.addEventListener("click", () => goToPage(currentPage - 1));
  nextBtn.addEventListener("click", () => goToPage(currentPage + 1));

  pageSlider.addEventListener("input", (e) => {
    pageInfo.textContent = `Trang ${e.target.value} / ${totalPages}`;
  });
  pageSlider.addEventListener("change", (e) => {
    goToPage(Number(e.target.value));
  });

  pageInfo.addEventListener("click", () => {
    const val = prompt(`Nhập số trang (1 - ${totalPages}):`, String(currentPage));
    if (val !== null) {
      const n = parseInt(val, 10);
      if (!Number.isNaN(n)) goToPage(n);
    }
  });

  zoomInBtn.addEventListener("click", () => {
    zoomFactor = Math.min(2.5, +(zoomFactor + 0.2).toFixed(2));
    renderPage(currentPage);
  });
  zoomOutBtn.addEventListener("click", () => {
    zoomFactor = Math.max(0.6, +(zoomFactor - 0.2).toFixed(2));
    renderPage(currentPage);
  });
  zoomFitBtn.addEventListener("click", () => {
    zoomFactor = 1.0;
    renderPage(currentPage);
  });

  themeBtn.addEventListener("click", () => {
    const nextIdx = (THEMES.indexOf(currentTheme) + 1) % THEMES.length;
    applyTheme(THEMES[nextIdx]);
    if (currentBook) {
      currentBook.theme = currentTheme;
      dbPut(currentBook);
    }
  });

  bookmarkBtn.addEventListener("click", async () => {
    if (!currentBook) return;
    const list = currentBook.bookmarks || [];
    if (list.includes(currentPage)) {
      currentBook.bookmarks = list.filter((x) => x !== currentPage);
      showToast(`Đã bỏ dấu trang ${currentPage}`);
    } else {
      currentBook.bookmarks = [...list, currentPage];
      showToast(`Đã đánh dấu trang ${currentPage}`);
    }
    await dbPut(currentBook);
    updateBookmarkButton();
    renderBookmarksList();
  });

  bookmarksPanelBtn.addEventListener("click", () => {
    bookmarksDrawer.classList.toggle("hidden");
  });
  closeDrawerBtn.addEventListener("click", () => {
    bookmarksDrawer.classList.add("hidden");
  });

  ttsBtn.addEventListener("click", toggleSpeakCurrentPage);

  // Keyboard shortcuts (Windows)
  window.addEventListener("keydown", (e) => {
    if (readerView.classList.contains("hidden")) return;
    if (e.key === "ArrowLeft") goToPage(currentPage - 1);
    else if (e.key === "ArrowRight") goToPage(currentPage + 1);
    else if (e.key === "+" || e.key === "=") {
      zoomFactor = Math.min(2.5, +(zoomFactor + 0.2).toFixed(2));
      renderPage(currentPage);
    } else if (e.key === "-") {
      zoomFactor = Math.max(0.6, +(zoomFactor - 0.2).toFixed(2));
      renderPage(currentPage);
    } else if (e.key === "Escape") {
      bookmarksDrawer.classList.add("hidden");
    }
  });

  // Touch swipe navigation (iPhone)
  let touchStartX = 0;
  let touchStartY = 0;
  canvasWrap.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }
    },
    { passive: true }
  );
  canvasWrap.addEventListener(
    "touchend",
    (e) => {
      if (e.changedTouches.length !== 1 || zoomFactor > 1.15) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) goToPage(currentPage + 1);
        else goToPage(currentPage - 1);
      }
    },
    { passive: true }
  );

  // Resize re-render when fit-width
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (readerView.classList.contains("hidden") || !pdfDoc) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderPage(currentPage), 180);
  });

  // PWA Install prompt (Windows Chrome/Edge)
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

  // Service Worker registration
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service Worker registration failed:", err);
    });
  }

  // Initial load
  renderLibrary();
})();
