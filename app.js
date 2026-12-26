(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const drop = $("drop"), fileInput = $("fileInput"), batchBtn = $("batchBtn"),
        batchInput = $("batchInput"), batchInfo = $("batchInfo"),
        outputFolderBtn = $("outputFolderBtn"), outputFolderInfo = $("outputFolderInfo"),
        batchExportBtn = $("batchExportBtn"), colorInput = $("color"),
        hexInput = $("hex"), aspect = $("aspect"), orientation = $("orientation"),
        customDims = $("customDims"), cw = $("cw"), ch = $("ch"),
        sizeSection = $("sizeSection"), size = $("size"), sizePx = $("sizePx"),
        buffer = $("buffer"), bufferVal = $("bufferVal"),
        format = $("format"), exportBtn = $("exportBtn"), statusEl = $("status"),
        empty = $("empty"), previewWrap = $("previewWrap"),
        canvas = $("preview"), previewInfo = $("previewInfo"),
        swatches = $("swatches");

  const MIN_BUFFER = 5, MAX_BUFFER = 30, MAX_DIM = 20000, MIN_LONG_EDGE = 16;
  const ASPECTS = { "1:1": [1, 1], "6:7": [6, 7], "16:9": [16, 9] };
  let currentFile = null;
  let bitmap = null;
  let batchFiles = [];
  let outputFolder = null;

  const SWATCHES = ["#FFFFFF", "#F4F1EA", "#9AA0A8", "#2B2F36", "#111111", "#D9A441"];
  for (const c of SWATCHES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.style.background = c;
    b.title = c;
    b.addEventListener("click", () => setColor(c));
    swatches.appendChild(b);
  }

  function setStatus(msg, isError) {
    statusEl.textContent = msg;
    statusEl.classList.toggle("error", !!isError);
  }

  function setColor(hex6) {
    colorInput.value = hex6;
    hexInput.value = hex6.toUpperCase();
    render();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  async function loadBitmap(file) {
    if (window.createImageBitmap) {
      try {
        return await createImageBitmap(file, { imageOrientation: "from-image" });
      } catch (_) { /* fall through to <img> */ }
    }
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("unsupported image format"));
      img.src = url;
    });
  }

  const srcW = () => (bitmap.naturalWidth || bitmap.width);
  const srcH = () => (bitmap.naturalHeight || bitmap.height);

  async function loadFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setStatus("That does not look like an image file.", true);
      return;
    }
    try {
      const bmp = await loadBitmap(file);
      bitmap = bmp;
      currentFile = file;
      drop.classList.add("has-photo");
      drop.innerHTML = "<strong>" + escapeHtml(file.name) + "</strong><br>" +
        srcW() + " \u00d7 " + srcH() + " px \u2014 click to replace";
      empty.classList.add("hidden");
      previewWrap.classList.add("on");
      setStatus("");
      render();
    } catch (err) {
      setStatus("Could not read that image: " + err.message, true);
    }
  }

  function clampBuffer(v) {
    const n = parseFloat(v);
    const val = isNaN(n) ? MIN_BUFFER : n;
    return Math.min(Math.max(val, MIN_BUFFER), MAX_BUFFER);
  }

  function longEdgePx(width, height) {
    if (size.value === "native") return Math.max(width, height);
    if (size.value === "custom") {
      const v = Math.round(parseFloat(sizePx.value));
      if (!v || v < MIN_LONG_EDGE) return null;
      return v;
    }
    return parseInt(size.value, 10);
  }

  function outputDims(width = srcW(), height = srcH()) {
    if (aspect.value === "custom") {
      const w = Math.round(parseFloat(cw.value));
      const h = Math.round(parseFloat(ch.value));
      if (!w || !h || w < 1 || h < 1) return null;
      return [Math.min(w, MAX_DIM), Math.min(h, MAX_DIM)];
    }
    let L = longEdgePx(width, height);
    if (!L) return null;
    L = Math.min(L, MAX_DIM);
    if (aspect.value === "photo") {
      if (width >= height) return [L, Math.max(1, Math.round(L * height / width))];
      return [Math.max(1, Math.round(L * width / height)), L];
    }
    if (aspect.value === "1:1") return [L, L];
    const parts = ASPECTS[aspect.value];
    const factor = Math.min(parts[0], parts[1]) / Math.max(parts[0], parts[1]);
    const portrait = orientation.value === "portrait" ||
                     (orientation.value === "auto" && height > width);
    const short = Math.max(1, Math.round(L * factor));
    return portrait ? [short, L] : [L, short];
  }

  function layout(W, H, bufPct) {
    const capW = Math.max(1, W - 2 * Math.ceil(bufPct / 100 * W));
    const capH = Math.max(1, H - 2 * Math.ceil(bufPct / 100 * H));
    const scale = Math.min(capW / srcW(), capH / srcH());
    return {
      nw: Math.max(1, Math.floor(srcW() * scale)),
      nh: Math.max(1, Math.floor(srcH() * scale))
    };
  }

  function render() {
    if (!bitmap) return;
    const bufPct = clampBuffer(buffer.value);
    bufferVal.textContent = (bufPct % 1 ? bufPct.toFixed(1) : bufPct.toFixed(0)) + "%";
    const dims = outputDims();

    if (!dims) {
      previewInfo.textContent = "Enter the missing background dimensions.";
      exportBtn.disabled = true;
      canvas.style.display = "none";
      return;
    }
    const W = dims[0], H = dims[1];
    const lyt = layout(W, H, bufPct);
    const nw = lyt.nw, nh = lyt.nh;

    const maxW = Math.max(140, window.innerWidth - 340 - 96);
    const maxH = Math.max(140, window.innerHeight - 190);
    const fit = Math.min(maxW / W, maxH / H);
    const pw = Math.max(1, Math.round(W * fit));
    const ph = Math.max(1, Math.round(H * fit));

    canvas.width = pw;
    canvas.height = ph;
    canvas.style.display = "";
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = colorInput.value;
    ctx.fillRect(0, 0, pw, ph);
    const drawW = nw * fit, drawH = nh * fit;
    ctx.drawImage(bitmap, (pw - drawW) / 2, (ph - drawH) / 2, drawW, drawH);

    const hPct = ((W - nw) / 2 / W * 100);
    const vPct = ((H - nh) / 2 / H * 100);
    previewInfo.textContent =
      W + " \u00d7 " + H + " background \u00b7 photo scaled to " + nw + " \u00d7 " + nh +
      " \u00b7 margins " + hPct.toFixed(1) + "% left/right, " + vPct.toFixed(1) + "% top/bottom";
    exportBtn.disabled = false;
  }

  function buildFilename(file, W, H) {
    const stem = file.name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_") || "photo";
    const ext = format.value === "jpeg" ? ".jpg" : ".png";
    return stem + "_bg_" + W + "x" + H + ext;
  }

  async function exportCopy() {
    if (!currentFile || !bitmap) return;
    const dims = outputDims();
    if (!dims) { setStatus("Enter the missing background dimensions.", true); return; }
    const bufPct = clampBuffer(buffer.value);
    exportBtn.disabled = true;
    exportBtn.textContent = "Exporting\u2026";
    setStatus("");
    try {
      const fd = new FormData();
      fd.append("image", currentFile, currentFile.name);
      fd.append("color", colorInput.value);
      fd.append("width", dims[0]);
      fd.append("height", dims[1]);
      fd.append("buffer", bufPct);
      fd.append("format", format.value);
      const res = await fetch("/api/export", { method: "POST", body: fd });
      if (!res.ok) {
        const info = await res.json().catch(() => ({}));
        throw new Error(info.error || "Export failed (HTTP " + res.status + ")");
      }
      const blob = await res.blob();
      const name = buildFilename(currentFile, dims[0], dims[1]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus("Exported " + name);
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = "Export copy";
    }
  }

  async function chooseOutputFolder() {
    if (!window.showDirectoryPicker) {
      setStatus("This browser does not support choosing an output folder. Open the app in a browser with folder access support.", true);
      return;
    }
    try {
      outputFolder = await window.showDirectoryPicker({ mode: "readwrite" });
      outputFolderInfo.textContent = "Output folder: " + outputFolder.name;
      batchExportBtn.disabled = !batchFiles.length;
      setStatus("");
    } catch (err) {
      if (err.name === "AbortError") {
        setStatus("Output folder selection was canceled or blocked. If the browser says this folder contains system files, create a new subfolder inside it and select that subfolder.", true);
      } else {
        setStatus("Could not select output folder: " + err.message, true);
      }
    }
  }

  async function exportBatch() {
    if (!batchFiles.length || !outputFolder) return;
    batchExportBtn.disabled = true;
    batchExportBtn.textContent = "Exporting...";
    setStatus("Exporting " + batchFiles.length + " photos...");
    try {
      const permission = await outputFolder.queryPermission({ mode: "readwrite" });
      if (permission !== "granted" &&
          await outputFolder.requestPermission({ mode: "readwrite" }) !== "granted") {
        throw new Error("Write access to the output folder was not granted.");
      }
      let exported = 0;
      const errors = [];
      const usedNames = new Set();
      for (const file of batchFiles) {
        try {
          const image = await loadBitmap(file);
          const dims = outputDims(image.naturalWidth || image.width, image.naturalHeight || image.height);
          if (image.close) image.close();
          if (!dims) throw new Error("Enter the missing background dimensions.");
          const fd = new FormData();
          fd.append("image", file, file.name);
          fd.append("color", colorInput.value);
          fd.append("width", dims[0]);
          fd.append("height", dims[1]);
          fd.append("buffer", clampBuffer(buffer.value));
          fd.append("format", format.value);
          const res = await fetch("/api/export", { method: "POST", body: fd });
          if (!res.ok) {
            const info = await res.json().catch(() => ({}));
            throw new Error(info.error || "Export failed (HTTP " + res.status + ")");
          }
          const baseName = buildFilename(file, dims[0], dims[1]);
          const ext = format.value === "jpeg" ? ".jpg" : ".png";
          const stem = baseName.slice(0, -ext.length);
          let name = baseName, suffix = 2;
          while (usedNames.has(name)) name = stem + "_" + suffix++ + ext;
          const handle = await outputFolder.getFileHandle(name, { create: true });
          const writer = await handle.createWritable();
          try {
            await writer.write(await res.blob());
            await writer.close();
          } catch (err) {
            await writer.abort();
            throw err;
          }
          usedNames.add(name);
          exported++;
        } catch (err) {
          errors.push(file.name + ": " + err.message);
        }
        setStatus("Exported " + exported + " of " + batchFiles.length + " photos...");
      }
      setStatus("Exported " + exported + " photos to " + outputFolder.name + "." +
        (errors.length ? " " + errors.length + " failed." : ""), errors.length > 0);
      if (errors.length) batchInfo.textContent = errors.join(" | ");
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      batchExportBtn.disabled = !batchFiles.length || !outputFolder;
      batchExportBtn.textContent = "Export folder";
    }
  }

  drop.addEventListener("click", () => fileInput.click());
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener("change", () => {
    loadFile(fileInput.files[0]);
    fileInput.value = "";
  });
  batchBtn.addEventListener("click", async () => {
    batchInput.click();
  });
  batchInput.addEventListener("change", () => {
    batchFiles = Array.from(batchInput.files).filter((file) =>
      !file.type || file.type.startsWith("image/"));
    batchInput.value = "";
    if (!batchFiles.length) {
      batchInfo.textContent = "No image files found in that folder.";
      batchExportBtn.disabled = true;
      return;
    }
    batchInfo.textContent = batchFiles.length + " photo" +
      (batchFiles.length === 1 ? "" : "s") + " selected.";
    batchExportBtn.disabled = !outputFolder;
    loadFile(batchFiles[0]);
  });
  outputFolderBtn.addEventListener("click", chooseOutputFolder);
  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) =>
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => loadFile(e.dataTransfer.files[0]));

  colorInput.addEventListener("input", () => {
    hexInput.value = colorInput.value.toUpperCase();
    render();
  });
  hexInput.addEventListener("change", () => {
    const v = hexInput.value.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(v)) {
      const norm = ("#" + v.replace("#", "")).toUpperCase();
      colorInput.value = norm;
      hexInput.value = norm;
      render();
    } else {
      hexInput.value = colorInput.value.toUpperCase();
    }
  });

  function syncControls() {
    const a = aspect.value;
    customDims.classList.toggle("hidden", a !== "custom");
    orientation.classList.toggle("hidden", !(a === "6:7" || a === "16:9"));
    sizeSection.classList.toggle("hidden", a === "custom");
    sizePx.classList.toggle("hidden", size.value !== "custom");
  }

  aspect.addEventListener("change", () => { syncControls(); render(); });
  orientation.addEventListener("change", render);
  size.addEventListener("change", () => { syncControls(); render(); });
  sizePx.addEventListener("input", render);
  cw.addEventListener("input", render);
  ch.addEventListener("input", render);
  buffer.addEventListener("input", render);
  format.addEventListener("change", render);
  window.addEventListener("resize", render);
  exportBtn.addEventListener("click", exportCopy);
  batchExportBtn.addEventListener("click", exportBatch);
})();
