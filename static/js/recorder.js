/**
 * recorder.js — UPR-demo recording mode.
 *
 * Each session = one list (A/B/C), 33 words, presented in a random order.
 * Lists auto-advance per speaker via localStorage key "upr_list_{speakerId}"
 * holding the index into LIST_ORDER of the NEXT list to record.
 *
 * Folder layout (via File System Access API; falls back to Downloads):
 *   {root}/{speaker_id}/list{X}/{speaker_id}-{word}.wav
 *
 * Requires: words.js, audio.js
 */
(function () {
  "use strict";

  const HAS_FSA = typeof window.showDirectoryPicker === "function";
  const STORAGE_KEY = (spk) => `upr_list_${spk}`;

  function getNextListIdx(spk) {
    return parseInt(localStorage.getItem(STORAGE_KEY(spk)) || "0", 10);
  }
  function advanceList(spk, idx) {
    const next = idx + 1;
    if (next >= LIST_ORDER.length) {
      localStorage.removeItem(STORAGE_KEY(spk));
    } else {
      localStorage.setItem(STORAGE_KEY(spk), String(next));
    }
  }

  // ----- DOM -----
  const setupSection   = document.getElementById("setup-section");
  const startBtn       = document.getElementById("start-btn");
  const speakerIdInput = document.getElementById("speaker-id");
  const listInfo       = document.getElementById("list-info");
  const setupError     = document.getElementById("setup-error");

  const recordingSection = document.getElementById("recording-section");
  const sessionIdLabel   = document.getElementById("session-id-label");
  const wordIndexEl      = document.getElementById("word-index");
  const wordTotalEl      = document.getElementById("word-total");
  const wordDisplay      = document.getElementById("word-display");
  const saveFolderNote   = document.getElementById("save-folder-note");

  const recordBtn     = document.getElementById("record-btn");
  const stopBtn       = document.getElementById("stop-btn");
  const reviewSection = document.getElementById("review-section");
  const previewAudio  = document.getElementById("preview-audio");
  const rerecordBtn   = document.getElementById("rerecord-btn");
  const uploadBtn     = document.getElementById("upload-btn");
  const uploadStatus  = document.getElementById("upload-status");

  const doneSection    = document.getElementById("done-section");
  const doneTitle      = document.getElementById("done-title");
  const doneDetail     = document.getElementById("done-detail");
  const doneFolderEl   = document.getElementById("done-folder");
  const nextSessionBtn = document.getElementById("next-session-btn");

  const sessionModelSelect  = document.getElementById("session-model-select");
  const sessionPredictBtn   = document.getElementById("session-predict-btn");
  const sessionPredictStat  = document.getElementById("session-predict-status");
  const sessionResultsWrap  = document.getElementById("session-results-wrap");
  const sessionResultsBody  = document.getElementById("session-results-body");

  // [{filename, word, wavBuffer}] accumulated during the session, used by the
  // "Run UPR on this session" button on the done screen.
  let sessionFiles = [];

  // ----- State -----
  let speakerId   = "";
  let safeSpeaker = "";
  let listIdx     = 0;
  let listName    = "A";
  let sessionId   = "";
  let words       = [];
  let currentIdx  = 0;
  let audioBlob   = null;
  let mimeType    = "audio/webm";
  let mediaRecorder = null;
  let chunks      = [];
  let stream      = null;
  let saveDirHandle  = null;
  let rootFolderName = "";

  // ----- Helpers -----
  const showError = (el, m) => { el.textContent = m; el.classList.remove("hidden"); };
  const hideError = (el)    => el.classList.add("hidden");
  const sanitize  = (s)     => String(s).replace(/[^a-zA-Z0-9_\-]/g, "");

  function updateListHint() {
    const safe = sanitize(speakerIdInput.value.trim());
    if (!safe) { listInfo.classList.add("hidden"); return; }
    const idx = getNextListIdx(safe);
    listInfo.textContent = idx >= LIST_ORDER.length
      ? `All 3 lists complete for this speaker.`
      : `Next: List ${LIST_ORDER[idx]} (${idx + 1} of ${LIST_ORDER.length})`;
    listInfo.classList.remove("hidden");
  }
  speakerIdInput.addEventListener("input", updateListHint);

  function setIdle() {
    recordBtn.classList.remove("hidden");
    stopBtn.classList.add("hidden");
    reviewSection.classList.add("hidden");
    uploadStatus.textContent = "";
    audioBlob = null;
    if (previewAudio.src.startsWith("blob:")) URL.revokeObjectURL(previewAudio.src);
    previewAudio.src = "";
  }

  function showWord(i) {
    wordIndexEl.textContent = i + 1;
    wordDisplay.textContent = words[i];
    setIdle();
  }

  async function saveLocalFSA(fileName, buf) {
    const fh = await saveDirHandle.getFileHandle(fileName, { create: true });
    const wr = await fh.createWritable();
    await wr.write(buf);
    await wr.close();
  }
  function downloadFallback(fileName, buf) {
    const blob = new Blob([buf], { type: "audio/wav" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
  }

  // ----- Start session -----
  startBtn.addEventListener("click", async () => {
    speakerId   = speakerIdInput.value.trim();
    safeSpeaker = sanitize(speakerId);
    if (!safeSpeaker) {
      showError(setupError, "Speaker ID required (letters, digits, - or _).");
      return;
    }
    hideError(setupError);

    listIdx = getNextListIdx(safeSpeaker);
    if (listIdx >= LIST_ORDER.length) {
      showError(setupError, `All 3 lists for "${safeSpeaker}" are already complete.`);
      return;
    }
    listName = LIST_ORDER[listIdx];
    words   = shuffled(WORD_LISTS[listName]);

    let rootHandle = null;
    rootFolderName = "";
    saveDirHandle  = null;

    if (HAS_FSA) {
      try {
        rootHandle = await window.showDirectoryPicker({ mode: "readwrite" });
        rootFolderName = rootHandle.name;
      } catch (e) {
        if (e.name === "AbortError") return;
        showError(setupError, "Could not open folder: " + e.message); return;
      }
      try {
        const spkDir = await rootHandle.getDirectoryHandle(safeSpeaker, { create: true });
        saveDirHandle = await spkDir.getDirectoryHandle(`list${listName}`, { create: true });
      } catch (e) {
        showError(setupError, "Could not create session folder: " + e.message); return;
      }
    }

    sessionId = `${safeSpeaker}/list${listName}`;
    wordTotalEl.textContent = words.length;
    setupSection.classList.add("hidden");
    recordingSection.classList.remove("hidden");
    sessionIdLabel.textContent =
      `${safeSpeaker} · List ${listName} (${listIdx + 1}/${LIST_ORDER.length})`;
    saveFolderNote.textContent = HAS_FSA && saveDirHandle
      ? `Saving to: ${rootFolderName}/${sessionId}/`
      : "Files will be downloaded to your Downloads folder.";

    currentIdx = 0;
    showWord(0);
  });

  // ----- Record -----
  recordBtn.addEventListener("click", async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      alert("Microphone access denied."); return;
    }
    chunks = [];
    mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
    mediaRecorder = new MediaRecorder(stream, { mimeType });
    mediaRecorder.ondataavailable = (e) => { if (e.data?.size > 0) chunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      audioBlob = new Blob(chunks, { type: mimeType });
      previewAudio.src = URL.createObjectURL(audioBlob);
      reviewSection.classList.remove("hidden");
      recordBtn.classList.add("hidden");
      stopBtn.classList.add("hidden");
    };
    mediaRecorder.start(100);
    recordBtn.classList.add("hidden");
    stopBtn.classList.remove("hidden");
  });

  stopBtn.addEventListener("click", () => {
    if (mediaRecorder?.state !== "inactive") mediaRecorder.stop();
  });

  rerecordBtn.addEventListener("click", setIdle);

  // ----- Save & Next -----
  uploadBtn.addEventListener("click", async () => {
    if (!audioBlob) return;
    uploadBtn.disabled = rerecordBtn.disabled = true;
    uploadStatus.textContent = "Converting to WAV…";

    const word     = words[currentIdx];
    const fileName = `${safeSpeaker}-${word}.wav`;

    try {
      const wavBuffer = await blobToWav(audioBlob);
      uploadStatus.textContent = "Saving…";
      if (HAS_FSA && saveDirHandle) {
        await saveLocalFSA(fileName, wavBuffer);
        uploadStatus.textContent = `Saved: ${fileName}`;
      } else {
        downloadFallback(fileName, wavBuffer);
        uploadStatus.textContent = `Downloaded: ${fileName}`;
      }
      // Buffer for "Run UPR on this session"
      sessionFiles.push({
        filename: fileName,
        word,
        wavBlob: new Blob([wavBuffer], { type: "audio/wav" }),
      });
      setTimeout(() => {
        currentIdx++;
        if (currentIdx >= words.length) finishSession();
        else showWord(currentIdx);
      }, 600);
    } catch (err) {
      uploadStatus.textContent = "";
      alert("Error saving WAV: " + err.message);
    } finally {
      uploadBtn.disabled = rerecordBtn.disabled = false;
    }
  });

  function finishSession() {
    advanceList(safeSpeaker, listIdx);
    const nextIdx = listIdx + 1;
    const allDone = nextIdx >= LIST_ORDER.length;

    recordingSection.classList.add("hidden");
    doneSection.classList.remove("hidden");
    doneFolderEl.textContent = HAS_FSA && saveDirHandle
      ? `${rootFolderName}/${sessionId}/`
      : "your Downloads folder";

    if (allDone) {
      doneTitle.textContent  = "All lists complete!";
      doneDetail.textContent = `All 3 lists (A, B, C) for "${safeSpeaker}" are done.`;
      nextSessionBtn.classList.add("hidden");
    } else {
      doneTitle.textContent  = `List ${listName} complete — take a rest!`;
      doneDetail.textContent =
        `When you're ready, click below to start List ${LIST_ORDER[nextIdx]}.`;
      nextSessionBtn.classList.remove("hidden");
    }
  }

  // ----- Run UPR on the just-recorded session -----
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    }[c]));
  }

  function renderSessionResults(results) {
    sessionResultsBody.innerHTML = "";
    const blobByName = new Map(sessionFiles.map(f => [f.filename, f.wavBlob]));
    for (const r of results) {
      const blob = blobByName.get(r.filename);
      const url  = blob ? URL.createObjectURL(blob) : "";
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td>${escapeHtml(r.filename)}</td>` +
        `<td>${escapeHtml(r.word)}</td>` +
        `<td style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:0.85rem;">${escapeHtml(r.g2p)}</td>` +
        `<td style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:0.85rem;">${escapeHtml(r.prediction || r.error || "")}</td>` +
        `<td>${url ? `<audio controls src="${url}" style="width:220px;"></audio>` : ""}</td>`;
      sessionResultsBody.appendChild(tr);
    }
    sessionResultsWrap.classList.remove("hidden");
  }

  sessionPredictBtn.addEventListener("click", async () => {
    if (!sessionFiles.length) {
      sessionPredictStat.textContent = "No recordings buffered for this session.";
      return;
    }
    sessionPredictBtn.disabled = true;
    sessionPredictStat.textContent =
      `Uploading ${sessionFiles.length} file(s) to the server…`;

    const fd = new FormData();
    fd.append("model", sessionModelSelect.value);
    for (const f of sessionFiles) {
      fd.append("files", f.wavBlob, f.filename);
      // Tell server the authoritative word (don't rely on filename parsing).
      fd.append(`word_${f.filename}`, f.word);
    }

    try {
      const resp = await fetch("/api/predict", { method: "POST", body: fd });
      if (!resp.ok) {
        const t = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${t}`);
      }
      const data = await resp.json();
      sessionPredictStat.textContent = `Done. ${data.results.length} result(s).`;
      renderSessionResults(data.results);
    } catch (err) {
      sessionPredictStat.textContent = "";
      alert("Prediction failed: " + err.message);
    } finally {
      sessionPredictBtn.disabled = false;
    }
  });
})();
