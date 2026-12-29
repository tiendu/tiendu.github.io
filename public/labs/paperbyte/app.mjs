import qrcode from "./vendor/qrcode.mjs";
import { fromPaste, readClipboard } from "./clipboard.mjs";
import { pack, encodeFile, Receiver, safeName, parseFrame, PREFIX } from "./codec.mjs?v=2";
import { imageBudget, candidateSizes, visualLoss, fitQuality } from "./photo.mjs";
import { SCAN_TILE, sheetLayout, sheetCandidates, matchesSheet } from "./sheet.mjs";

const $ = id => document.getElementById(id);
const receiver = new Receiver();
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
let generated = null, decoded = null, stream = null, cameraToken = 0,
  frameRequest = 0, previousScan = "", lastScanTime = 0, activeMode = "encode",
  encodeToken = 0, receiveToken = 0, previewUrl = "", decodedUrl = "", pastedFile = null, pasteToken = 0;
const cameraCanvas = document.createElement("canvas");

function status(id, message, error = false) {
  const node = $(id);
  if (node.textContent !== message) node.textContent = message;
  node.dataset.error = String(error);
}
function revoke(kind) {
  if (kind === "preview" && previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ""; }
  if (kind === "decoded" && decodedUrl) { URL.revokeObjectURL(decodedUrl); decodedUrl = ""; }
}
function safeImageType(bytes) {
  if (bytes.length < 12) return "";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if ([137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)) return "image/png";
  if (String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP") return "image/webp";
  if (["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.slice(0,6)))) return "image/gif";
  return "";
}
function describe(file) {
  return file.bytes.length.toLocaleString() + " bytes · " + (file.mime || "unknown type");
}
function setPreview(file, changed) {
  revoke("preview");
  const type = safeImageType(file.bytes);
  $("preview-box").hidden = !type;
  if (!type) { $("image-preview").removeAttribute("src"); return; }
  previewUrl = URL.createObjectURL(new Blob([file.bytes], { type }));
  $("image-preview").src = previewUrl;
  $("preview-caption").textContent = changed ? "Compressed preview — this is the image stored in the QR." : "Original image — no changes to the file.";
}
function showMode(mode) {
  pasteToken++;
  activeMode = mode;
  $("encode-panel").hidden = mode !== "encode";
  $("decode-panel").hidden = mode !== "decode";
  $("encode-tab").setAttribute("aria-pressed", String(mode === "encode"));
  $("decode-tab").setAttribute("aria-pressed", String(mode === "decode"));
  if (mode === "encode") stopCamera();
}
$("encode-tab").addEventListener("click", () => showMode("encode"));
$("decode-tab").addEventListener("click", () => showMode("decode"));

function makeQR(text) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Alphanumeric");
  qr.make();
  const count = qr.getModuleCount(), scale = 5, quiet = 4;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = (count + quiet * 2) * scale;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
    if (qr.isDark(y, x)) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
  }
  return canvas;
}

function canvasBlob(canvas, mime = "image/png", quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image encoding failed.")), mime, quality));
}
async function loadBitmap(blob) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(blob); } catch { /* browser image decoder fallback */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image(); img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}
async function readImage(blob) {
  const bitmap = await loadBitmap(blob);
  const width = bitmap.width, height = bitmap.height;
  if (!width || !height || width * height > 48_000_000) {
    bitmap.close?.();
    throw new Error("Image is too large to process safely.");
  }
  return bitmap;
}
async function fitPhoto(file, raw, token) {
  const original = {name: safeName(file.name), mime: file.type || "application/octet-stream", bytes: raw};
  try { pack(original); return original; } catch { /* compress only when the full 32-code envelope would overflow */ }
  const active = () => { if (token !== encodeToken) throw new Error("Cancelled."); };
  const bitmap = await readImage(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const comparison = document.createElement("canvas");
    const view = comparison.getContext("2d", {willReadFrequently:true});
    const ratio = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    comparison.width = Math.max(1, Math.round(bitmap.width * ratio));
    comparison.height = Math.max(1, Math.round(bitmap.height * ratio));
    const paint = (context, source) => {
      const {width, height} = context.canvas;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(source, 0, 0, width, height);
    };
    paint(view, bitmap);
    const reference = view.getImageData(0, 0, comparison.width, comparison.height).data;
    const base = safeName(file.name).replace(/\.[^.]+$/, "");
    const sizes = candidateSizes(bitmap.width, bitmap.height);
    let best = null;
    const unsupported = new Set();
    for (let i = 0; i < sizes.length; i++) {
      active();
      const [width,height] = sizes[i];
      // If a candidate already exists, don't spend time on tiny thumbnails.
      if (best && Math.max(width,height) < 480) break;
      canvas.width = width; canvas.height = height;
      paint(ctx, bitmap);
      status("encode-status", "Optimizing image quality locally… " + (i + 1) + "/" + sizes.length);
      for (const mime of ["image/webp", "image/jpeg"]) {
        if (unsupported.has(mime)) continue;
        const name = safeName(base + (mime === "image/webp" ? ".webp" : ".jpg"));
        const budget = imageBudget(name,mime);
        const blob = await fitQuality(async quality => {
          active();
          const encoded = await canvasBlob(canvas,mime,quality);
          active();
          if (encoded.type !== mime) { unsupported.add(mime); return null; }
          return encoded;
        },budget);
        if (!blob) continue;
        const candidate = await loadBitmap(blob);
        try {
          active();
          paint(view,candidate);
          const loss = visualLoss(reference,view.getImageData(0,0,comparison.width,comparison.height).data,comparison.width,comparison.height);
          if (!best || loss < best.loss || (loss === best.loss && width * height > best.width * best.height)) {
            best = {blob, name, mime, width, height, loss};
          }
        } finally { candidate.close?.(); }
      }
    }
    if (!best) throw new Error("Couldn't fit this image in 32 QR codes. Try a smaller photo.");
    const result = {name:best.name, mime:best.mime, bytes:new Uint8Array(await best.blob.arrayBuffer()), width:best.width, height:best.height};
    pack(result); // final, exact envelope size validation
    return result;
  } finally { bitmap.close?.(); }
}
function clearGenerated() {
  generated = null;
  revoke("preview");
  $("qr-sheet").replaceChildren();
  $("encode-output").hidden = true;
  $("image-preview").removeAttribute("src");
}
function resetEncodeResult() {
  encodeToken++;
  $("encode-button").disabled = false;
  clearGenerated();
  status("encode-status", "");
}
function renderSource() {
  const file = pastedFile || $("file-input").files[0];
  $("remove-file").hidden = !file;
  $("encode-source").hidden = !pastedFile;
  $("encode-source").textContent = pastedFile
    ? "Clipboard: " + safeName(pastedFile.name) + " · " + pastedFile.size.toLocaleString() + " bytes"
    : "";
}
function clearFileSource() {
  pastedFile = null;
  $("file-input").value = "";
  renderSource();
}
$("file-input").addEventListener("change", () => {
  pasteToken++;
  pastedFile = null;
  renderSource();
  resetEncodeResult();
});
$("remove-file").addEventListener("click", () => {
  pasteToken++;
  clearFileSource();
  resetEncodeResult();
});
$("clear-input").addEventListener("click", () => {
  pasteToken++;
  clearFileSource();
  $("note").value = "";
  resetEncodeResult();
});
function useEncodePaste({files, text}) {
  if (files.length) {
    if (files[0].size > MAX_SOURCE_BYTES) {
      status("encode-status", "Choose a file under 20 MiB.", true);
      return;
    }
    $("file-input").value = "";
    pastedFile = files[0];
    renderSource();
    resetEncodeResult();
    status("encode-status", files.length > 1
      ? "First pasted file selected. Generate QR when ready."
      : "Pasted file selected. Generate QR when ready.");
  } else if (text) {
    clearFileSource();
    $("note").value = text;
    resetEncodeResult();
    status("encode-status", "Pasted note. Generate QR when ready.");
  } else status("encode-status", "Clipboard contains no supported file or text.", true);
}
$("encode-button").addEventListener("click", async () => {
  const token = ++encodeToken;
  clearGenerated();
  $("encode-button").disabled = true;
  status("encode-status", "Encoding locally…");
  try {
    const source = pastedFile || $("file-input").files[0];
    let file, changed = false;
    if (source) {
      if (source.size > MAX_SOURCE_BYTES) throw new Error("Choose a file under 20 MiB.");
      const bytes = new Uint8Array(await source.arrayBuffer());
      if ($("fit-photo").checked && safeImageType(bytes)) {
        file = await fitPhoto(source, bytes, token);
        changed = file.bytes !== bytes;
      } else file = {name: safeName(source.name), mime: source.type || "application/octet-stream", bytes};
    } else {
      const note = $("note").value;
      if (!note.length) throw new Error("Choose a file or write a note first.");
      file = {name:"note.txt", mime:"text/plain", bytes:new TextEncoder().encode(note)};
    }
    if (token !== encodeToken) return;
    const result = encodeFile(file);
    const sheet = $("qr-sheet");
    sheet.classList.toggle("single", result.frames.length === 1);
    const canvases = [];
    for (let i = 0; i < result.frames.length; i++) {
      const canvas = makeQR(result.frames[i]);
      const fig = document.createElement("figure");
      const caption = document.createElement("figcaption");
      caption.textContent = result.id + " · " + String(i + 1) + "/" + result.frames.length;
      canvas.setAttribute("aria-label", "PaperByte QR code " + (i + 1) + " of " + result.frames.length);
      fig.append(canvas, caption);
      sheet.append(fig);
      canvases.push(canvas);
    }
    generated = {...result, file, canvases};
    $("result-name").textContent = file.name;
    $("result-meta").textContent = describe(file) + (file.width ? " · " + file.width + " × " + file.height : "") + " · " + result.frames.length + (result.frames.length === 1 ? " QR code" : " QR codes") + (changed ? " · optimized image" : " · exact bytes");
    setPreview(file, changed);
    $("encode-output").hidden = false;
    status("encode-status", "Ready. Your data is in the QR pattern.");
  } catch (error) { if (token === encodeToken) { clearGenerated(); status("encode-status", error.message, true); } }
  finally { if (token === encodeToken) $("encode-button").disabled = false; }
});
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName(name);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function makeSheet(current) {
  const {cols,rows} = sheetLayout(current.canvases.length);
  const canvas = document.createElement("canvas");
  canvas.width = cols * SCAN_TILE;
  canvas.height = rows * SCAN_TILE;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#111"; ctx.font = "18px monospace"; ctx.textAlign = "center";
  ctx.imageSmoothingEnabled = false;
  current.canvases.forEach((qr, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const modules = qr.width / 5, scale = Math.floor((SCAN_TILE - 44) / modules), side = modules * scale;
    const x = col * SCAN_TILE + Math.floor((SCAN_TILE - side) / 2);
    const y = row * SCAN_TILE + Math.floor((SCAN_TILE - 44 - side) / 2);
    ctx.drawImage(qr, x, y, side, side);
    ctx.fillText(current.id + " · " + (i + 1) + "/" + current.canvases.length, col * SCAN_TILE + SCAN_TILE / 2, row * SCAN_TILE + SCAN_TILE - 17);
  });
  return canvas;
}
$("save-sheet").addEventListener("click", async () => {
  if (!generated) return;
  const current = generated;
  try { download(await canvasBlob(makeSheet(current)), "paperbyte-" + current.id + ".png"); }
  catch (error) { status("encode-status", error.message, true); }
});
$("copy-sheet").addEventListener("click", async () => {
  if (!generated) return;
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Clipboard unavailable.");
    // Pass the PNG promise straight to write() to retain Safari's user gesture.
    await navigator.clipboard.write([new ClipboardItem({"image/png":canvasBlob(makeSheet(generated))})]);
    status("encode-status","QR sheet copied. Paste or send the whole image.");
  } catch { status("encode-status","Clipboard copy unavailable. Use Save PNG instead.",true); }
});
$("print-sheet").addEventListener("click", () => { if (generated) window.print(); });

function stopCamera() {
  cameraToken++;
  cancelAnimationFrame(frameRequest);
  frameRequest = 0;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  $("camera").srcObject = null;
  $("camera-box").hidden = true;
  $("camera-toggle").textContent = "Start camera";
}
function finish(file) {
  decoded = file;
  stopCamera();
  revoke("decoded");
  $("decoded-name").textContent = file.name;
  $("decoded-meta").textContent = describe(file) + " · checksum verified";
  $("decoded-output").hidden = false;
  const imageType = safeImageType(file.bytes);
  $("decoded-image").hidden = !imageType;
  $("decoded-text").hidden = file.mime !== "text/plain";
  if (imageType) {
    decodedUrl = URL.createObjectURL(new Blob([file.bytes], { type:imageType }));
    $("decoded-image").src = decodedUrl;
  } else $("decoded-image").removeAttribute("src");
  $("decoded-text").textContent = file.mime === "text/plain" ? new TextDecoder().decode(file.bytes) : "";
  status("decode-status", "Recovered locally. All codes verified. Ready for another QR.");
}
function accept(text) {
  try {
    if (decoded) return;
    const result = receiver.add(text);
    $("progress").max = result.total;
    $("progress").value = result.count;
    $("progress-label").textContent = result.count + "/" + result.total + " codes";
    if (result.file) finish(result.file);
    else status("decode-status", "Scan the remaining codes. Duplicate scans are ignored.");
  } catch (error) { status("decode-status", error.message, true); }
}
function scanCanvas(canvas, x = 0, y = 0, width = canvas.width, height = canvas.height) {
  const { data } = canvas.getContext("2d", { willReadFrequently:true }).getImageData(x, y, width, height);
  const qr = window.jsQR(data, width, height, { inversionAttempts:"attemptBoth" });
  return qr?.data || "";
}
function cameraFrame(time, token) {
  if (token !== cameraToken || !stream || decoded) return;
  const video = $("camera");
  if (video.readyState >= 2 && time - lastScanTime > 130) {
    lastScanTime = time;
    try {
      const ratio = Math.min(1, 1440 / Math.max(video.videoWidth, video.videoHeight));
      cameraCanvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
      cameraCanvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
      cameraCanvas.getContext("2d", { willReadFrequently:true }).drawImage(video, 0, 0, cameraCanvas.width, cameraCanvas.height);
      const text = scanCanvas(cameraCanvas);
      if (text && text !== previousScan) { previousScan = text; accept(text); }
    } catch (error) { status("decode-status", error.message, true); stopCamera(); }
  }
  if (token === cameraToken && stream && !decoded) frameRequest = requestAnimationFrame(t => cameraFrame(t, token));
}
$("camera-toggle").addEventListener("click", async () => {
  if (stream || $("camera-toggle").textContent === "Cancel camera") { stopCamera(); return; }
  if (!navigator.mediaDevices?.getUserMedia) { status("decode-status", "Camera unavailable. Use HTTPS or upload a QR image.", true); return; }
  pasteToken++;
  if (decoded) clearDecode();
  else receiveToken++;
  const token = ++cameraToken;
  $("camera-toggle").textContent = "Cancel camera";
  try {
    const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode:{ideal:"environment"}, width:{ideal:1920}, height:{ideal:1080} }, audio:false });
    if (token !== cameraToken || activeMode !== "decode") { next.getTracks().forEach(t => t.stop()); return; }
    stream = next;
    $("camera").srcObject = stream;
    $("camera-box").hidden = false;
    $("camera-toggle").textContent = "Stop camera";
    await $("camera").play();
    if (token !== cameraToken) return;
    previousScan = "";
    status("decode-status", "Point the camera at one QR code at a time.");
    frameRequest = requestAnimationFrame(t => cameraFrame(t, token));
  } catch (error) {
    if (token === cameraToken) { stopCamera(); status("decode-status", "Camera couldn't start. Upload a QR image instead.", true); }
  }
});
async function scanImages(files) {
  if (!files.length) return;
  if (decoded) clearDecode();
  else stopCamera();
  const token = ++receiveToken;
  status("decode-status", "Reading QR locally…");
  try {
    for (const file of files) {
      if (decoded || token !== receiveToken) break;
      if (file.size > MAX_SOURCE_BYTES) throw new Error("QR image exceeds 20 MiB.");
      const image = await readImage(file);
      try {
        if (token !== receiveToken) break;
        const canvas = document.createElement("canvas");
        let found = false;
        for (const {cols,rows} of sheetCandidates(image.width,image.height)) {
          if (token !== receiveToken || decoded || found) break;
          canvas.width = canvas.height = SCAN_TILE;
          const ctx = canvas.getContext("2d", { willReadFrequently:true });
          const tileW = image.width / cols, tileH = image.height / rows;
          for (let i = 0; i < cols * rows && !decoded && token === receiveToken; i++) {
            ctx.drawImage(image, i % cols * tileW, Math.floor(i / cols) * tileH, tileW, tileH, 0, 0, SCAN_TILE, SCAN_TILE);
            const value = scanCanvas(canvas);
            if (value) {
              try {
                const frame = parseFrame(value);
                if (matchesSheet(frame.total,cols,rows)) { found = true; accept(value); }
              } catch { /* not a PaperByte sheet tile */ }
            }
            // Let the progress bar paint and Clear interrupt a large sheet.
            if (i % 4 === 3) await new Promise(resolve => setTimeout(resolve,0));
          }
        }
        if (token !== receiveToken) break;
        if (!found && !decoded) {
          const ratio = Math.min(1, 2000 / Math.max(image.width, image.height));
          canvas.width = Math.max(1, Math.round(image.width * ratio));
          canvas.height = Math.max(1, Math.round(image.height * ratio));
          canvas.getContext("2d", { willReadFrequently:true }).drawImage(image, 0, 0, canvas.width, canvas.height);
          const text = scanCanvas(canvas);
          if (text) accept(text);
          else status("decode-status", "No QR found in " + safeName(file.name) + ". Try the original PNG sheet or a clearer image of one code.", true);
        }
        if (found && !decoded && token === receiveToken) status("decode-status", "Some codes are missing. Paste the original PNG sheet or scan the remaining codes.", true);
      } finally { image.close?.(); }
    }
  } catch (error) { if (token === receiveToken) status("decode-status", error.message, true); }
  finally { if (token === receiveToken) $("scan-file").value = ""; }
}
$("scan-file").addEventListener("change", () => {
  pasteToken++;
  scanImages([...$("scan-file").files]);
});
async function useDecodePaste({files, text}) {
  if (files.length) {
    status("decode-status", "Reading pasted QR locally…");
    await scanImages(files);
  } else if (text.startsWith(PREFIX)) {
    // Validate before replacing a successfully recovered file.
    try { parseFrame(text); } catch (error) { status("decode-status", error.message, true); return; }
    if (decoded) clearDecode();
    else { receiveToken++; stopCamera(); }
    accept(text);
  } else status("decode-status", "Paste a QR image or a raw PaperByte code.", true);
}
async function pasteFromButton(mode) {
  const token = ++pasteToken;
  const statusId = mode + "-status";
  try {
    const content = await readClipboard(navigator.clipboard);
    if (token !== pasteToken || mode !== activeMode) return;
    if (mode === "encode") useEncodePaste(content);
    else await useDecodePaste(content);
  } catch {
    if (token === pasteToken && mode === activeMode) {
      status(statusId, "Clipboard access unavailable. Try Ctrl/Cmd+V on this page or choose a file.", true);
    }
  }
}
$("encode-paste").addEventListener("click", () => pasteFromButton("encode"));
$("decode-paste").addEventListener("click", () => pasteFromButton("decode"));
document.addEventListener("paste", event => {
  const content = fromPaste(event.clipboardData);
  if (!content.files.length && !content.text) return;
  // Plain text in the note remains an ordinary native paste, including insertion
  // at the cursor. Any image/file becomes the selected file instead.
  pasteToken++;
  if (activeMode === "encode" && !content.files.length && event.target === $("note")) return;
  event.preventDefault();
  if (activeMode === "encode") useEncodePaste(content);
  else useDecodePaste(content);
});
function clearDecode() {
  receiveToken++;
  stopCamera();
  receiver.reset();
  decoded = null;
  previousScan = "";
  revoke("decoded");
  $("decoded-output").hidden = true;
  $("decoded-name").textContent = "";
  $("decoded-meta").textContent = "";
  $("decoded-image").hidden = true;
  $("decoded-text").hidden = true;
  $("decoded-image").removeAttribute("src");
  $("decoded-text").textContent = "";
  $("progress").value = 0;
  $("progress").max = 1;
  $("progress-label").textContent = "0 codes";
  $("scan-file").value = "";
  status("decode-status", "Waiting for a PaperByte code.");
}
$("reset-receiver").addEventListener("click", () => {
  pasteToken++;
  clearDecode();
});
$("download-file").addEventListener("click", () => {
  if (decoded) download(new Blob([decoded.bytes], {type:"application/octet-stream"}), decoded.name);
});
window.addEventListener("pagehide", stopCamera);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); });
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(() => navigator.serviceWorker.ready).then(() => {
    $("offline-status").textContent = "Offline ready · No uploads";
  }).catch(() => { $("offline-status").textContent = "Local processing · Offline setup unavailable"; });
}
