/**
 * predictor.js — Upload .wav files (or pick a folder), POST to /api/predict,
 * render a results table with filename / word / G2P / prediction / playback.
 */
(function () {
  "use strict";

  const modelSelect  = document.getElementById("model-select");
  const fileInput    = document.getElementById("file-input");
  const folderInput  = document.getElementById("folder-input");
  const fileCount    = document.getElementById("file-count");
  const runBtn       = document.getElementById("run-btn");
  const runStatus    = document.getElementById("run-status");
  const resultsWrap  = document.getElementById("results-wrap");
  const resultsTable = document.getElementById("results-table");
  const resultsBody  = document.getElementById("results-body");
  const submodeInputs = document.querySelectorAll('input[name="submode"]');
  const refOnlyHint   = document.querySelector(".ref-only-hint");
  const refFreeHint   = document.querySelector(".ref-free-hint");

  function currentMode() {
    for (const el of submodeInputs) if (el.checked) return el.value;
    return "reference";
  }

  function syncModeUI() {
    const m = currentMode();
    resultsTable.classList.toggle("ref-free", m === "reference-free");
    if (refOnlyHint) refOnlyHint.classList.toggle("hidden", m !== "reference");
    if (refFreeHint) refFreeHint.classList.toggle("hidden", m !== "reference-free");
  }
  submodeInputs.forEach((el) => el.addEventListener("change", syncModeUI));
  syncModeUI();

  let selectedFiles = [];

  function isWav(f) { return /\.wav$/i.test(f.name); }

  function onFiles(list) {
    selectedFiles = Array.from(list).filter(isWav);
    fileCount.textContent = selectedFiles.length
      ? `${selectedFiles.length} .wav file(s) selected.`
      : "No .wav files found.";
    runBtn.disabled = selectedFiles.length === 0;
  }

  fileInput.addEventListener("change",   (e) => onFiles(e.target.files));
  folderInput.addEventListener("change", (e) => onFiles(e.target.files));

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[c]));
  }

  function renderResults(results, fileMap) {
    resultsBody.innerHTML = "";
    for (const r of results) {
      const tr = document.createElement("tr");
      const audioUrl = fileMap.get(r.filename);
      tr.innerHTML =
        `<td>${escapeHtml(r.filename)}</td>` +
        `<td class="ref-only">${escapeHtml(r.word)}</td>` +
        `<td class="mono ref-only">${escapeHtml(r.g2p)}</td>` +
        `<td class="mono">${escapeHtml(r.prediction || r.error || "")}</td>` +
        `<td>${audioUrl ? `<audio controls src="${audioUrl}"></audio>` : ""}</td>`;
      resultsBody.appendChild(tr);
    }
    resultsWrap.classList.remove("hidden");
  }

  runBtn.addEventListener("click", async () => {
    if (!selectedFiles.length) return;
    runBtn.disabled = true;
    runStatus.textContent = `Uploading ${selectedFiles.length} file(s)…`;

    // Build local playback URL map before upload (browser-side blob URLs).
    const fileMap = new Map();
    for (const f of selectedFiles) fileMap.set(f.name, URL.createObjectURL(f));

    const fd = new FormData();
    fd.append("model", modelSelect.value);
    fd.append("mode",  currentMode());
    for (const f of selectedFiles) fd.append("files", f, f.name);

    try {
      const resp = await fetch("/api/predict", { method: "POST", body: fd });
      if (!resp.ok) {
        const t = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${t}`);
      }
      const data = await resp.json();
      runStatus.textContent = `Done. ${data.results.length} result(s).`;
      renderResults(data.results, fileMap);
    } catch (err) {
      runStatus.textContent = "";
      alert("Prediction failed: " + err.message);
    } finally {
      runBtn.disabled = false;
    }
  });
})();
