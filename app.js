(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const drop = $("drop"), fileInput = $("fileInput"), colorInput = $("color"),
        hexInput = $("hex"), preset = $("preset"), customDims = $("customDims"),
        cw = $("cw"), ch = $("ch"), buffer = $("buffer"), bufferVal = $("bufferVal"),
        format = $("format"), exportBtn = $("exportBtn"), statusEl = $("status"),
        empty = $("empty"), previewWrap = $("previewWrap"),
        canvas = $("preview"), previewInfo = $("previewInfo"),
        swatches = $("swatches");

  const MIN_BUFFER = 5, MAX_BUFFER = 30, MAX_DIM = 20000;
  let currentFile = null;
  let bitmap = null;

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

  function outputDims() {
    const p = preset.value;
    if (p === "original") return [srcW(), srcH()];
    if (p === "custom") {
      const w = Math.round(parseFloat(cw.value));
      const h = Math.round(parseFloat(ch.value));
      if (!w || !h || w < 1 || h < 1) return null;
      return [Math.min(w, MAX_DIM), Math.min(h, MAX_DIM)];
    }
    const parts = p.split("x").map(Number);
    return [parts[0], parts[1]];
  }

  function layout(W, H, bufPct) {
    const inset = 1 - 2 * (bufPct / 100);
    const scale = Math.min(inset * W / srcW(), inset * H / srcH());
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
      previewInfo.textContent = "Enter a custom width and height.";
      exportBtn.disabled = true;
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

  function buildFilename(W, H) {
    const stem = currentFile.name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_") || "photo";
    const ext = format.value === "jpeg" ? ".jpg" : ".png";
    return stem + "_bg_" + W + "x" + H + ext;
  }

  async function exportCopy() {
    if (!currentFile || !bitmap) return;
    const dims = outputDims();
    if (!dims) { setStatus("Enter a custom width and height.", true); return; }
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
      const name = buildFilename(dims[0], dims[1]);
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

  drop.addEventListener("click", () => fileInput.click());
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener("change", () => {
    loadFile(fileInput.files[0]);
    fileInput.value = "";
  });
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

  preset.addEventListener("change", () => {
    customDims.classList.toggle("hidden", preset.value !== "custom");
    render();
  });
  cw.addEventListener("input", render);
  ch.addEventListener("input", render);
  buffer.addEventListener("input", render);
  format.addEventListener("change", render);
  window.addEventListener("resize", render);
  exportBtn.addEventListener("click", exportCopy);
})();
