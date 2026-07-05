/* Arabic OCR Studio — frontend logic (vanilla JS, no build step) */
"use strict";

const $ = (sel) => document.querySelector(sel);

/* ---------- safe localStorage (private-mode browsers can throw) ---------- */
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

/* ---------- anonymous client identity (for history, no sign-in) ---------- */
let clientId = lsGet("ocr-client-id");
if (!clientId) {
  clientId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).replace(/[^A-Za-z0-9-]/g, "");
  lsSet("ocr-client-id", clientId);
}
const HDRS = { "X-Client-Id": clientId };

/* ================================ i18n ================================ */
/* Arabic is the default; English is opt-in via the header toggle. */
let lang = lsGet("ocr-lang") === "en" ? "en" : "ar";

const I18N = {
  ar: {
    "doc.title": "استوديو النصوص العربية — Arabic OCR Studio",
    "app.title": "استوديو النصوص العربية",
    "app.sub": "استخراج النصوص من الصور بالذكاء الاصطناعي — محليًا وبخصوصية تامة",
    "badge.cpu": "وضع المعالج فقط",
    "sec.images": "الصور",
    "sec.model": "النموذج",
    "sec.effort": "مستوى المعالجة",
    "dz.main": "اسحب الصور إلى هنا، أو انقر للاختيار، أو الصق (Ctrl+V)",
    "dz.hint": "الصيغ: JPG/JFIF · PNG · HEIC · WEBP · AVIF · BMP · TIFF · GIF — أو ملفات PDF. حتى {n} صور/صفحات، و{mb} ميجابايت لكل ملف",
    "previews.clear": "✕ مسح الكل",
    "previews.remove": "إزالة",
    "btn.extract": "✨ استخراج النص",
    "hint.shortcut": "اختصار: Ctrl+Enter",
    "model.loading": "جارٍ تحميل النماذج…",
    "model.loadfail": "تعذّر تحميل النماذج — انقر لإعادة المحاولة",
    "model.downloaded": "✓ موجود على هذا الجهاز",
    "model.notdl": "⬇ يُنزَّل عند أول استخدام",
    "model.info.btn": "معلومات النموذج",
    "effort.fast": "سريع",
    "effort.fast.hint": "دقة أقل — الخيار الأسرع",
    "effort.balanced": "متوازن",
    "effort.balanced.hint": "جودة جيدة وسرعة معقولة",
    "effort.quality": "أعلى جودة",
    "effort.quality.hint": "أعلى دقة وأدق التفاصيل — الأبطأ",
    "progress.title": "جارٍ المعالجة…",
    "progress.live": "النص المباشر",
    "btn.cancel": "✖ إلغاء",
    "results.title": "النتائج",
    "btn.copyall": "⧉ نسخ الكل",
    "btn.dlall": "⬇ تنزيل الكل (.txt)",
    "btn.newjob": "＋ استخراج جديد",
    "btn.copy": "⧉ نسخ",
    "btn.copied": "✓ تم النسخ",
    "btn.dl": "⬇ تنزيل .txt",
    "results.count": "{w} كلمة · {c} حرف",
    "history.title": "السجل",
    "btn.refresh": "⟳ تحديث",
    "history.hint": "يُحفظ السجل لهذا المتصفح على الخادم — دون أي حساب.",
    "history.loading": "جارٍ التحميل…",
    "history.empty": "لا يوجد سجل بعد — ابدأ أول استخراج!",
    "history.loadfail": "تعذّر تحميل السجل.",
    "history.reuse": "↻ استخدام هذه الصور مجددًا",
    "history.reuse.fail": "تعذّر جلب الصور من الخادم.",
    "history.delete": "حذف",
    "history.confirm": "تأكيد الحذف؟",
    "history.notext": "(لا يوجد نص)",
    "status.queued": "في الانتظار",
    "status.running": "قيد المعالجة",
    "status.done": "تم",
    "status.error": "خطأ",
    "status.cancelled": "أُلغي",
    "queue.msg": "في الانتظار — عدد العمليات قبلك: {n}…",
    "err.toomany": "الحد الأقصى {n} صور لكل عملية.",
    "err.toobig": "الملف “{name}” أكبر من {mb} ميجابايت — تم تجاهله.",
    "err.upload": "فشل الرفع: {msg}",
    "err.jobfail": "فشلت العملية: {msg}",
    "err.joblost": "فُقدت العملية — ربما أُعيد تشغيل الخادم. راجع السجل.",
    "time.now": "الآن",
    "footer": "يعمل بالكامل على جهاز المضيف — النماذج: QARI-OCR v0.3 · Arabic-English Handwritten OCR v3 · EasyOCR.",
  },
  en: {
    "doc.title": "Arabic OCR Studio — استوديو النصوص العربية",
    "app.title": "Arabic OCR Studio",
    "app.sub": "Extract Arabic text from images with local AI — private, on this computer",
    "badge.cpu": "CPU mode",
    "sec.images": "Images",
    "sec.model": "Model",
    "sec.effort": "Effort",
    "dz.main": "Drop images here, click to browse, or paste (Ctrl+V)",
    "dz.hint": "JPG/JFIF · PNG · HEIC · WEBP · AVIF · BMP · TIFF · GIF — or PDF documents. Up to {n} images/pages, {mb} MB per file",
    "previews.clear": "✕ Clear all",
    "previews.remove": "Remove",
    "btn.extract": "✨ Extract text",
    "hint.shortcut": "Shortcut: Ctrl+Enter",
    "model.loading": "Loading models…",
    "model.loadfail": "Couldn't load models — click to retry",
    "model.downloaded": "✓ on this computer",
    "model.notdl": "⬇ downloads on first use",
    "model.info.btn": "Model details",
    "effort.fast": "Fast",
    "effort.fast.hint": "Lower resolution — quickest",
    "effort.balanced": "Balanced",
    "effort.balanced.hint": "Good quality, reasonable speed",
    "effort.quality": "Best quality",
    "effort.quality.hint": "Highest resolution & detail — slowest",
    "progress.title": "Working…",
    "progress.live": "Live output",
    "btn.cancel": "✖ Cancel",
    "results.title": "Results",
    "btn.copyall": "⧉ Copy all",
    "btn.dlall": "⬇ Download all (.txt)",
    "btn.newjob": "＋ New extraction",
    "btn.copy": "⧉ Copy",
    "btn.copied": "✓ Copied",
    "btn.dl": "⬇ Download .txt",
    "results.count": "{w} words · {c} chars",
    "history.title": "History",
    "btn.refresh": "⟳ Refresh",
    "history.hint": "History is stored per browser (no account needed) on the server.",
    "history.loading": "Loading…",
    "history.empty": "No extractions yet — run your first one!",
    "history.loadfail": "Could not load history.",
    "history.reuse": "↻ Use these images again",
    "history.reuse.fail": "Couldn't fetch the images from the server.",
    "history.delete": "Delete",
    "history.confirm": "Confirm delete?",
    "history.notext": "(no text)",
    "status.queued": "Queued",
    "status.running": "Running",
    "status.done": "Done",
    "status.error": "Error",
    "status.cancelled": "Cancelled",
    "queue.msg": "Waiting — {n} job(s) ahead in the queue…",
    "err.toomany": "Maximum {n} images per job.",
    "err.toobig": "“{name}” is over {mb} MB — skipped.",
    "err.upload": "Upload failed: {msg}",
    "err.jobfail": "Job failed: {msg}",
    "err.joblost": "Job lost — the server may have restarted. Check the history below.",
    "time.now": "just now",
    "footer": "Runs entirely on the host computer — models: QARI-OCR v0.3 · Arabic-English Handwritten OCR v3 · EasyOCR.",
  },
};

function t(key, params) {
  let s = I18N[lang][key] ?? I18N.en[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

const TAG_AR = { printed: "مطبوع", handwritten: "خط اليد", arabic: "عربي", english: "إنجليزي", fast: "سريع", diacritics: "تشكيل" };
const tagLabel = (tag) => (lang === "ar" ? TAG_AR[tag] || tag : tag);
const EFFORT_ICONS = { fast: "🚀", balanced: "⚖️", quality: "💎" };

/* The backend reports progress stages in English; localize the known ones. */
const STAGE_AR = [
  [/^Waiting in queue…?$/, () => "في قائمة الانتظار…"],
  [/^Preparing model…?$/, () => "جارٍ تجهيز النموذج…"],
  [/^Freeing GPU memory \((.+?)\)…?$/, (m) => `جارٍ تحرير ذاكرة كرت الشاشة (${m[1]})…`],
  [/^Downloading (.+?) — (\d+)% of ([\d.]+) GB \(first time only\)$/,
    (m) => `جارٍ تنزيل ${m[1]} — ${m[2]}% من ${m[3]} جيجابايت (أول مرة فقط)`],
  [/^Downloading (.+?) \(first time only\)$/, (m) => `جارٍ تنزيل ${m[1]} (أول مرة فقط)`],
  [/^Downloading EasyOCR models .*$/, () => "جارٍ تنزيل نماذج EasyOCR (~120 ميجابايت، أول مرة فقط)…"],
  [/^Loading (.+?) into (GPU|CPU) memory…?$/,
    (m) => `جارٍ تحميل ${m[1]} إلى ذاكرة ${m[2] === "GPU" ? "كرت الشاشة" : "المعالج"}…`],
  [/^Loading EasyOCR…?$/, () => "جارٍ تحميل EasyOCR…"],
  [/^Reading image (\d+) of (\d+)…?$/, (m) => `جارٍ قراءة الصورة ${m[1]} من ${m[2]}…`],
  [/^Detecting and reading text…?$/, () => "جارٍ اكتشاف النص وقراءته…"],
  [/^Cancelled$/, () => "أُلغيت العملية"],
  [/^Done$/, () => "تم"],
  [/^Failed$/, () => "فشلت العملية"],
];

function stageText(s) {
  if (lang !== "ar" || !s) return s;
  for (const [re, fn] of STAGE_AR) {
    const m = s.match(re);
    if (m) return fn(m);
  }
  return s;
}

/* ---------- formatting helpers ---------- */
const numLocale = () => (lang === "ar" ? "ar-u-nu-latn" : "en-GB");

function parseUTC(s) {
  if (!s) return null;
  let iso = s.trim().replace(" ", "T");
  if (!/[Zz]|[+-]\d\d:?\d\d$/.test(iso)) iso += "Z";   // server stores UTC
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

function fmtWhen(s) {
  const d = parseUTC(s);
  if (!d) return { rel: "", abs: "" };
  let abs = "";
  try {
    abs = new Intl.DateTimeFormat(numLocale(), { dateStyle: "medium", timeStyle: "short" }).format(d);
  } catch { abs = d.toLocaleString(); }
  const ago = Math.max(0, (Date.now() - d.getTime()) / 1000);
  let rel = abs;
  try {
    const rtf = new Intl.RelativeTimeFormat(numLocale(), { numeric: "auto" });
    if (ago < 60) rel = t("time.now");
    else if (ago < 3600) rel = rtf.format(-Math.round(ago / 60), "minute");
    else if (ago < 86400) rel = rtf.format(-Math.round(ago / 3600), "hour");
    else if (ago < 7 * 86400) rel = rtf.format(-Math.round(ago / 86400), "day");
  } catch { /* keep abs */ }
  return { rel, abs };
}

function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60), sec = s % 60;
  return m ? `${m}:${String(sec).padStart(2, "0")}` : `${sec}${lang === "ar" ? " ث" : "s"}`;
}

function imgCountLabel(n) {
  if (lang === "ar") {
    if (n === 1) return "صورة واحدة";
    if (n === 2) return "صورتان";
    if (n <= 10) return `${n} صور`;
    return `${n} صورة`;
  }
  return n === 1 ? "1 image" : `${n} images`;
}

/* ---------- state ---------- */
let pickedFiles = [];                                   // File[]
let models = [];                                        // from /api/models
let modelsFailed = false;
let efforts = ["fast", "balanced", "quality"];
let limits = { max_files: 10, max_file_mb: 15 };        // overwritten from /api/models
let currentJobId = null;
let pollTimer = null;
let lastHealth = null;
let lastHistory = [];
let historyLoaded = false;
let historyFailed = false;
let resumeChecked = false;
const openJobs = new Set();                             // expanded history entries

/* Defaults: the handwritten model at the highest effort. */
const DEFAULT_MODEL = "handwritten";
const DEFAULT_EFFORT = "quality";
let selectedModel = lsGet("ocr-model");                 // validated after models load
let selectedEffort = lsGet("ocr-effort") || DEFAULT_EFFORT;

const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

const modelById = (id) => models.find((m) => m.id === id);
const modelDisplayName = (id) => {
  const m = modelById(id);
  if (!m) return id;
  return lang === "ar" ? (m.name_ar || m.name) : m.name;
};
const effortDisplay = (v) =>
  (EFFORT_ICONS[v] ? EFFORT_ICONS[v] + " " : "") + (I18N[lang]["effort." + v] ? t("effort." + v) : v);

/* ---------- small DOM builders ---------- */
function pill(text, extra) {
  const s = document.createElement("span");
  s.className = "tag" + (extra ? " " + extra : "");
  s.textContent = text;
  return s;
}

function ghostBtn(key) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ghost";
  b.dataset.i18n = key;
  b.textContent = t(key);
  return b;
}

/* ---------- health badges ---------- */
async function loadHealth() {
  try {
    lastHealth = await (await fetch("/api/health")).json();
  } catch { return; /* server not ready yet */ }
  renderHealth();
}

function renderHealth() {
  if (!lastHealth) return;
  const box = $("#health-badges");
  box.innerHTML = "";
  const gpu = document.createElement("span");
  gpu.className = "badge " + (lastHealth.gpu ? "ok" : "warn");
  gpu.textContent = lastHealth.gpu ? "⚡ " + lastHealth.gpu : t("badge.cpu");
  const db = document.createElement("span");
  db.className = "badge " + (lastHealth.db === "mssql" ? "ok" : "warn");
  db.textContent = "🗄 " + (lastHealth.db === "mssql" ? "SQL Server" : "SQLite");
  box.append(gpu, db);
}

/* ---------- custom dropdowns ---------- */
function makeDropdown({ btn, menu, getOptions, isSelected, onPick, canOpen }) {
  let open = false;

  function close() {
    if (!open) return;
    open = false;
    menu.classList.add("hidden");
    btn.setAttribute("aria-expanded", "false");
  }

  function render() {
    menu.innerHTML = "";
    for (const opt of getOptions()) {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.tabIndex = -1;
      li.setAttribute("aria-selected", String(isSelected(opt.value)));
      const name = document.createElement("span");
      name.className = "opt-name";
      name.textContent = opt.label;
      li.appendChild(name);
      if (opt.sub) {
        const sub = document.createElement("span");
        sub.className = "opt-sub";
        sub.textContent = opt.sub;
        li.appendChild(sub);
      }
      if (opt.badge) {
        const b = document.createElement("span");
        b.className = "opt-badge " + (opt.badgeClass || "");
        b.textContent = opt.badge;
        li.appendChild(b);
      }
      li.addEventListener("click", () => { close(); onPick(opt.value); btn.focus(); });
      menu.appendChild(li);
    }
  }

  function openMenu() {
    if (canOpen && !canOpen()) return;
    render();
    open = true;
    menu.classList.remove("hidden");
    btn.setAttribute("aria-expanded", "true");
    const sel = menu.querySelector('[aria-selected="true"]') || menu.firstElementChild;
    if (sel) sel.focus();
  }

  btn.addEventListener("click", () => (open ? close() : openMenu()));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) openMenu(); }
  });
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.children];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); document.activeElement?.click(); }
    else if (e.key === "Escape") { close(); btn.focus(); }
    else if (e.key === "Tab") close();
  });
  document.addEventListener("click", (e) => {
    if (open && !btn.contains(e.target) && !menu.contains(e.target)) close();
  });

  return { close };
}

/* ---------- models ---------- */
async function loadModels() {
  modelsFailed = false;
  renderModelButton();
  try {
    const data = await (await fetch("/api/models")).json();
    models = data.models || [];
    if (Array.isArray(data.efforts) && data.efforts.length) efforts = data.efforts;
    if (data.limits) limits = data.limits;
  } catch {
    models = [];
    modelsFailed = true;
  }
  if (!models.some((m) => m.id === selectedModel)) {
    selectedModel = models.some((m) => m.id === DEFAULT_MODEL) ? DEFAULT_MODEL
      : (models[0] ? models[0].id : null);
  }
  if (!efforts.includes(selectedEffort)) {
    selectedEffort = efforts.includes(DEFAULT_EFFORT) ? DEFAULT_EFFORT : efforts[efforts.length - 1];
  }
  renderDzHint();
  renderModelButton();
  renderEffortButton();
  if (!$("#model-info").classList.contains("hidden")) renderModelInfo();
  updateSubmit();
}

function renderModelButton() {
  const btn = $("#model-btn"), nameEl = $("#model-btn-name"), subEl = $("#model-btn-sub");
  const m = modelById(selectedModel);
  if (!m) {
    const key = modelsFailed ? "model.loadfail" : "model.loading";
    nameEl.dataset.i18n = key;
    nameEl.textContent = t(key);
    subEl.textContent = "";
    btn.disabled = !modelsFailed;      // the failed state stays clickable to retry
    return;
  }
  btn.disabled = false;
  nameEl.removeAttribute("data-i18n");
  nameEl.textContent = "";
  const dot = document.createElement("span");
  dot.className = "dot " + (m.downloaded ? "ok" : "warn");
  nameEl.appendChild(dot);
  nameEl.appendChild(document.createTextNode(lang === "ar" ? (m.name_ar || m.name) : m.name));
  subEl.textContent = m.downloaded ? t("model.downloaded") : t("model.notdl");
}

function renderModelInfo() {
  const card = $("#model-info");
  card.innerHTML = "";
  const m = modelById(selectedModel);
  if (!m) return;
  const h = document.createElement("h3");
  h.textContent = lang === "ar" ? (m.name_ar || m.name) : m.name;
  const altText = lang === "ar" ? m.name : (m.name_ar || "");
  if (altText && altText !== h.textContent) {
    const alt = document.createElement("span");
    alt.className = "alt-name";
    alt.textContent = altText;
    h.appendChild(alt);
  }
  const p = document.createElement("p");
  p.textContent = lang === "ar" ? (m.description_ar || m.description) : m.description;
  const meta = document.createElement("div");
  meta.className = "meta";
  for (const tag of m.tags || []) meta.appendChild(pill(tagLabel(tag)));
  const size = lang === "ar" ? (m.size_note_ar || m.size_note) : m.size_note;
  if (size) meta.appendChild(pill(size));
  meta.appendChild(pill(m.downloaded ? t("model.downloaded") : t("model.notdl"), m.downloaded ? "dl" : "notdl"));
  card.append(h, p, meta);
}

const modelDD = makeDropdown({
  btn: $("#model-btn"),
  menu: $("#model-menu"),
  canOpen: () => {
    if (!models.length) { loadModels(); return false; }   // retry after a failure
    return true;
  },
  getOptions: () => models.map((m) => ({
    value: m.id,
    label: lang === "ar" ? (m.name_ar || m.name) : m.name,
    sub: (m.tags || []).map(tagLabel).join(" · "),
    badge: m.downloaded ? "✓" : "⬇",
    badgeClass: m.downloaded ? "ok" : "warn",
  })),
  isSelected: (v) => v === selectedModel,
  onPick: (v) => {
    selectedModel = v;
    lsSet("ocr-model", v);
    renderModelButton();
    if (!$("#model-info").classList.contains("hidden")) renderModelInfo();
    updateSubmit();
  },
});

$("#model-info-btn").addEventListener("click", () => {
  const card = $("#model-info");
  const show = card.classList.contains("hidden");
  if (show) renderModelInfo();
  card.classList.toggle("hidden", !show);
  $("#model-info-btn").setAttribute("aria-expanded", String(show));
});

/* ---------- effort ---------- */
function renderEffortButton() {
  $("#effort-btn-name").textContent = effortDisplay(selectedEffort);
  $("#effort-btn-sub").textContent = t("effort." + selectedEffort + ".hint");
}

const effortDD = makeDropdown({
  btn: $("#effort-btn"),
  menu: $("#effort-menu"),
  getOptions: () => efforts.map((v) => ({
    value: v,
    label: effortDisplay(v),
    sub: t("effort." + v + ".hint"),
  })),
  isSelected: (v) => v === selectedEffort,
  onPick: (v) => {
    selectedEffort = v;
    lsSet("ocr-effort", v);
    renderEffortButton();
  },
});

/* ---------- file picking ---------- */
const dz = $("#dropzone");
const fileInput = $("#file-input");

dz.addEventListener("click", () => fileInput.click());
dz.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
});
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag"); });
dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
dz.addEventListener("drop", (e) => {
  e.preventDefault(); dz.classList.remove("drag");
  addFiles([...e.dataTransfer.files]);
});
fileInput.addEventListener("change", () => { addFiles([...fileInput.files]); fileInput.value = ""; });
document.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/") || isPdf(f));
  if (files.length) addFiles(files);
});

function addFiles(files) {
  for (const f of files) {
    // Some formats (HEIC on Windows, JFIF from some apps) arrive with an empty
    // or odd MIME type — accept them and let the server validate by content.
    if (f.type && !f.type.startsWith("image/") && !isPdf(f)) continue;
    if (pickedFiles.some((p) => p.name === f.name && p.size === f.size)) continue;  // duplicate
    if (pickedFiles.length >= limits.max_files) {
      showError(t("err.toomany", { n: limits.max_files })); break;
    }
    if (f.size > limits.max_file_mb * 1024 * 1024) {
      showError(t("err.toobig", { name: f.name, mb: limits.max_file_mb })); continue;
    }
    pickedFiles.push(f);
  }
  renderPreviews();
  updateSubmit();
}

function renderPreviews() {
  const box = $("#previews");
  box.innerHTML = "";
  pickedFiles.forEach((f, i) => {
    const div = document.createElement("div");
    div.className = "preview";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(f);
    img.onload = () => URL.revokeObjectURL(img.src);
    img.onerror = () => {           // browser can't render this format (e.g. HEIC, PDF)
      const ph = document.createElement("div");
      ph.className = "preview-fallback";
      ph.textContent = isPdf(f) ? "📄" : "🖼️";
      img.replaceWith(ph);
    };
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "✕";
    btn.title = t("previews.remove");
    btn.addEventListener("click", () => { pickedFiles.splice(i, 1); renderPreviews(); updateSubmit(); });
    const name = document.createElement("span");
    name.className = "pname";
    name.textContent = f.name;
    div.append(img, btn, name);
    box.appendChild(div);
  });
  renderPreviewsBar();
}

function renderPreviewsBar() {
  const bar = $("#previews-bar");
  if (pickedFiles.length) {
    bar.classList.remove("hidden");
    $("#previews-count").textContent = imgCountLabel(pickedFiles.length);
  } else {
    bar.classList.add("hidden");
  }
}

$("#btn-clear-files").addEventListener("click", () => {
  pickedFiles = [];
  renderPreviews();
  updateSubmit();
});

function updateSubmit() {
  $("#btn-extract").disabled = !(pickedFiles.length && selectedModel);
}

function showError(msg) {
  const el = $("#submit-error");
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 6000);
}

/* ---------- submit ---------- */
$("#btn-extract").addEventListener("click", async () => {
  if (!pickedFiles.length || !selectedModel) return;
  const fd = new FormData();
  pickedFiles.forEach((f) => fd.append("files", f, f.name));
  fd.append("model", selectedModel);
  fd.append("effort", selectedEffort);

  $("#btn-extract").disabled = true;
  try {
    const res = await fetch("/api/jobs", { method: "POST", body: fd, headers: HDRS });
    if (!res.ok) throw new Error((await res.json()).detail || res.statusText);
    const job = await res.json();
    currentJobId = job.id;
    showProgressPanel();
    renderProgress(job);
    poll();
  } catch (e) {
    showError(t("err.upload", { msg: e.message }));
    updateSubmit();
  }
});

/* Ctrl+Enter submits from anywhere while the form is visible */
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    const btn = $("#btn-extract");
    if (!btn.disabled && !$("#panel-new").classList.contains("hidden")) btn.click();
  }
});

/* ---------- progress polling ---------- */
function showProgressPanel() {
  $("#panel-new").classList.add("hidden");
  $("#panel-results").classList.add("hidden");
  $("#panel-progress").classList.remove("hidden");
  $("#bar-overall").style.width = "0%";
  $("#progress-pct").textContent = "0%";
  $("#stage-text").textContent = "";
  $("#elapsed").classList.add("hidden");
  $("#live-text").textContent = "";
  $("#live-box").classList.add("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    if (!currentJobId) return;
    try {
      const res = await fetch(`/api/jobs/${currentJobId}`);
      if (res.status === 404) { abandonJob(t("err.joblost")); return; }
      if (!res.ok) throw new Error("transient");
      const j = await res.json();
      renderProgress(j);
      if (["done", "error", "cancelled"].includes(j.status)) {
        finishJob(j);
        return;
      }
    } catch { /* transient network error — keep polling */ }
    poll();
  }, 700);
}

function renderProgress(j) {
  const pct = Math.round((j.progress || 0) * 100);
  $("#bar-overall").style.width = pct + "%";
  $("#progress-pct").textContent = pct + "%";
  document.title = pct + "% · " + t("app.title");

  let stage = stageText(j.stage || "");
  if (j.status === "queued" && j.queue_position > 0) {
    stage = t("queue.msg", { n: j.queue_position });
  }
  $("#stage-text").textContent = stage;

  const el = $("#elapsed");
  if (j.status === "running" && j.duration_ms != null) {
    el.classList.remove("hidden");
    el.textContent = "⏱ " + fmtDur(j.duration_ms);
  } else {
    el.classList.add("hidden");
  }

  const sb = $("#stage-bar-row");
  if (j.stage_progress != null && j.status === "running") {
    sb.classList.remove("hidden");
    $("#bar-stage").style.width = Math.round(j.stage_progress * 100) + "%";
  } else {
    sb.classList.add("hidden");
  }

  if (j.partial_text) {
    $("#live-box").classList.remove("hidden");
    const pre = $("#live-text");
    pre.textContent = j.partial_text;
    pre.scrollTop = pre.scrollHeight;
  }
}

$("#btn-cancel").addEventListener("click", async () => {
  if (!currentJobId) return;
  await fetch(`/api/jobs/${currentJobId}`, { method: "DELETE", headers: HDRS }).catch(() => {});
});

/* ---------- results ---------- */
function finishJob(j) {
  clearTimeout(pollTimer);
  currentJobId = null;
  document.title = t("doc.title");
  $("#panel-progress").classList.add("hidden");
  if (j.status === "done") {
    renderResults(j);
    $("#panel-results").classList.remove("hidden");
  } else {
    $("#panel-new").classList.remove("hidden");
    updateSubmit();
    if (j.status === "error") showError(t("err.jobfail", { msg: j.error || "?" }));
  }
  loadHistory();
  loadModels();          // downloaded/loaded flags may have changed after this job
}

function abandonJob(msg) {
  clearTimeout(pollTimer);
  currentJobId = null;
  document.title = t("doc.title");
  $("#panel-progress").classList.add("hidden");
  $("#panel-new").classList.remove("hidden");
  updateSubmit();
  if (msg) showError(msg);
  loadHistory();
}

function buildResultItem({ thumbSrc, name, text, withDownload }) {
  const item = document.createElement("div");
  item.className = "result-item";
  if (thumbSrc) {
    const img = document.createElement("img");
    img.src = thumbSrc;
    img.alt = "";
    img.loading = "lazy";
    item.appendChild(img);
  } else {
    item.appendChild(document.createElement("div"));
  }
  const body = document.createElement("div");
  body.className = "result-body";
  const fname = document.createElement("div");
  fname.className = "fname";
  fname.textContent = name || "";                 // textContent: filenames are user input
  const ta = document.createElement("textarea");
  ta.className = "result-text";
  ta.dir = "auto";
  ta.spellcheck = false;
  ta.value = text || "";
  ta.placeholder = t("history.notext");
  const actions = document.createElement("div");
  actions.className = "result-actions";
  const copyBtn = ghostBtn("btn.copy");
  copyBtn.addEventListener("click", (e) => copyText(ta.value, e.target));
  actions.appendChild(copyBtn);
  if (withDownload) {
    const dlBtn = ghostBtn("btn.dl");
    dlBtn.addEventListener("click", () => downloadTxt(ta.value, name));
    actions.appendChild(dlBtn);
  }
  const count = document.createElement("span");
  count.className = "rcount";
  const updateCount = () => {
    const w = (ta.value.trim().match(/\S+/g) || []).length;
    count.textContent = t("results.count", { w, c: ta.value.length });
  };
  ta.addEventListener("input", updateCount);
  updateCount();
  count._update = updateCount;                    // refreshed on language switch
  actions.appendChild(count);
  body.append(fname, ta, actions);
  item.appendChild(body);
  return item;
}

function renderResults(j) {
  const list = $("#results-list");
  list.innerHTML = "";
  j.images.forEach((im, i) => {
    list.appendChild(buildResultItem({
      thumbSrc: `/files/${j.id}/${im.thumb || im.stored}`,
      name: im.original,
      text: j.results[i] ?? "",
      withDownload: true,
    }));
  });
}

function copyText(text, btn) {
  const done = () => {
    btn.classList.add("copied");
    const old = btn.textContent;
    btn.textContent = t("btn.copied");
    setTimeout(() => { btn.classList.remove("copied"); btn.textContent = old; }, 1500);
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => {});
  } else {                                        // http:// on LAN — no clipboard API
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch { /* ignore */ }
    ta.remove();
  }
}

function downloadTxt(text, name) {
  const blob = new Blob(["﻿" + text], { type: "text/plain;charset=utf-8" });  // BOM: Notepad/Excel-safe
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (name || "text").replace(/\.[^.]+$/, "") + ".txt";
  a.click();
  URL.revokeObjectURL(a.href);
}

function collectAllResults() {
  return [...document.querySelectorAll("#results-list .result-item")]
    .map((item) => {
      const name = item.querySelector(".fname").textContent;
      return `===== ${name} =====\n${item.querySelector(".result-text").value}`;
    })
    .join("\n\n");
}

$("#btn-copy-all").addEventListener("click", (e) => copyText(collectAllResults(), e.target));
$("#btn-dl-all").addEventListener("click", () => downloadTxt(collectAllResults(), "extracted-text"));

$("#btn-new-job").addEventListener("click", () => {
  pickedFiles = [];
  renderPreviews();
  currentJobId = null;
  document.title = t("doc.title");
  $("#panel-results").classList.add("hidden");
  $("#panel-new").classList.remove("hidden");
  updateSubmit();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

/* ---------- history ---------- */
async function loadHistory() {
  try {
    const data = await (await fetch("/api/history", { headers: HDRS })).json();
    lastHistory = data.jobs || [];
    historyLoaded = true;
    historyFailed = false;
    renderHistoryList();
    tryResume();
  } catch {
    historyFailed = true;
    renderHistoryList();
  }
}

function renderHistoryList() {
  const box = $("#history-list");
  box.innerHTML = "";
  const hint = (key) => {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = t(key);
    box.appendChild(p);
  };
  if (historyFailed) { hint("history.loadfail"); return; }
  if (!historyLoaded) { hint("history.loading"); return; }
  if (!lastHistory.length) { hint("history.empty"); return; }
  for (const job of lastHistory) box.appendChild(renderHistoryJob(job));
}

function renderHistoryJob(job) {
  const el = document.createElement("div");
  el.className = "hjob";

  const head = document.createElement("div");
  head.className = "hjob-head";
  const thumbs = document.createElement("div");
  thumbs.className = "thumbs";
  for (const im of job.images.slice(0, 4)) {
    if (!im.thumb) continue;
    const img = document.createElement("img");
    img.src = `/files/${job.id}/${im.thumb}`;
    img.alt = "";
    img.loading = "lazy";
    thumbs.appendChild(img);
  }
  head.appendChild(thumbs);
  head.appendChild(pill(modelDisplayName(job.model)));
  head.appendChild(pill(effortDisplay(job.effort)));
  head.appendChild(pill(imgCountLabel(job.images.length)));
  const st = document.createElement("span");
  st.className = "status-pill " + job.status;
  st.textContent = t("status." + job.status);
  head.appendChild(st);
  const when = document.createElement("span");
  when.className = "when";
  const w = fmtWhen(job.created_at);
  when.textContent = w.rel;
  when.title = w.abs;
  head.appendChild(when);
  if (job.duration_ms) {
    const dur = document.createElement("span");
    dur.className = "dur";
    dur.textContent = "⏱ " + fmtDur(job.duration_ms);
    head.appendChild(dur);
  }
  const del = document.createElement("button");
  del.type = "button";
  del.className = "hdel";
  del.title = t("history.delete");
  del.textContent = "🗑";
  head.appendChild(del);

  const body = document.createElement("div");
  body.className = "hjob-body";

  function fillBody() {
    if (body.dataset.filled) return;
    body.dataset.filled = "1";
    if (job.error) {
      const p = document.createElement("p");
      p.className = "error";
      p.textContent = job.error;
      body.appendChild(p);
    }
    for (const im of job.images) {
      body.appendChild(buildResultItem({
        thumbSrc: im.thumb ? `/files/${job.id}/${im.thumb}` : null,
        name: im.original,
        text: im.text || "",
        withDownload: true,
      }));
    }
    const reuse = ghostBtn("history.reuse");
    reuse.classList.add("reuse-btn");
    reuse.addEventListener("click", () => reuseImages(job, reuse));
    body.appendChild(reuse);
  }

  if (openJobs.has(job.id)) {
    el.classList.add("open");
    fillBody();
  }

  head.addEventListener("click", (e) => {
    if (e.target.closest(".hdel")) return;
    const open = el.classList.toggle("open");
    if (open) { openJobs.add(job.id); fillBody(); }
    else openJobs.delete(job.id);
  });

  let confirmTimer = null;
  del.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!del.classList.contains("confirm")) {     // first click: ask to confirm
      del.classList.add("confirm");
      del.textContent = t("history.confirm");
      confirmTimer = setTimeout(() => {
        del.classList.remove("confirm");
        del.textContent = "🗑";
      }, 3000);
      return;
    }
    clearTimeout(confirmTimer);
    await fetch(`/api/history/${job.id}`, { method: "DELETE", headers: HDRS }).catch(() => {});
    lastHistory = lastHistory.filter((x) => x.id !== job.id);
    openJobs.delete(job.id);
    el.remove();
    if (!lastHistory.length) renderHistoryList();
  });

  el.append(head, body);
  return el;
}

/* Pull a past job's stored images back into the picker to run them again
   (possibly with a different model or effort). */
async function reuseImages(job, btn) {
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = "…";
  const files = [];
  for (const im of job.images) {
    if (!im.stored) continue;
    try {
      const res = await fetch(`/files/${job.id}/${im.stored}`);
      if (!res.ok) continue;
      const blob = await res.blob();
      const type = blob.type && (blob.type.startsWith("image/") || blob.type === "application/pdf")
        ? blob.type : "";
      files.push(new File([blob], im.original || im.stored, { type }));
    } catch { /* skip missing files */ }
  }
  btn.disabled = false;
  btn.textContent = orig;
  $("#panel-results").classList.add("hidden");
  $("#panel-new").classList.remove("hidden");
  if (!files.length) {
    showError(t("history.reuse.fail"));
  } else {
    pickedFiles = [];
    addFiles(files);
  }
  updateSubmit();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* If the page was reloaded while a job was in flight, reattach to it. */
async function tryResume() {
  if (resumeChecked || currentJobId) return;
  resumeChecked = true;
  const active = lastHistory.find((j) => j.status === "running" || j.status === "queued");
  if (!active) return;
  try {
    const res = await fetch(`/api/jobs/${active.id}`);
    if (!res.ok) return;                          // predates a server restart
    const j = await res.json();
    if (!["queued", "running"].includes(j.status)) { loadHistory(); return; }
    currentJobId = active.id;
    showProgressPanel();
    renderProgress(j);
    poll();
  } catch { /* server unreachable — ignore */ }
}

$("#btn-refresh-history").addEventListener("click", loadHistory);

/* ---------- language ---------- */
function renderDzHint() {
  $("#dz-hint").textContent = t("dz.hint", { n: limits.max_files, mb: limits.max_file_mb });
}

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = t("doc.title");
  $("#btn-lang").textContent = lang === "ar" ? "🌐 English" : "🌐 العربية";
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  modelDD.close();
  effortDD.close();
  renderDzHint();
  renderHealth();
  renderModelButton();
  renderEffortButton();
  if (!$("#model-info").classList.contains("hidden")) renderModelInfo();
  renderPreviews();
  document.querySelectorAll(".rcount").forEach((c) => c._update && c._update());
  renderHistoryList();
}

$("#btn-lang").addEventListener("click", () => {
  lang = lang === "ar" ? "en" : "ar";
  lsSet("ocr-lang", lang);
  applyLang();
});

/* ---------- boot ---------- */
applyLang();
loadHealth();
loadModels().then(loadHistory);   // history tags need model names for display
setInterval(loadHealth, 30000);
