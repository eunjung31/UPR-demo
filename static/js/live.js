/**
 * live.js — Record a single word and immediately run UPR prediction.
 * Supports free text input or stepping through a word list.
 *
 * Requires: words.js, audio.js
 */
(function () {
  "use strict";

  const modelSelect = document.getElementById("model-select");
  const listSelect  = document.getElementById("list-select");
  const wordInput   = document.getElementById("word-input");
  const wordDisplay = document.getElementById("word-display");

  const recordBtn = document.getElementById("record-btn");
  const stopBtn   = document.getElementById("stop-btn");
  const resetBtn  = document.getElementById("reset-btn");
  const statusEl  = document.getElementById("status");

  const latestResult = document.getElementById("latest-result");
  const resG2P       = document.getElementById("res-g2p");
  const resPred      = document.getElementById("res-pred");
  const resAudio     = document.getElementById("res-audio");

  const historyWrap = document.getElementById("history-wrap");
  const historyBody = document.getElementById("history-body");

  let listWords   = [];   // words from chosen list, shuffled
  let listCursor  = 0;
  let mediaRecorder = null;
  let chunks      = [];
  let stream      = null;
  let history     = [];   // [{word, g2p, prediction, blobUrl}]

  // ---- word management ----
  function currentWord() {
    return (wordInput.value || "").trim().toLowerCase();
  }

  function syncDisplay() {
    const w = currentWord();
    wordDisplay.textContent = w || "(type a word above)";
    recordBtn.disabled = !w;
  }

  wordInput.addEventListener("input", () => {
    // typing overrides list stepping
    syncDisplay();
  });

  listSelect.addEventListener("change", () => {
    const key = listSelect.value;
    if (key && WORD_LISTS[key]) {
      listWords = shuffled(WORD_LISTS[key]);
      listCursor = 0;
      wordInput.value = listWords[0];
    } else {
      listWords = [];
      listCursor = 0;
      wordInput.value = "";
    }
    syncDisplay();
  });

  function advanceList() {
    if (!listWords.length) return;
    listCursor++;
    if (listCursor >= listWords.length) {
      // wrap around (or user can switch list)
      listCursor = 0;
    }
    wordInput.value = listWords[listCursor];
    syncDisplay();
  }

  // ---- recording ----
  recordBtn.addEventListener("click", async () => {
    if (!currentWord()) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      alert("Microphone access denied.");
      return;
    }
    chunks = [];
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
    mediaRecorder = new MediaRecorder(stream, { mimeType });
    mediaRecorder.ondataavailable = (e) => { if (e.data?.size > 0) chunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: mimeType });
      onRecordingDone(blob);
    };
    mediaRecorder.start(100);
    recordBtn.classList.add("hidden");
    stopBtn.classList.remove("hidden");
    statusEl.innerHTML = '<span class="recording-indicator"></span>Recording…';
  });

  stopBtn.addEventListener("click", () => {
    if (mediaRecorder?.state !== "inactive") mediaRecorder.stop();
    stopBtn.classList.add("hidden");
  });

  async function onRecordingDone(blob) {
    const word = currentWord();
    statusEl.textContent = "Converting to WAV…";

    let wavBuffer;
    try {
      wavBuffer = await blobToWav(blob);
    } catch (err) {
      statusEl.textContent = "";
      alert("WAV conversion failed: " + err.message);
      resetControls();
      return;
    }

    statusEl.textContent = "Running prediction…";
    const wavBlob  = new Blob([wavBuffer], { type: "audio/wav" });
    const fileName = `live-${word}.wav`;

    const fd = new FormData();
    fd.append("model", modelSelect.value);
    fd.append("files", wavBlob, fileName);
    fd.append(`word_${fileName}`, word);

    try {
      const resp = await fetch("/api/predict", { method: "POST", body: fd });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${await resp.text()}`);
      const data = await resp.json();
      const r = data.results[0] || {};

      // show latest
      resG2P.textContent  = r.g2p || "";
      resPred.textContent = r.prediction || r.error || "";
      const blobUrl = URL.createObjectURL(wavBlob);
      resAudio.src = blobUrl;
      latestResult.classList.remove("hidden");

      // add to history
      history.unshift({ word, g2p: r.g2p, prediction: r.prediction || r.error || "", blobUrl });
      renderHistory();

      statusEl.textContent = "Done.";

      // auto-advance to next word if using a list
      if (listWords.length) {
        advanceList();
      }
    } catch (err) {
      statusEl.textContent = "";
      alert("Prediction failed: " + err.message);
    }
    resetControls();
  }

  function resetControls() {
    recordBtn.classList.remove("hidden");
    stopBtn.classList.add("hidden");
    syncDisplay();
  }

  // ---- history table ----
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[c]));
  }

  function renderHistory() {
    if (!history.length) return;
    historyBody.innerHTML = "";
    history.forEach((h, i) => {
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td>${history.length - i}</td>` +
        `<td>${escapeHtml(h.word)}</td>` +
        `<td class="mono">${escapeHtml(h.g2p)}</td>` +
        `<td class="mono">${escapeHtml(h.prediction)}</td>` +
        `<td>${h.blobUrl ? `<audio controls src="${h.blobUrl}"></audio>` : ""}</td>`;
      historyBody.appendChild(tr);
    });
    historyWrap.classList.remove("hidden");
  }

  // ---- reset ----
  resetBtn.addEventListener("click", () => {
    // revoke all blob URLs
    for (const h of history) {
      if (h.blobUrl) URL.revokeObjectURL(h.blobUrl);
    }
    history = [];

    // clear history table
    historyBody.innerHTML = "";
    historyWrap.classList.add("hidden");

    // clear latest result
    if (resAudio.src.startsWith("blob:")) URL.revokeObjectURL(resAudio.src);
    resAudio.src = "";
    resG2P.textContent = "";
    resPred.textContent = "";
    latestResult.classList.add("hidden");

    // reset word list cursor
    if (listWords.length) {
      listWords = shuffled(WORD_LISTS[listSelect.value] || []);
      listCursor = 0;
      if (listWords.length) wordInput.value = listWords[0];
    } else {
      wordInput.value = "";
    }

    statusEl.textContent = "";
    resetControls();
  });

  // ---- init ----
  syncDisplay();
})();
