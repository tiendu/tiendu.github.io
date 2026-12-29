import { fromPaste, readClipboard } from "./clipboard.mjs";
import { Receiver, safeName, parseFrame, PREFIX } from "./codec.mjs?v=2";
import { MAX_FILE_BYTES, MAX_CARRIER_BYTES, MAX_SIDE, encodePixels, decodePixels, isPixelCarrier } from "./pixels.mjs";
import { SCAN_TILE, sheetCandidates, matchesSheet } from "./sheet.mjs";

const $ = id => document.getElementById(id);
const receiver = new Receiver();
let generated = null, decoded = null, stream = null, cameraToken = 0,
  frameRequest = 0, previousScan = "", lastScanTime = 0, activeMode = "encode",
  encodeToken = 0, receiveToken = 0, encodedUrl = "", decodedUrl = "", pastedFile = null, pasteToken = 0;
const cameraCanvas = document.createElement("canvas");

function status(id, message, error = false) {
  const node = $(id);
  if (node.textContent !== message) node.textContent = message;
  node.dataset.error = String(error);
}
function revoke(kind) {
  if (kind === "encoded" && encodedUrl) { URL.revokeObjectURL(encodedUrl); encodedUrl = ""; }
  if (kind === "decoded" && decodedUrl) { URL.revokeObjectURL(decodedUrl); decodedUrl = ""; }
}
function safeImageType(bytes) {
  if (bytes.length < 12) return "";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if ([137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)) return "image/png";
  if (String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP") return "image/webp";
  if (["GIF87a", "GIF89a"].includes(String.fromCharCode(...bytes.slice(0,6)))) return "image/gif";
  if (String.fromCharCode(...bytes.slice(4,8)) === "ftyp") {
    const brand = String.fromCharCode(...bytes.slice(8,12));
    if (["avif","avis"].includes(brand)) return "image/avif";
    if (["heic","heix","hevc","hevx"].includes(brand)) return "image/heic";
  }
  return "";
}
function describe(file) {
  return file.bytes.length.toLocaleString() + " bytes · " + (file.mime || "unknown type");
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

function canvasBlob(canvas, mime = "image/png", quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image encoding failed.")), mime, quality));
}
async function loadBitmap(blob) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(blob, {colorSpaceConversion:"none",premultiplyAlpha:"none"}); } catch { /* browser image decoder fallback */ }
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
function clearGenerated() {
  generated = null;
  revoke("encoded");
  $("encoded-image").removeAttribute("src");
  $("encode-output").hidden = true;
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
    if (files[0].size > MAX_FILE_BYTES) {
      status("encode-status", "Choose a file under 20 MiB.", true);
      return;
    }
    $("file-input").value = "";
    pastedFile = files[0];
    renderSource();
    resetEncodeResult();
    status("encode-status", files.length > 1
      ? "First pasted file selected. Create the image when ready."
      : "Pasted file selected. Create the image when ready.");
  } else if (text) {
    clearFileSource();
    $("note").value = text;
    resetEncodeResult();
    status("encode-status", "Pasted note. Create the image when ready.");
  } else status("encode-status", "Clipboard contains no supported file or text.", true);
}
$("encode-button").addEventListener("click", async () => {
  const token = ++encodeToken;
  clearGenerated();
  $("encode-button").disabled = true;
  status("encode-status", "Encoding locally…");
  let canvas;
  try {
    const source = pastedFile || $("file-input").files[0];
    let file;
    if (source) {
      if (source.size > MAX_FILE_BYTES) throw new Error("Choose a file up to 20 MiB.");
      file = {name:safeName(source.name),mime:source.type || "application/octet-stream",bytes:new Uint8Array(await source.arrayBuffer())};
    } else {
      const note = $("note").value;
      if (!note.length) throw new Error("Choose a file or write a note first.");
      file = {name:"note.txt",mime:"text/plain",bytes:new TextEncoder().encode(note)};
    }
    if (token !== encodeToken) return;
    const {width,height,data,id} = encodePixels(file);
    canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.putImageData(new ImageData(data,width,height),0,0);
    const blob = await canvasBlob(canvas);
    if (token !== encodeToken) return;
    generated = {blob, id, width, height};
    encodedUrl = URL.createObjectURL(blob);
    $("encoded-image").src = encodedUrl;
    $("result-name").textContent = "paperbyte-" + id + ".png";
    $("result-meta").textContent = width + " × " + height + " pixels · " + blob.size.toLocaleString() + " bytes PNG · " + file.bytes.length.toLocaleString() + " original bytes";
    $("encode-output").hidden = false;
    status("encode-status", "Ready. The original file is inside these pixels.");
  } catch (error) { if (token === encodeToken) { clearGenerated(); status("encode-status", error.message, true); } }
  finally {
    if (canvas) { canvas.width = canvas.height = 1; }
    if (token === encodeToken) $("encode-button").disabled = false;
  }
});
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName(name);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
$("save-sheet").addEventListener("click", () => {
  if (generated) download(generated.blob,"paperbyte-" + generated.id + ".png");
});
$("copy-sheet").addEventListener("click", async () => {
  if (!generated) return;
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Clipboard unavailable.");
    await navigator.clipboard.write([new ClipboardItem({"image/png":generated.blob})]);
    status("encode-status","Encoded image copied. Paste or send the whole PNG.");
  } catch { status("encode-status","Clipboard copy unavailable. Use Save PNG instead.",true); }
});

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
function finish(file, pixel = false) {
  decoded = file;
  stopCamera();
  if (pixel) { receiver.reset(); $("scan-progress").hidden = true; }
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
  const textLimit = 65536;
  $("decoded-text").textContent = file.mime === "text/plain"
    ? new TextDecoder().decode(file.bytes.subarray(0,textLimit)) + (file.bytes.length > textLimit ? "\n… Preview truncated. Download for the full file." : "")
    : "";
  $("decoded-image-hint").hidden = true;
  status("decode-status", pixel ? "Original file recovered. Checksum verified. Ready for another image." : "Recovered locally. All codes verified. Ready for another image.");
}
function accept(text) {
  try {
    if (decoded) return;
    const result = receiver.add(text);
    $("scan-progress").hidden = false;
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
$("legacy-qr").addEventListener("toggle", () => { if (!$("legacy-qr").open) stopCamera(); });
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
  status("decode-status", "Reading image locally…");
  try {
    for (const file of files) {
      if (decoded || token !== receiveToken) break;
      if (file.size > MAX_CARRIER_BYTES) throw new Error("Encoded image exceeds 32 MiB.");
      const image = await readImage(file);
      try {
        if (token !== receiveToken) break;
        const canvas = document.createElement("canvas");
        // Probe only the first three pixels before allocating the whole raster.
        if (image.width >= 3 && image.height >= 1) {
          canvas.width = 3; canvas.height = 1;
          let ctx = canvas.getContext("2d", {willReadFrequently:true});
          ctx.drawImage(image,0,0,3,1,0,0,3,1);
          if (isPixelCarrier(ctx.getImageData(0,0,3,1).data)) {
            if (image.width !== image.height || image.width > MAX_SIDE) throw new Error("This PaperByte image is damaged. Use the original PNG.");
            canvas.width = image.width; canvas.height = image.height;
            ctx = canvas.getContext("2d", {willReadFrequently:true});
            try {
              ctx.drawImage(image,0,0);
              const recovered = decodePixels(ctx.getImageData(0,0,canvas.width,canvas.height));
              if (!recovered) throw new Error("This PaperByte image is damaged. Use the original PNG.");
              finish(recovered,true);
            } finally { canvas.width = canvas.height = 1; }
            continue;
          }
        }
        // Keep the normal pixel flow fast even when a chat app altered the
        // PNG. Older QR files can be recovered explicitly in the legacy panel.
        if (!$("legacy-qr").open) throw new Error("Not a readable PaperByte PNG. Use the original, unmodified PNG. For old QR codes, open the legacy section and try again.");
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
          else status("decode-status", "Not a readable PaperByte image: " + safeName(file.name) + ". Use the original PNG file, not a resized image or screenshot.", true);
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
    status("decode-status", "Reading pasted image locally…");
    await scanImages(files);
  } else if (text.startsWith(PREFIX)) {
    // Validate before replacing a successfully recovered file.
    try { parseFrame(text); } catch (error) { status("decode-status", error.message, true); return; }
    if (decoded) clearDecode();
    else { receiveToken++; stopCamera(); }
    accept(text);
  } else status("decode-status", "Paste a PaperByte PNG image or an old PaperByte QR code.", true);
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
  $("decoded-image-hint").hidden = true;
  $("decoded-text").hidden = true;
  $("decoded-image").removeAttribute("src");
  $("decoded-text").textContent = "";
  $("scan-progress").hidden = true;
  $("progress").value = 0;
  $("progress").max = 1;
  $("progress-label").textContent = "0 codes";
  $("scan-file").value = "";
  status("decode-status", "Waiting for a PaperByte image.");
}
$("reset-receiver").addEventListener("click", () => {
  pasteToken++;
  clearDecode();
});
$("decoded-image").addEventListener("error", () => {
  if (!decoded) return;
  $("decoded-image").hidden = true;
  $("decoded-image-hint").hidden = false;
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
