import qrcode from "./vendor/qrcode.mjs";
import { fromPaste, readClipboard } from "./clipboard.mjs";
import { safeName, parseFrame, isPaperFrame, encodeFile, printBudget } from "./codec.mjs?v=4";
import { MAX_FILE_BYTES, MAX_CARRIER_BYTES, MAX_SIDE, encodePixels, decodePixels, isPixelCarrier } from "./pixels.mjs";
import { SCAN_TILE, sheetCandidates, matchesSheet } from "./sheet.mjs";

import { grayscale, printPhotoSizes, fitQuality, visualLoss } from "./photo.mjs?v=2";
import { superLayout, paintSuperQR, findSuperQR, readSuperTile, superTileSize } from "./superqr.mjs?v=3";
import { ScanSession } from "./scan-session.mjs?v=2";

const $ = id => document.getElementById(id);
const scanSession = new ScanSession();
const restored = scanSession.restore();
const receiver = scanSession.receiver;
let generated = null, decoded = null, stream = null, cameraToken = 0,
  frameRequest = 0, lastScanTime = 0, activeMode = "encode",
  encodeToken = 0, receiveToken = 0, encodedUrl = "", monoUrl = "", decodedUrl = "", pastedFile = null, pasteToken = 0;
const cameraCanvas = document.createElement("canvas");
const cameraCropCanvas = document.createElement("canvas");
let nativeDetector=null,nativePending=false;
let cameraTileCursor=0, cameraSweep=0, lastCollected=-1;

function status(id, message, error = false) {
  const node = $(id);
  if (node.textContent !== message) node.textContent = message;
  node.dataset.error = String(error);
}
function revoke(kind) {
  if (kind === "encoded" && encodedUrl) { URL.revokeObjectURL(encodedUrl); encodedUrl = ""; }
  if (kind === "mono" && monoUrl) { URL.revokeObjectURL(monoUrl); monoUrl = ""; }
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
  revoke("mono");
  $("encoded-image").removeAttribute("src");
  $("mono-image").removeAttribute("src");
  $("mono-preview").hidden = true;
  for(const c of $("print-pages").querySelectorAll?.("canvas")||[]){c.width=c.height=1;}
  $("print-pages").replaceChildren();
  $("scan-sequence").hidden=true;
  $("scan-sequence").open=false;
  setScreenQR(false);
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
function paperMode() { return $("output-format").value !== "digital"; }
function easyMode() { return $("output-format").value !== "paper"; }
$("output-format").addEventListener("change", () => {
  $("encode-button").textContent = paperMode() ? "Generate SuperQR" : "Create image";
  $("format-hint").textContent = paperMode()
    ? easyMode()?"5 KiB · larger QR modules for easier camera scanning. Up to 16 codes.":"9 KiB · more image detail, but denser QR codes. Up to 16 codes."
    : "Hide exact original file bytes in a noise-like PNG (up to 20 MiB). Paste to reveal; camera cannot read it.";
  resetEncodeResult();
});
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
const QR_SCALE = 3;
function makeQR(text) {
  const qr=qrcode(0,"Q");
  qr.addData(text,"Alphanumeric"); qr.make();
  const count=qr.getModuleCount(),quiet=4;
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=(count+quiet*2)*QR_SCALE;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle="#000";
  for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))
    ctx.fillRect((x+quiet)*QR_SCALE,(y+quiet)*QR_SCALE,QR_SCALE,QR_SCALE);
  return canvas;
}
function makeSheet(canvases) {
  const {side}=superLayout(canvases.length);
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=side;
  paintSuperQR(canvas.getContext("2d"),canvases);
  return canvas;
}
function printPages(canvases,id,sheet) {
  const root=$("print-pages");
  root.replaceChildren();
  const cover=document.createElement("section");cover.className="print-page print-super";
  const title=document.createElement("p");title.className="print-header";
  title.textContent="PaperByte SuperQR · "+id+" · "+canvases.length+" codes";
  const instructions=document.createElement("p");instructions.className="print-header print-instructions";
  instructions.textContent="tiendu.github.io/labs/paperbyte/ · Scan the whole sheet or move close and sweep across its individual codes.";
  cover.append(title,sheet,instructions);root.append(cover);
  for(let i=0;i<canvases.length;i+=6){
    const page=document.createElement("section");page.className="print-page print-tiles";
    const header=document.createElement("p");header.className="print-header";
    header.textContent="PaperByte · "+id+" · Page "+(Math.floor(i/6)+1)+"/"+Math.ceil(canvases.length/6)+" · tiendu.github.io/labs/paperbyte/";
    page.append(header);
    const grid=document.createElement("div");grid.className="print-grid";
    for(let j=i;j<Math.min(i+6,canvases.length);j++){
      const fig=document.createElement("figure"),caption=document.createElement("figcaption");
      caption.textContent=id+" · "+(j+1)+"/"+canvases.length;
      fig.append(canvases[j],caption);grid.append(fig);
    }
    page.append(grid);root.append(page);
  }
}
async function prepareMonochrome(source,file,token,easy) {
  const bitmap=await readImage(source);
  const canvas=document.createElement("canvas"),refCanvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const refCtx=refCanvas.getContext("2d",{willReadFrequently:true});
  const base=safeName(file.name.replace(/\.[^.]+$/,"").slice(0,105)+"-mono");
  const codecs=[{mime:"image/webp",ext:"webp"},{mime:"image/jpeg",ext:"jpg"}];
  const ensureActive=()=>{if(token!==encodeToken)throw new Error("Cancelled.");};
  function drawGray(target,context,width,height){
    target.width=width;target.height=height;
    context.imageSmoothingEnabled=true;context.imageSmoothingQuality="high";
    context.fillStyle="#fff";context.fillRect(0,0,width,height);
    context.drawImage(bitmap,0,0,width,height);
    const image=context.getImageData(0,0,width,height);
    grayscale(image.data);context.putImageData(image,0,0);
    return image.data;
  }
  try {
    const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height));
    const rw=Math.max(1,Math.round(bitmap.width*scale)),rh=Math.max(1,Math.round(bitmap.height*scale));
    const reference=drawGray(refCanvas,refCtx,rw,rh);
    // Some browsers return a PNG when asked for WebP; only use real supported encoders.
    canvas.width=canvas.height=1;
    ctx.fillStyle="#fff";ctx.fillRect(0,0,1,1);
    const available=[];
    for(const codec of codecs){
      const probe=await canvasBlob(canvas,codec.mime,.7);
      if(probe.type===codec.mime)available.push(codec);
    }
    let best=null;
    for(const [width,height] of printPhotoSizes(bitmap.width,bitmap.height)){
      ensureActive();
      status("encode-status","Optimizing black-and-white photo · "+width+" × "+height+"…");
      drawGray(canvas,ctx,width,height);
      for(const {mime,ext} of available){
        const name=safeName(base+"."+ext),budget=printBudget(name,mime,{easy});
        const blob=await fitQuality(async quality=>{
          ensureActive();
          const candidate=await canvasBlob(canvas,mime,quality);
          return candidate.type===mime?candidate:null;
        },budget,{low:.10,high:.95,steps:5});
        if(!blob)continue;
        ensureActive();
        const preview=await loadBitmap(blob);
        let loss;
        try{
          refCtx.fillStyle="#fff";refCtx.fillRect(0,0,rw,rh);
          refCtx.imageSmoothingEnabled=true;refCtx.imageSmoothingQuality="high";
          refCtx.drawImage(preview,0,0,rw,rh);
          loss=visualLoss(reference,refCtx.getImageData(0,0,rw,rh).data,rw,rh);
        }finally{preview.close?.();}
        if(!best||loss<best.loss){
          best={name,mime,width,height,blob,loss};
        }
      }
      if(best&&best.loss<1)break;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(!best)throw new Error("Could not fit the grayscale photo into 16 printable QR codes.");
    return {...best,bytes:new Uint8Array(await best.blob.arrayBuffer())};
  }finally{bitmap.close?.();canvas.width=canvas.height=1;refCanvas.width=refCanvas.height=1;}
}
async function encodePaper(file,source,token) {
  const easy=easyMode();
  let mono=null;
  if(source&&(source.type.startsWith("image/")||safeImageType(file.bytes))){
    mono=await prepareMonochrome(source,file,token,easy);
    file=mono;
  }
  if(token!==encodeToken)return null;
  const {frames,id}=encodeFile(file,{print:true,easy});
  const canvases=[];
  for(let i=0;i<frames.length;i++){
    if(token!==encodeToken)return null;
    canvases.push(makeQR(frames[i]));
    if(i%4===3){
      status("encode-status","Generating QR "+(i+1)+"/"+frames.length+"…");
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  const sheet=makeSheet(canvases);
  let blob;
  try{blob=await canvasBlob(sheet)}catch(error){sheet.width=sheet.height=1;throw error}
  if(token!==encodeToken){sheet.width=sheet.height=1;return null;}
  printPages(canvases,id,sheet);
  if(mono){
    monoUrl=URL.createObjectURL(new Blob([mono.bytes],{type:mono.mime}));
    $("mono-image").src=monoUrl;
    $("mono-dimensions").textContent=mono.width+" × "+mono.height+" · grayscale "+(mono.mime==="image/webp"?"WebP":"JPEG")+" · "+mono.bytes.length.toLocaleString()+" bytes";
    $("mono-preview").hidden=false;
  }
  return {blob,id,kind:"paper",canvases,description:frames.length+" QR code"+(frames.length===1?"":"s")+" · "+file.bytes.length.toLocaleString()+" stored bytes · 1 SuperQR sheet"};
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
    if(paperMode()) {
      const result=await encodePaper(file,source,token);
      if(!result||token!==encodeToken)return;
      generated=result;
      $("scan-sequence").hidden=false;
      renderScanCode(0);
      status("encode-status","Ready. Print the SuperQR or scan its individual codes.");
    } else {
      const {width,height,data,id}=encodePixels(file);
      canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
      canvas.getContext("2d").putImageData(new ImageData(data,width,height),0,0);
      const blob=await canvasBlob(canvas);
      if(token!==encodeToken)return;
      generated={blob,id,kind:"digital",description:width+" × "+height+" pixels · "+blob.size.toLocaleString()+" bytes PNG · "+file.bytes.length.toLocaleString()+" original bytes"};
      status("encode-status","Ready. The original file is inside these pixels.");
    }
    encodedUrl=URL.createObjectURL(generated.blob);
    $("encoded-image").src=encodedUrl;
    $("encoded-image").dataset.kind=generated.kind;
    $("result-name").textContent="paperbyte-"+generated.id+".png";
    $("result-meta").textContent=generated.description;
    $("print-sheet").hidden=generated.kind!=="paper";
    $("print-large").hidden=generated.kind!=="paper";
    $("share-hint").textContent=generated.kind==="paper"
      ? "Print on A4 at actual size (100%). Use black ink, normal or high quality, and scan the whole sheet or sweep individual codes. Print large codes is the fallback."
      : "Share the original PNG as a file. Resizing, screenshots or lossy compression can corrupt the hidden data.";
    $("encode-output").hidden=false;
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
let scanIndex=0;
function setScreenQR(expanded){
  const details=$("scan-sequence");
  details.dataset.fullscreen=String(expanded);
  $("fullscreen-code").textContent=expanded?"Exit full screen":"Full screen";
  if(expanded)details.open=true;
}
$("fullscreen-code").addEventListener("click",()=>setScreenQR($("scan-sequence").dataset.fullscreen!=="true"));
document.addEventListener("keydown",event=>{
  if($("scan-sequence").dataset.fullscreen!=="true")return;
  if(event.key==="Escape")setScreenQR(false);
  else if(event.key==="ArrowRight")renderScanCode(scanIndex+1);
  else if(event.key==="ArrowLeft")renderScanCode(scanIndex-1);
});
function renderScanCode(index){
  if(generated?.kind!=="paper")return;
  scanIndex=Math.max(0,Math.min(index,generated.canvases.length-1));
  const qr=generated.canvases[scanIndex],canvas=$("single-code");
  canvas.width=qr.width;canvas.height=qr.height;
  canvas.getContext("2d").drawImage(qr,0,0);
  $("scan-index").textContent="Code "+(scanIndex+1)+"/"+generated.canvases.length;
  $("prev-code").disabled=scanIndex===0;
  $("next-code").disabled=scanIndex===generated.canvases.length-1;
}
$("prev-code").addEventListener("click",()=>renderScanCode(scanIndex-1));
$("next-code").addEventListener("click",()=>renderScanCode(scanIndex+1));
function printLayout(layout){
  if(generated?.kind!=="paper")return;
  $("print-pages").dataset.layout=layout;
  window.print();
}
$("print-sheet").addEventListener("click",()=>printLayout("super"));
$("print-large").addEventListener("click",()=>printLayout("large"));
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
  cameraCanvas.width=cameraCanvas.height=1;
  cameraCropCanvas.width=cameraCropCanvas.height=1;
  $("camera-box").hidden = true;
  $("camera-toggle").textContent = !decoded&&receiver.frames.size ? "Resume camera" : "Start camera";
}
function refreshScanProgress({waiting=false}={}){
  const count=receiver.frames.size,total=receiver.total;
  const show=!!total||waiting;
  $("scan-progress").hidden=!show;
  $("progress").max=total||1;
  if(total||!waiting)$("progress").value=count;
  else $("progress").removeAttribute("value");
  $("progress-label").textContent=total?count+"/"+total+" codes":"0 codes";
  const percent=total?Math.round(count/total*100):0;
  $("scan-percent").textContent=total?percent+"%":"—";
  $("camera-counter").textContent=total?count+"/"+total+" · "+percent+"%":"Waiting for first code";
  $("scan-cache-status").textContent=total
    ? decoded?"All codes verified":scanSession.saved?"Cached for this tab · safe to pause":"Retained in memory · safe to pause"
    : "Waiting for first readable QR";
  $("scan-latest").textContent=total&&lastCollected>=0&&!decoded?"Last read: "+(lastCollected+1):"";
  const grid=$("scan-grid");
  grid.hidden=!total;
  grid.replaceChildren();
  if(total){
    const cols=superLayout(total).grid;
    grid.dataset.cols=String(cols);
    for(let i=0;i<cols*cols;i++){
      const cell=document.createElement("span");
      const received=receiver.frames.has(i);
      cell.className="scan-cell";
      cell.dataset.state=i>=total?"empty":received?"done":"missing";
      if(i<total){
        cell.textContent=String(i+1);
        cell.title="Code "+(i+1)+(received?" received":" missing");
      }else cell.setAttribute("aria-hidden","true");
      if(i===lastCollected&&received&&!decoded)cell.dataset.latest="true";
      grid.append(cell);
    }
    grid.setAttribute("aria-label",count+" of "+total+" QR codes collected");
  }
}
function scanGuide(){
  const count=receiver.frames.size,total=receiver.total;
  if(count&&count<total)return "Move to the gray squares. "+(total-count)+" code"+(total-count===1?"":"s")+" remaining.";
  return cameraMode()==="close"?"Fill the square guide with one sharp QR code. Keep its white border visible.":"Aim at the whole SuperQR, or switch to Single QR to scan up close.";
}
function pauseCamera(){
  stopCamera();
  refreshScanProgress();
  if(receiver.frames.size&&!decoded)status("decode-status","Paused. Collected codes retained. Resume camera when ready.");
  else if(!decoded)status("decode-status","Camera paused. Start again to scan.");
}

function finish(file, pixel = false) {
  decoded = file;
  stopCamera();
  if (pixel) { scanSession.clear();lastCollected=-1;refreshScanProgress(); }
  else refreshScanProgress();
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
    if(decoded)return false;
    const result=scanSession.add(text);
    if(result.duplicate)return true;
    lastCollected=result.index;
    if(result.file)finish(result.file);
    else {
      refreshScanProgress();
      if(!stream&&$("camera-toggle").textContent!=="Cancel camera")$("camera-toggle").textContent="Resume camera";
      status("decode-status",scanGuide());
    }
    return true;
  }catch(error){
    // Keep the current scan when a different sheet appears in the camera.
    // Failed verification must never be presented as a completed recovery.
    refreshScanProgress({waiting:!!stream});
    if(receiver.total&&receiver.frames.size===receiver.total&&!decoded){
      $("scan-cache-status").textContent="Verification failed · clear and rescan";
    }
    status("decode-status",error.message,true);
    return false;
  }
}
function scanCanvas(canvas, x = 0, y = 0, width = canvas.width, height = canvas.height) {
  const { data } = canvas.getContext("2d", { willReadFrequently:true }).getImageData(x, y, width, height);
  const qr = window.jsQR(data, width, height, { inversionAttempts:"attemptBoth" });
  return qr?.data || "";
}
function acceptQR(text,grid=0) {
  if(!text)return false;
  try {
    const f=parseFrame(text);
    if(grid&&superLayout(f.total).grid!==grid)return false;
    return accept(text);
  }catch{return false;}
}
function cameraMode(){
  return $("camera-mode").value==="sheet"?"sheet":"close";
}
$("camera-mode").addEventListener("change",()=>{
  $("camera-box").dataset.mode=cameraMode();
  cameraTileCursor=0;cameraSweep=0;
  if(stream&&!decoded)status("decode-status",scanGuide());
});
function extraCameraCrops(w,h,size){
  const center=[Math.floor((w-size)/2),Math.floor((h-size)/2),size,size];
  const candidates=[[0,0,w,h], [0,0,size,size], [w-size,0,size,size],
    [0,h-size,size,size],[w-size,h-size,size,size]];
  const seen=new Set([center.join(":")]);
  return candidates.filter(v=>{const key=v.join(":");if(seen.has(key))return false;seen.add(key);return true;});
}
function sharpenGray(data,w,h){
  const gray=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]*77+data[i*4+1]*150+data[i*4+2]*29)>>8;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,v=gray[i],avg=(gray[i-1]+gray[i+1]+gray[i-w]+gray[i+w])/4;
    const n=Math.max(0,Math.min(255,v+.75*(v-avg)));
    data[i*4]=data[i*4+1]=data[i*4+2]=n;
  }
}
function scanCameraCrop(region,maxSide=1400,enhance=false){
  const [x,y,w,h]=region,ratio=Math.min(1,maxSide/Math.max(w,h));
  const cw=Math.max(1,Math.round(w*ratio)),ch=Math.max(1,Math.round(h*ratio));
  if(cameraCropCanvas.width!==cw||cameraCropCanvas.height!==ch){cameraCropCanvas.width=cw;cameraCropCanvas.height=ch;}
  const ctx=cameraCropCanvas.getContext("2d",{willReadFrequently:true});
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
  ctx.drawImage(cameraCanvas,x,y,w,h,0,0,cameraCropCanvas.width,cameraCropCanvas.height);
  const {data}=ctx.getImageData(0,0,cameraCropCanvas.width,cameraCropCanvas.height);
  if(enhance)sharpenGray(data,cameraCropCanvas.width,cameraCropCanvas.height);
  return window.jsQR(data,cameraCropCanvas.width,cameraCropCanvas.height,{inversionAttempts:"dontInvert"})?.data||"";
}
function tryNativeCamera(token){
  if(!nativeDetector||nativePending||decoded)return;
  nativePending=true;
  // The browser's own barcode reader may handle screen moiré better. This
  // path is optional; unsupported browsers continue with the local JS reader.
  let reading;
  try{reading=nativeDetector.detect(cameraCanvas)}catch{nativePending=false;return;}
  Promise.resolve(reading).then(codes=>{
    if(token===cameraToken&&stream&&!decoded)for(const code of codes){
      if(decoded)break;
      acceptQR(code.rawValue);
    }
  }).catch(()=>{}).finally(()=>{nativePending=false;});
}
function scanSuperTile(image,board,grid,index,sizes) {
  return readSuperTile(image,board,grid,index,window.jsQR,sizes);
}
function cameraFrame(time, token) {
  if (token !== cameraToken || !stream || decoded) return;
  const video = $("camera");
  if (video.readyState >= 2 && time - lastScanTime > 180) {
    lastScanTime = time;
    try {
      // Preserve the incoming resolution. Crop first, downsample second:
      // the code in the central aiming window must not be shrunk with the
      // rest of the camera image.
      const ratio = Math.min(1, 3200 / Math.max(video.videoWidth, video.videoHeight));
      const w=Math.max(1,Math.round(video.videoWidth*ratio)),h=Math.max(1,Math.round(video.videoHeight*ratio));
      if(cameraCanvas.width!==w||cameraCanvas.height!==h){cameraCanvas.width=w;cameraCanvas.height=h;}
      const ctx=cameraCanvas.getContext("2d",{willReadFrequently:true});
      ctx.drawImage(video,0,0,w,h);
      const size=Math.min(w,h);
      const center=[Math.floor((w-size)/2),Math.floor((h-size)/2),size,size];
      const before=receiver.frames.size;
      // Crucial: always try the single QR first. A false sheet detection
      // must never suppress reading a standalone code or a close-up sweep.
      acceptQR(scanCameraCrop(center,1600));
      if(!decoded&&receiver.frames.size===before&&cameraMode()==="sheet"){
        const image=ctx.getImageData(0,0,w,h),board=findSuperQR(image);
        if(board){
          const grid=board.grid;
          if(superTileSize(board,grid)>=220||grid===1){
            const cursor=cameraTileCursor++,i=cursor%(grid*grid);
            const sample=[600,720,900][Math.floor(cursor/(grid*grid))%3];
            acceptQR(scanSuperTile(image,board,grid,i,[sample]),grid);
          }
        }
      }
      if(!decoded&&receiver.frames.size===before){
        const crops=extraCameraCrops(w,h,size);
        const step=cameraSweep++;
        if(step%3===0){
          // Try the full view first; a portrait camera may have a code
          // slightly below or above the central square.
          acceptQR(scanCameraCrop([0,0,w,h],1800));
        } else if(step%3===1){
          acceptQR(scanCameraCrop(center,1152,true));
        } else if(crops.length){
          acceptQR(scanCameraCrop(crops[Math.floor(step/3)%crops.length],1600));
        }
        if(!decoded&&receiver.frames.size===before)tryNativeCamera(token);
      }
    } catch (error) { status("decode-status", error.message, true); stopCamera(); }
  }
  if (token === cameraToken && stream && !decoded) frameRequest = requestAnimationFrame(t => cameraFrame(t, token));
}
$("camera-toggle").addEventListener("click", async () => {
  if (stream || $("camera-toggle").textContent === "Cancel camera") { pauseCamera(); return; }
  if (!navigator.mediaDevices?.getUserMedia) { status("decode-status", "Camera unavailable. Use HTTPS or upload a QR image.", true); return; }
  pasteToken++;
  if (decoded) clearDecode();
  else receiveToken++;
  const token = ++cameraToken;
  $("camera-toggle").textContent = "Cancel camera";
  refreshScanProgress({waiting:true});
  try {
    const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode:{ideal:"environment"}, width:{ideal:3840}, height:{ideal:2160} }, audio:false });
    if (token !== cameraToken || activeMode !== "decode") { next.getTracks().forEach(t => t.stop()); return; }
    stream = next;
    // Request continuous autofocus where the physical camera exposes it.
    const track=next.getVideoTracks?.()[0];
    try{
      if(track?.getCapabilities?.().focusMode?.includes("continuous"))
        track.applyConstraints({advanced:[{focusMode:"continuous"}]}).catch(()=>{});
    }catch{}
    if(token!==cameraToken||!stream)return;
    nativeDetector=null;
    try{if(typeof window.BarcodeDetector==="function")nativeDetector=new window.BarcodeDetector({formats:["qr_code"]});}catch{}
    $("camera-box").dataset.mode=cameraMode();
    $("camera").srcObject = stream;
    $("camera-box").hidden = false;
    $("camera-toggle").textContent = "Stop camera";
    if(window.innerWidth&&window.innerWidth<600)$("camera-toggle").scrollIntoView?.({block:"start",behavior:"smooth"});
    await $("camera").play();
    if (token !== cameraToken) return;
    cameraTileCursor=0;cameraSweep=0;
    status("decode-status",scanGuide());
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
  refreshScanProgress({waiting:true});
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
        // Detect the four SuperQR fiducials and rectify each tile independently.
        let found = false,superFound=false;
        const fullScale=Math.min(1,4000/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*fullScale));
        canvas.height=Math.max(1,Math.round(image.height*fullScale));
        const fullCtx=canvas.getContext("2d",{willReadFrequently:true});
        fullCtx.drawImage(image,0,0,canvas.width,canvas.height);
        let raster=fullCtx.getImageData(0,0,canvas.width,canvas.height);
        const board=findSuperQR(raster);
        if(board){
          // The marker scale gives the likely grid dimension. If perspective or
          // blur changes that estimate, try the nearest alternative as well.
          for(const grid of board.grids.slice(0,2)){
            if(decoded||token!==receiveToken||found)break;
            for(let i=0;i<grid*grid&&!decoded&&token===receiveToken;i++){
              const value=scanSuperTile(raster,board,grid,i);
              if(acceptQR(value,grid)){found=true;superFound=true;}
              if(i%2===1)await new Promise(resolve=>setTimeout(resolve,0));
            }
          }
        }
        raster=null;canvas.width=canvas.height=1;
        // Compatibility with previously exported unmarked QR sheets.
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
                if (matchesSheet(frame.total,cols,rows)&&accept(value)) { found = true; }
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
          else status("decode-status", board ? "SuperQR found, but its codes are too small or blurry. Move closer, use the original PNG, or scan individual codes." : "Not a readable PaperByte image: " + safeName(file.name) + ". Try a sharper image or the original PNG.", true);
        }
        if (found && !decoded && token === receiveToken) status("decode-status", superFound ? "Some SuperQR codes are missing. Scan them up close or paste a sharper image; collected codes are retained." : "Some codes are missing. Paste the original PNG sheet or scan the remaining codes.", true);
      } finally { image.close?.(); }
    }
  } catch (error) { if (token === receiveToken) status("decode-status", error.message, true); }
  finally {
    if (token === receiveToken){
      $("scan-file").value="";
      if(!receiver.total&&!decoded)refreshScanProgress();
    }
  }
}
$("scan-file").addEventListener("change", () => {
  pasteToken++;
  scanImages([...$("scan-file").files]);
});
async function useDecodePaste({files, text}) {
  if (files.length) {
    status("decode-status", "Reading pasted image locally…");
    await scanImages(files);
  } else if (isPaperFrame(text)) {
    // Validate before replacing a successfully recovered file.
    try { parseFrame(text); } catch (error) { status("decode-status", error.message, true); return; }
    if (decoded) clearDecode();
    else { receiveToken++; stopCamera(); }
    accept(text);
  } else status("decode-status", "Paste a PaperByte PNG image or QR code.", true);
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
  scanSession.clear();
  lastCollected=-1;
  decoded = null;
  revoke("decoded");
  $("decoded-output").hidden = true;
  $("decoded-name").textContent = "";
  $("decoded-meta").textContent = "";
  $("decoded-image").hidden = true;
  $("decoded-image-hint").hidden = true;
  $("decoded-text").hidden = true;
  $("decoded-image").removeAttribute("src");
  $("decoded-text").textContent = "";
  refreshScanProgress();
  $("camera-toggle").textContent = "Start camera";
  $("scan-file").value = "";
  status("decode-status", "Waiting for a PaperByte image or QR code.");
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
document.addEventListener("visibilitychange", () => { if(document.hidden&&(stream||$("camera-toggle").textContent==="Cancel camera"))pauseCamera(); });
if(restored){
  showMode("decode");
  refreshScanProgress();
  $("camera-toggle").textContent="Resume camera";
  status("decode-status","Previous scan restored. "+scanGuide());
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(() => navigator.serviceWorker.ready).then(() => {
    $("offline-status").textContent = "Offline ready · No uploads";
  }).catch(() => { $("offline-status").textContent = "Local processing · Offline setup unavailable"; });
}
