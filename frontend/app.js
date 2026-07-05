/* Arabic OCR Studio — frontend logic (vanilla JS, no build step) */
"use strict";

const $ = (sel) => document.querySelector(sel);

/* ---------- anonymous client identity (for history, no sign-in) ---------- */
let clientId = localStorage.getItem("ocr-client-id");
if (!clientId) {
  clientId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).replace(/[^A-Za-z0-9-]/g, "");
  localStorage.setItem("ocr-client-id", clientId);
}
const HDRS = { "X-Client-Id": clientId };

/* ---------- state ---------- */
let pickedFiles = [];        // File[]
let selectedModel = null;
let currentJobId = null;
let pollTimer = null;

/* ---------- health badges ---------- */
async function loadHealth() {
  try {
    const h = await (await fetch("/api/health")).json();
    $("#health-badges").innerHTML = `
      <span class="badge ${h.gpu ? "ok" : "warn"}">${h.gpu ? "⚡ " + h.gpu : "CPU mode"}</span>
      <span class="badge ${h.db === "mssql" ? "ok" : "warn"}">🗄 ${h.db === "mssql" ? "SQL Server" : "SQLite"}</span>`;
  } catch { /* server not ready yet */ }
}

/* ---------- models ---------- */
async function loadModels() {
  const data = await (await fetch("/api/models")).json();
  const box = $("#model-list");
  box.innerHTML = "";
  for (const m of data.models) {
    const el = document.createElement("div");
    el.className = "model";
    el.dataset.id = m.id;
    el.innerHTML = `
      <h3>${m.name} <span class="mar">${m.name_ar}</span></h3>
      <p>${m.description}</p>
      <div class="meta">
        ${m.tags.map((t) => `<span class="tag">${t}</span>`).join("")}
        <span class="tag">${m.size_note}</span>
        <span class="tag ${m.downloaded ? "dl" : "notdl"}">
          ${m.downloaded ? "✓ on this computer" : "⬇ downloads on first use"}</span>
      </div>`;
    el.addEventListener("click", () => {
      selectedModel = m.id;
      box.querySelectorAll(".model").forEach((x) => x.classList.remove("selected"));
      el.classList.add("selected");
      updateSubmit();
    });
    box.appendChild(el);
  }
  // preselect the first model
  const first = box.querySelector(".model");
  if (first && !selectedModel) first.click();
}

/* ---------- file picking ---------- */
const dz = $("#dropzone");
const fileInput = $("#file-input");

dz.addEventListener("click", () => fileInput.click());
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag"); });
dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
dz.addEventListener("drop", (e) => {
  e.preventDefault(); dz.classList.remove("drag");
  addFiles([...e.dataTransfer.files]);
});
fileInput.addEventListener("change", () => { addFiles([...fileInput.files]); fileInput.value = ""; });
document.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
  if (files.length) addFiles(files);
});

function addFiles(files) {
  for (const f of files) {
    // Some formats (HEIC on Windows, JFIF from some apps) arrive with an empty
    // or odd MIME type — accept them and let the server validate by content.
    if (f.type && !f.type.startsWith("image/")) continue;
    if (pickedFiles.length >= 10) { showError("Maximum 10 images per job."); break; }
    if (f.size > 15 * 1024 * 1024) { showError(`"${f.name}" is over 15 MB — skipped.`); continue; }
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
    img.onerror = () => {           // browser can't render this format (e.g. HEIC)
      const ph = document.createElement("div");
      ph.className = "preview-fallback";
      ph.textContent = "🖼️";
      img.replaceWith(ph);
    };
    const btn = document.createElement("button");
    btn.textContent = "✕";
    btn.title = "Remove";
    btn.addEventListener("click", () => { pickedFiles.splice(i, 1); renderPreviews(); updateSubmit(); });
    const name = document.createElement("span");
    name.className = "pname";
    name.textContent = f.name;
    div.append(img, btn, name);
    box.appendChild(div);
  });
}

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
  const fd = new FormData();
  pickedFiles.forEach((f) => fd.append("files", f, f.name));
  fd.append("model", selectedModel);
  fd.append("effort", document.querySelector("input[name=effort]:checked").value);

  $("#btn-extract").disabled = true;
  try {
    const res = await fetch("/api/jobs", { method: "POST", body: fd, headers: HDRS });
    if (!res.ok) throw new Error((await res.json()).detail || res.statusText);
    const job = await res.json();
    currentJobId = job.id;
    showProgressPanel();
    poll();
  } catch (e) {
    showError("Upload failed: " + e.message);
    updateSubmit();
  }
});

/* ---------- progress polling ---------- */
function showProgressPanel() {
  $("#panel-new").classList.add("hidden");
  $("#panel-results").classList.add("hidden");
  $("#panel-progress").classList.remove("hidden");
  $("#bar-overall").style.width = "0%";
  $("#live-text").textContent = "";
  $("#live-box").classList.add("hidden");
}

function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/jobs/${currentJobId}`);
      if (!res.ok) throw new Error("job lost");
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

  let stage = j.stage || "";
  if (j.status === "queued" && j.queue_position > 0) {
    stage = `Waiting — ${j.queue_position} job(s) ahead in the queue… · في الانتظار`;
  }
  $("#stage-text").textContent = stage;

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
  $("#panel-progress").classList.add("hidden");
  if (j.status === "done") {
    renderResults(j);
    $("#panel-results").classList.remove("hidden");
  } else {
    $("#panel-new").classList.remove("hidden");
    updateSubmit();
    if (j.status === "error") showError("Job failed: " + (j.error || "unknown error"));
  }
  loadHistory();
}

function renderResults(j) {
  const list = $("#results-list");
  list.innerHTML = "";
  j.images.forEach((im, i) => {
    const text = j.results[i] ?? "";
    const item = document.createElement("div");
    item.className = "result-item";
    item.innerHTML = `
      <img src="/files/${j.id}/${im.thumb || im.stored}" alt="">
      <div class="result-body">
        <div class="fname">${im.original}</div>
        <textarea class="result-text" dir="auto" spellcheck="false"></textarea>
        <div class="result-actions">
          <button class="ghost act-copy">⧉ Copy — نسخ</button>
          <button class="ghost act-dl">⬇ Download .txt</button>
        </div>
      </div>`;
    item.querySelector(".result-text").value = text;
    item.querySelector(".act-copy").addEventListener("click", (e) =>
      copyText(item.querySelector(".result-text").value, e.target));
    item.querySelector(".act-dl").addEventListener("click", () =>
      downloadTxt(item.querySelector(".result-text").value, im.original));
    list.appendChild(item);
  });
}

function copyText(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    btn.classList.add("copied");
    const old = btn.textContent;
    btn.textContent = "✓ Copied";
    setTimeout(() => { btn.classList.remove("copied"); btn.textContent = old; }, 1500);
  });
}

function downloadTxt(text, name) {
  const blob = new Blob(["﻿" + text], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (name || "text").replace(/\.[^.]+$/, "") + ".txt";
  a.click();
  URL.revokeObjectURL(a.href);
}

$("#btn-copy-all").addEventListener("click", (e) => {
  const all = [...document.querySelectorAll("#results-list .result-text")]
    .map((t) => t.value).join("\n\n---\n\n");
  copyText(all, e.target);
});

$("#btn-new-job").addEventListener("click", () => {
  pickedFiles = [];
  renderPreviews();
  currentJobId = null;
  $("#panel-results").classList.add("hidden");
  $("#panel-new").classList.remove("hidden");
  updateSubmit();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

/* ---------- history ---------- */
async function loadHistory() {
  try {
    const data = await (await fetch("/api/history", { headers: HDRS })).json();
    const box = $("#history-list");
    if (!data.jobs.length) {
      box.innerHTML = `<p class="hint">No extractions yet — لا يوجد سجل بعد</p>`;
      return;
    }
    box.innerHTML = "";
    for (const job of data.jobs) box.appendChild(renderHistoryJob(job));
  } catch {
    $("#history-list").innerHTML = `<p class="hint">Could not load history.</p>`;
  }
}

function renderHistoryJob(job) {
  const el = document.createElement("div");
  el.className = "hjob";
  const when = job.created_at ? job.created_at.replace("T", " ").slice(0, 16) + " UTC" : "";
  const thumbs = job.images.slice(0, 4)
    .map((im) => im.thumb ? `<img src="/files/${job.id}/${im.thumb}" alt="">` : "").join("");
  el.innerHTML = `
    <div class="hjob-head">
      <div class="thumbs">${thumbs}</div>
      <span class="tag">${job.model}</span>
      <span class="tag">${job.effort}</span>
      <span class="status-pill ${job.status}">${job.status}</span>
      <span class="when">${when}</span>
      <button class="hdel" title="Delete">🗑</button>
    </div>
    <div class="hjob-body"></div>`;

  el.querySelector(".hjob-head").addEventListener("click", (e) => {
    if (e.target.classList.contains("hdel")) return;
    el.classList.toggle("open");
    const body = el.querySelector(".hjob-body");
    if (el.classList.contains("open") && !body.dataset.filled) {
      body.dataset.filled = "1";
      for (const im of job.images) {
        const d = document.createElement("div");
        d.className = "result-item";
        d.innerHTML = `
          ${im.thumb ? `<img src="/files/${job.id}/${im.thumb}" alt="">` : "<div></div>"}
          <div class="result-body">
            <div class="fname">${im.original}</div>
            <textarea class="result-text" dir="auto" spellcheck="false"></textarea>
            <div class="result-actions"><button class="ghost act-copy">⧉ Copy — نسخ</button></div>
          </div>`;
        d.querySelector(".result-text").value = im.text || "(no text)";
        d.querySelector(".act-copy").addEventListener("click", (ev) =>
          copyText(d.querySelector(".result-text").value, ev.target));
        body.appendChild(d);
      }
      if (job.error) {
        const p = document.createElement("p");
        p.className = "error";
        p.textContent = job.error;
        body.prepend(p);
      }
    }
  });

  el.querySelector(".hdel").addEventListener("click", async () => {
    await fetch(`/api/history/${job.id}`, { method: "DELETE", headers: HDRS }).catch(() => {});
    el.remove();
  });
  return el;
}

$("#btn-refresh-history").addEventListener("click", loadHistory);

/* ---------- boot ---------- */
loadHealth();
loadModels();
loadHistory();
setInterval(loadHealth, 30000);
