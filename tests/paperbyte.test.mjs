import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import qrcode from "../public/labs/paperbyte/vendor/qrcode.mjs";
import { CHUNK_BYTES, MAX_CHUNKS, PRINT_CHUNK_BYTES, PRINT_MAX_CHUNKS, PRINT_BUDGET, PRINT_PREFIX, EASY_PREFIX, EASY_CHUNK_BYTES, EASY_BUDGET, printBudget, base45Encode, base45Decode, crc32, encodeFile, parseFrame, Receiver, pack } from "../public/labs/paperbyte/codec.mjs";

const file = (bytes, name="example.bin") => ({ name, mime:"application/octet-stream", bytes:new Uint8Array(bytes) });

test("Base45 standard examples and random roundtrips", () => {
  assert.equal(base45Encode(new TextEncoder().encode("AB")), "BB8");
  assert.equal(base45Encode(new TextEncoder().encode("Hello!!")), "%69 VD92EX0");
  for (let i = 0; i < 100; i++) {
    const bytes = new Uint8Array(randomBytes(i));
    assert.deepEqual(base45Decode(base45Encode(bytes)), bytes);
  }
  for (const s of ["A", "abc", "ZZZ", "ZZ"]) assert.throws(() => base45Decode(s));
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("Single QR holds exact bytes and preserves UTF-8 filename", () => {
  const original = file(randomBytes(100), "ảnh.png");
  const {frames} = encodeFile(original);
  assert.equal(frames.length, 1);
  const qr = qrcode(0, "M");
  qr.addData(frames[0], "Alphanumeric"); qr.make();
  assert.ok(qr.getModuleCount() <= 177);
  assert.deepEqual(new Receiver().add(frames[0]).file, original);
});

test("Maximum capacity codes fit QR M; out-of-order and duplicate frames recover", () => {
  const meta = pack(file([])).length;
  const original = file(randomBytes(CHUNK_BYTES * MAX_CHUNKS - meta));
  const {frames} = encodeFile(original);
  assert.equal(frames.length, MAX_CHUNKS);
  const qr = qrcode(0, "M");
  qr.addData(frames[0], "Alphanumeric"); qr.make();
  assert.ok(qr.getModuleCount() <= 177);
  const receiver = new Receiver();
  assert.equal(receiver.add(frames[31]).count, 1);
  assert.equal(receiver.add(frames[31]).count, 1);
  for (let i = 30; i > 0; i--) assert.equal(receiver.add(frames[i]).file, null);
  assert.deepEqual(receiver.add(frames[0]).file, original);
  assert.throws(() => encodeFile(file(randomBytes(CHUNK_BYTES * MAX_CHUNKS))));
});

test("Corruption, foreign file and invalid QR rejected", () => {
  const {frames} = encodeFile(file(randomBytes(5000)));
  const other = encodeFile(file(randomBytes(5000))).frames;
  const r = new Receiver();
  r.add(frames[0]);
  assert.throws(() => r.add(other[0]), /different file/);
  assert.throws(() => parseFrame("https://example.com"), /Not a PaperByte/);
  const packet = base45Decode(frames[1].slice(4));
  packet[8] ^= 1;
  r.add("PB1:" + base45Encode(packet));
  assert.throws(() => r.add(frames[2]), /Checksum failed/);
});

test("QR raster survives jsQR decode, including maximum-sized frame", async () => {
  const vm = await import("node:vm");
  const fs = await import("node:fs/promises");
  const sandbox = { module: { exports: {} }, exports: {}, Uint8ClampedArray, Uint8Array };
  vm.runInNewContext(await fs.readFile(new URL("../public/labs/paperbyte/vendor/jsQR.js", import.meta.url), "utf8"), sandbox);
  const scan = sandbox.module.exports;
  const original = file(randomBytes(5000));
  const { frames } = encodeFile(original);
  const receiver = new Receiver();
  let fileResult;
  for (const text of frames) {
    const qr = qrcode(0, "M");
    qr.addData(text, "Alphanumeric"); qr.make();
    const count = qr.getModuleCount();
    const tile = 640, scale = Math.floor((tile - 44) / (count + 8));
    const offsetX = Math.floor((tile - (count+8)*scale)/2) + 4 * scale;
    const offsetY = Math.floor((tile - 44 - (count+8)*scale)/2) + 4 * scale;
    const pixels = new Uint8ClampedArray(tile * tile * 4).fill(255);
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y,x)) {
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const i = ((offsetY+y*scale+dy)*tile + offsetX+x*scale+dx) * 4;
        pixels[i] = pixels[i+1] = pixels[i+2] = 0;
      }
    }
    const result = scan(pixels, tile, tile, { inversionAttempts:"dontInvert" });
    assert.ok(result, "QR detected");
    assert.equal(result.data, text);
    fileResult = receiver.add(result.data).file;
  }
  assert.deepEqual(fileResult, original);
});

test("Clipboard paste handles direct image files, item fallback, and Unicode notes", async () => {
  const {fromPaste} = await import("../public/labs/paperbyte/clipboard.mjs");
  const photo = new File([Uint8Array.of(137, 80, 78, 71)], "copied.png", {type:"image/png"});
  assert.deepEqual(fromPaste({files:[photo],items:[],getData:()=>"ignored text"}), {files:[photo],text:"ignored text"});
  assert.deepEqual(fromPaste({files:[],items:[{kind:"string"},{kind:"file",getAsFile:()=>photo}],getData:()=>""}), {files:[photo],text:""});
  assert.deepEqual(fromPaste({files:[],items:[],getData:()=>"Xin chào 🪼"}), {files:[],text:"Xin chào 🪼"});
});

test("Explicit clipboard read prefers PNG, supports plain text and rejects unavailable access", async () => {
  const {readClipboard} = await import("../public/labs/paperbyte/clipboard.mjs");
  const blob = new Blob([Uint8Array.of(1,2,3)], {type:"image/png"});
  const content = await readClipboard({read:async()=>[
    {types:["text/html","image/png","text/plain"],getType:async mime=>{assert.equal(mime,"image/png");return blob}},
    {types:["text/plain"],getType:async()=>new Blob(["note"],{type:"text/plain"})},
  ]});
  assert.equal(content.files[0].name,"clipboard-1.png");
  assert.equal(content.files[0].type,"image/png");
  assert.deepEqual(new Uint8Array(await content.files[0].arrayBuffer()),new Uint8Array([1,2,3]));
  assert.equal(content.text,"note");
  await assert.rejects(readClipboard({}),/unavailable/);
});

test("Decoder accepts consecutive pastes without reload; Clear cancels a partial file", async () => {
  const nodes = new Map();
  class Node extends EventTarget {
    constructor() {
      super();
      this.dataset = {};
      this.hidden = true;
      this.textContent = "";
      this.files = [];
      this.value = "";
      this.children = [];
    }
    setAttribute() {}
    removeAttribute() {}
    append(...children){this.children.push(...children)}
    replaceChildren(...children){this.children=children}
  }
  const doc = new EventTarget();
  doc.getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, new Node());
    return nodes.get(id);
  };
  doc.createElement = () => new Node();
  const globals = {document:doc, window:new EventTarget(), cancelAnimationFrame:()=>{}};
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]));
  Object.assign(globalThis, globals);
  try {
    await import("../public/labs/paperbyte/app.mjs");
    const get = doc.getElementById;
    const click = id => get(id).dispatchEvent(new Event("click"));
    const paste = text => {
      const event = new Event("paste", {cancelable:true});
      Object.defineProperty(event, "clipboardData", {value:{files:[],items:[],getData:()=>text}});
      doc.dispatchEvent(event);
    };
    const note = text => encodeFile({name:"note.txt", mime:"text/plain", bytes:new TextEncoder().encode(text)}).frames;
    click("decode-tab");
    paste(note("first")[0]);
    assert.equal(get("decoded-text").textContent,"first");
    paste(note("second")[0]);
    assert.equal(get("decoded-text").textContent,"second");
    assert.equal(get("decoded-output").hidden,false);
    paste("PB1:bad");
    assert.equal(get("decoded-text").textContent,"second");
    const multi = note("x".repeat(CHUNK_BYTES+10));
    paste(multi[0]);
    assert.equal(get("decoded-output").hidden,true);
    assert.equal(get("progress-label").textContent,"1/2 codes");
    assert.equal(get("scan-percent").textContent,"50%");
    assert.deepEqual(get("scan-grid").children.map(n=>n.dataset.state),["done","missing","empty","empty"]);
    paste(multi[0]);
    assert.equal(get("progress-label").textContent,"1/2 codes");
    paste(multi[1]);
    assert.equal(get("decoded-text").textContent,"x".repeat(CHUNK_BYTES+10));
    assert.equal(get("scan-percent").textContent,"100%");
    assert.equal(get("scan-cache-status").textContent,"All codes verified");
    paste(multi[0]);
    click("reset-receiver");
    assert.equal(get("decoded-output").hidden,true);
    assert.equal(get("progress-label").textContent,"0 codes");
    assert.equal(get("decoded-text").textContent,"");
    paste(note("after clear")[0]);
    assert.equal(get("decoded-text").textContent,"after clear");
    const printed=encodeFile({name:"note.txt",mime:"text/plain",bytes:new TextEncoder().encode("print-friendly")},{print:true});
    paste(printed.frames[0]);
    assert.equal(get("decoded-text").textContent,"print-friendly");
  } finally {
    for (const [key,descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});

test("Photo fitting uses the full 32-QR budget including UTF-8 metadata", async () => {
  const {imageBudget, candidateSizes, fitQuality, visualLoss} = await import("../public/labs/paperbyte/photo.mjs");
  const name = "ảnh đẹp.webp", mime = "image/webp";
  const budget = imageBudget(name,mime);
  assert.equal(pack({name,mime,bytes:new Uint8Array(budget)}).length, CHUNK_BYTES*MAX_CHUNKS);
  assert.equal(encodeFile({name,mime,bytes:new Uint8Array(budget)}).frames.length,32);
  assert.throws(() => pack({name,mime,bytes:new Uint8Array(budget+1)}),/too large/);
  assert.deepEqual(candidateSizes(6000,4000)[0], [1600,1067]);
  assert.deepEqual(candidateSizes(90,120), [[90,120]]);
  const fit = await fitQuality(async q => ({size:Math.round(q*1000)}), 700);
  assert.ok(fit.size <= 700 && fit.size > 680);
  assert.equal(await fitQuality(async () => null,700),null);
  const reference = Uint8ClampedArray.from({length:16*16*4},(_,i)=>i%4===3 ? 255 : i%8===0 ? 20 : 200);
  assert.equal(visualLoss(reference,reference,16,16),0);
  assert.ok(visualLoss(reference,new Uint8ClampedArray(reference.length),16,16)>0);
});

test("32-code sheet fits a compact grid and recognizes both old and resized exports", async () => {
  const {sheetLayout,sheetCandidates,matchesSheet,SCAN_TILE} = await import("../public/labs/paperbyte/sheet.mjs");
  assert.deepEqual(sheetLayout(32),{cols:6,rows:6});
  assert.deepEqual(sheetLayout(32,true),{cols:4,rows:8});
  assert.deepEqual(sheetCandidates(6*SCAN_TILE,6*SCAN_TILE)[0],{cols:6,rows:6});
  assert.deepEqual(sheetCandidates(2560,5120)[0],{cols:4,rows:8});
  assert.ok(sheetCandidates(3000,3000).some(g=>g.cols===6&&g.rows===6));
  assert.ok(matchesSheet(32,4,8));
  assert.ok(matchesSheet(32,6,6));
  assert.ok(!matchesSheet(32,2,2));
  assert.throws(()=>sheetLayout(33));
});

test("Pixel carrier round-trips original data, filename and MIME without QR limits", async () => {
  const {encodePixels,decodePixels,isPixelCarrier,MAX_FILE_BYTES,MAX_SIDE} = await import("../public/labs/paperbyte/pixels.mjs");
  for (const length of [0,1,123,65537,1_000_000,MAX_FILE_BYTES]) {
    const original = {...file(randomBytes(length),"ảnh bí mật.jpg"), mime:"image/jpeg"};
    const carrier = encodePixels(original,0x12345678);
    assert.ok(isPixelCarrier(carrier.data.subarray(0,12)));
    assert.equal(carrier.width,carrier.height);
    assert.ok(carrier.width<=MAX_SIDE);
    assert.equal(carrier.data.length,carrier.width*carrier.height*4);
    assert.deepEqual(decodePixels(carrier),original);
  }
  assert.throws(()=>encodePixels(file(new Uint8Array(MAX_FILE_BYTES+1)),1),/20 MiB/);
});

test("Pixel whitening changes carrier appearance but not recovered bytes", async () => {
  const {encodePixels,decodePixels} = await import("../public/labs/paperbyte/pixels.mjs");
  const original = file(new Uint8Array(2000));
  const a = encodePixels(original,123), b = encodePixels(original,456);
  assert.notDeepEqual(a.data,b.data);
  const rgb = new Set(a.data.filter((_,i)=>i%4!==3));
  assert.ok(rgb.size>240);
  for(let i=3;i<a.data.length;i+=4) assert.equal(a.data[i],255);
  assert.deepEqual(decodePixels(a),original);
  assert.deepEqual(decodePixels(b),original);
});

test("Pixel decoder rejects changed payload or dimensions and ignores unrelated images", async () => {
  const {encodePixels,decodePixels} = await import("../public/labs/paperbyte/pixels.mjs");
  const original = file(randomBytes(10000));
  const carrier = encodePixels(original,123);
  const damaged = {...carrier,data:new Uint8ClampedArray(carrier.data)};
  damaged.data[100]^=1;
  assert.throws(()=>decodePixels(damaged),/damaged/);
  assert.throws(()=>decodePixels({...carrier,width:carrier.width+1}),/damaged/);
  const bogusLength = {...carrier,data:new Uint8ClampedArray(carrier.data)};
  bogusLength.data[16+Math.floor(16/3)]=255;
  assert.throws(()=>decodePixels(bogusLength),/damaged/);
  assert.equal(decodePixels({width:64,height:64,data:new Uint8ClampedArray(64*64*4)}),null);
});

test("Monochrome PNG stores true one-bit grayscale pixels and valid lossless data", async () => {
  const {encodeMonoPng,ditherRows,monoBudget} = await import("../public/labs/paperbyte/monochrome.mjs");
  const {inflateSync} = await import("node:zlib");
  const width=13,height=5,data=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){const n=i%2?255:0;data.set([n,n,n,255],i*4)}
  const picture={width,height,data};
  const expected=ditherRows(picture);
  assert.equal(expected.length,(1+Math.ceil(width/8))*height);
  for(const compress of [true,false]){
    const png=await encodeMonoPng(picture,{compress});
    assert.deepEqual([...png.slice(0,8)],[137,80,78,71,13,10,26,10]);
    const view=new DataView(png.buffer);
    assert.equal(view.getUint32(16),width);assert.equal(view.getUint32(20),height);
    assert.equal(png[24],1);assert.equal(png[25],0);
    const idats=[];
    for(let pos=8;pos<png.length;){
      const n=view.getUint32(pos),type=new TextDecoder().decode(png.subarray(pos+4,pos+8));
      assert.equal(crc32(png.subarray(pos+4,pos+8+n)),view.getUint32(pos+8+n));
      if(type==="IDAT")idats.push(png.subarray(pos+8,pos+8+n));
      pos+=12+n;
    }
    assert.deepEqual(new Uint8Array(inflateSync(Buffer.concat(idats))),expected);
    const photo={name:"test-mono.png",mime:"image/png",bytes:png};
    assert.ok(png.length<=monoBudget(photo.name));
    assert.deepEqual(new Receiver().add(encodeFile(photo).frames[0]).file,photo);
  }
});

test("Monochrome fitter preserves aspect ratio, chooses near-maximum fitting size and never upscales", async () => {
  const {fitMono} = await import("../public/labs/paperbyte/monochrome.mjs");
  const fit=await fitMono(2000,1000,1000,async(w,h)=>new Uint8Array(Math.ceil(w*h/100)));
  assert.ok(fit.bytes.length<=1000);
  assert.ok(fit.width>=435&&fit.width<=448);
  assert.ok(Math.abs(fit.width/fit.height-2)<.02);
  const small=await fitMono(50,40,1000,async()=>new Uint8Array(5));
  assert.deepEqual([small.width,small.height],[50,40]);
});

function superRaster(frames,paint,layout){
  const {side}=layout(frames.length);
  const data=new Uint8ClampedArray(side*side*4).fill(255);
  let circle,black=false;
  const rect=(x,y,w,h,v)=>{
    for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++){
      const j=(yy*side+xx)*4;data[j]=data[j+1]=data[j+2]=v;
    }
  };
  const ctx={
    set fillStyle(color){black=color==="#000";},
    fillRect(x,y,w,h){rect(x,y,w,h,black?0:255);},
    beginPath(){circle=null;},arc(x,y,r){circle={x,y,r};},
    fill(){
      const {x,y,r}=circle;
      for(let yy=y-r;yy<y+r;yy++)for(let xx=x-r;xx<x+r;xx++)
        if((xx+.5-x)**2+(yy+.5-y)**2<r*r)rect(xx,yy,1,1,black?0:255);
    },
    drawImage({qr},x,y,w,h){
      const count=qr.getModuleCount(),scale=w/(count+8);
      assert.equal(scale,Math.floor(scale));
      for(let yy=0;yy<count;yy++)for(let xx=0;xx<count;xx++)if(qr.isDark(yy,xx))
        rect(x+(xx+4)*scale,y+(yy+4)*scale,scale,scale,0);
    }
  };
  const codes=frames.map(text=>{
    const qr=qrcode(0,(text.startsWith(PRINT_PREFIX)||text.startsWith(EASY_PREFIX))?"Q":"M");qr.addData(text,"Alphanumeric");qr.make();
    return {qr,width:(qr.getModuleCount()+8)*3};
  });
  paint(ctx,codes);
  return {data,width:side,height:side};
}
function perspectivePhoto(image,side){
  // Invert a synthetic projective camera transform, including rotation,
  // keystone, surrounding gray background, reduced contrast and resampling.
  const width=Math.round(side*1.2),height=Math.round(side*1.16);
  const data=new Uint8ClampedArray(width*height*4).fill(255);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x-side*.08)/side,v=(y-side*.19)/side;
    const a=1-.10*u,b=.22-.12*u,c=-.16-.10*v,d=1-.12*v;
    const det=a*d-b*c,xx=(u*d-b*v)/det,yy=(a*v-u*c)/det;
    const pos=(y*width+x)*4;
    const sx=Math.floor(xx*image.width),sy=Math.floor(yy*image.height);
    const light=sx>=0&&sy>=0&&sx<image.width&&sy<image.height?image.data[(sy*image.width+sx)*4]*.81+24:170;
    data[pos]=data[pos+1]=data[pos+2]=light;
  }
  return {data,width,height};
}
function testBytes(size){
  let seed=0x7c2b941a;
  return Uint8Array.from({length:size},()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed&255;});
}
async function loadQrScanner(){
  const vm=await import("node:vm"),fs=await import("node:fs/promises");
  const context={module:{exports:{}},exports:{},Uint8ClampedArray,Uint8Array};
  vm.runInNewContext(await fs.readFile(new URL("../public/labs/paperbyte/vendor/jsQR.js",import.meta.url),"utf8"),context);
  return context.module.exports;
}
test("SuperQR locates and decodes all 32 maximum-density codes from a single PNG", async()=>{
  const {superLayout,paintSuperQR,findSuperQR,readSuperTile}=await import("../public/labs/paperbyte/superqr.mjs");
  const scan=await loadQrScanner(),original=file(testBytes(CHUNK_BYTES*MAX_CHUNKS-pack(file([])).length));
  const {frames}=encodeFile(original),image=superRaster(frames,paintSuperQR,superLayout);
  assert.equal(image.width,3888);
  for(let n=1;n<=32;n++)assert.equal(superLayout(n).grid,Math.ceil(Math.sqrt(n)));
  const board=findSuperQR(image);assert.ok(board,"four fiducials found");assert.equal(board.grid,6);
  const receiver=new Receiver();let result;
  for(let i=0;i<32;i++){
    const value=readSuperTile(image,board,board.grid,i,scan);
    assert.ok(value,"tile "+i+" detected");result=receiver.add(value);
  }
  assert.deepEqual(result.file,original);
});
test("SuperQR rectifies a rotated, smaller perspective photo and recovers all data",async()=>{
  const {superLayout,paintSuperQR,findSuperQR,readSuperTile}=await import("../public/labs/paperbyte/superqr.mjs");
  const scan=await loadQrScanner(),original=file(testBytes(6300)),{frames}=encodeFile(original);
  const raster=superRaster(frames,paintSuperQR,superLayout),photo=perspectivePhoto(raster,1320);
  const board=findSuperQR(photo);assert.ok(board,"fiducials found through perspective and resampling");assert.equal(board.grid,2);
  const receiver=new Receiver();let result;
  for(let i=0;i<4;i++){
    const value=readSuperTile(photo,board,board.grid,i,scan);
    assert.ok(value,"perspective tile "+i+" detected");result=receiver.add(value);
  }
  assert.deepEqual(result.file,original);
  assert.equal(findSuperQR({width:200,height:200,data:new Uint8ClampedArray(200*200*4).fill(255)}),null);
});

test("PB3 has an exact 16-packet budget and QR Q modules large enough for A4",()=>{
  const original=file(testBytes(printBudget("example.bin","application/octet-stream")));
  const {frames}=encodeFile(original,{print:true});
  assert.equal(PRINT_BUDGET,9216);
  assert.equal(frames.length,PRINT_MAX_CHUNKS);
  assert.equal(parseFrame(frames[0]).bytes.length,PRINT_CHUNK_BYTES);
  assert.ok(frames.every(v=>v.startsWith(PRINT_PREFIX)));
  const qr=qrcode(0,"Q");qr.addData(frames[0],"Alphanumeric");qr.make();
  assert.equal(qr.getModuleCount(),109);
  assert.equal(Math.floor(600/(qr.getModuleCount()+8)),5);
  assert.throws(()=>encodeFile(file(testBytes(original.bytes.length+1)),{print:true}),/16 printable QR/);
  const receiver=new Receiver();
  receiver.add(frames[0]);
  assert.throws(()=>receiver.add(encodeFile(original).frames[0]),/different file/);
  let result;
  for(const text of frames.slice(1).reverse())result=receiver.add(text);
  assert.deepEqual(result.file,original);
  const invalid=base45Decode(frames[0].slice(4));new DataView(invalid.buffer).setUint16(4,17);
  assert.throws(()=>parseFrame(PRINT_PREFIX+base45Encode(invalid)),/Invalid packet/);
});

test("Print grayscale photo candidates preserve aspect ratio and alpha compositing",async()=>{
  const {grayscale,printPhotoSizes,fitQuality}=await import("../public/labs/paperbyte/photo.mjs");
  const data=new Uint8ClampedArray([255,0,0,255,0,0,0,0,255,255,255,200]);
  assert.deepEqual([...grayscale(data)],[76,76,76,255,255,255,255,255,255,255,255,255]);
  const sizes=printPhotoSizes(4096,2048);
  assert.deepEqual(sizes[0],[1024,512]);assert.deepEqual(sizes.at(-1),[32,16]);
  assert.deepEqual(printPhotoSizes(10,8),[[10,8]]);
  const result=await fitQuality(async quality=>({size:Math.round(quality*10000)}),6000,{low:.22,high:.95,steps:4});
  assert.ok(result.size<=6000&&result.size>5000);
});

test("A4 4×4 SuperQR recovers 16/16 Q-level codes after downsampling and perspective",async()=>{
  const {superLayout,paintSuperQR,findSuperQR,readSuperTile}=await import("../public/labs/paperbyte/superqr.mjs");
  const scan=await loadQrScanner(),original=file(testBytes(printBudget("example.bin","application/octet-stream")));
  const {frames}=encodeFile(original,{print:true});
  const originalSheet=superRaster(frames,paintSuperQR,superLayout);
  assert.equal(originalSheet.width,2688);
  const photo=perspectivePhoto(originalSheet,2000);
  const board=findSuperQR(photo);assert.ok(board);assert.equal(board.grid,4);
  const receiver=new Receiver();
  let result;
  for(let i=0;i<16;i++){
    const value=readSuperTile(photo,board,board.grid,i,scan);
    assert.ok(value,"print tile "+i+" detected");result=receiver.add(value);
  }
  assert.deepEqual(result.file,original);
});

function fakeStorage(){
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)};
}

test("Scan cache deduplicates out-of-order packets, restores after reload and clears after completion",async()=>{
  const {ScanSession,SCAN_CACHE_KEY}=await import("../public/labs/paperbyte/scan-session.mjs");
  const storage=fakeStorage(),original=file(testBytes(8000)),{frames}=encodeFile(original,{print:true});
  const scan=new ScanSession(storage);
  assert.equal(scan.restore(),false);
  assert.equal(scan.add(frames[12]).count,1);
  assert.equal(scan.add(frames[3]).count,2);
  assert.equal(scan.add(frames[12]).duplicate,true);
  assert.equal(scan.receiver.frames.size,2);
  const other=encodeFile(file(testBytes(1200),"other.bin"),{print:true});
  assert.throws(()=>scan.add(other.frames[0]),/different file/);
  assert.equal(JSON.parse(storage.getItem(SCAN_CACHE_KEY)).length,2);
  const resumed=new ScanSession(storage);
  assert.equal(resumed.restore(),true);
  assert.deepEqual([...resumed.receiver.frames.keys()],[12,3]);
  assert.equal(resumed.saved,true);
  let result;
  for(let i=0;i<frames.length;i++)if(i!==12&&i!==3)result=resumed.add(frames[i]);
  assert.deepEqual(result.file,original);
  assert.equal(storage.getItem(SCAN_CACHE_KEY),null);
  assert.equal(resumed.receiver.frames.size,frames.length);
  resumed.clear();assert.equal(resumed.receiver.frames.size,0);
});

test("Scan cache handles blocked storage, malformed snapshots, Clear and failed verification",async()=>{
  const {ScanSession,SCAN_CACHE_KEY}=await import("../public/labs/paperbyte/scan-session.mjs");
  const {frames}=encodeFile(file(testBytes(800)),{print:true});
  const memory=new ScanSession({getItem(){throw Error("blocked")},setItem(){throw Error("blocked")},removeItem(){throw Error("blocked")}});
  assert.equal(memory.restore(),false);
  assert.equal(memory.add(frames[0]).count,1);
  assert.equal(memory.saved,false);
  assert.ok(memory.add(frames[1]).file);
  const storage=fakeStorage(),scan=new ScanSession(storage);
  storage.setItem(SCAN_CACHE_KEY,JSON.stringify([frames[0],frames[0]]));
  assert.equal(scan.restore(),false);assert.equal(storage.getItem(SCAN_CACHE_KEY),null);
  scan.add(frames[0]);
  const damaged=base45Decode(frames[1].slice(4));damaged[8]^=1;
  assert.throws(()=>scan.add(PRINT_PREFIX+base45Encode(damaged)),/Checksum failed/);
  assert.equal(scan.receiver.frames.size,1);
  assert.equal(JSON.parse(storage.getItem(SCAN_CACHE_KEY)).length,1);
  assert.ok(scan.add(frames[1]).file);
  scan.clear();assert.equal(storage.getItem(SCAN_CACHE_KEY),null);
});

test("Live camera progress survives duplicate frames, pause, resume and tab reload",async()=>{
  const {SCAN_CACHE_KEY}=await import("../public/labs/paperbyte/scan-session.mjs");
  const storage=fakeStorage(),frames=encodeFile({name:"camera.txt",mime:"text/plain",bytes:new TextEncoder().encode("x".repeat(2000))},{print:true}).frames;
  assert.equal(frames.length,4);
  const keys=["document","window","navigator","sessionStorage","requestAnimationFrame","cancelAnimationFrame"];
  const prior=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let raf=null,clock=0,queue=[],stops=0;
  class Node extends EventTarget {
    constructor(){super();this.dataset={};this.hidden=true;this.textContent="";this.value="";this.children=[];this.files=[];this.readyState=2;this.videoWidth=640;this.videoHeight=480;}
    setAttribute(){} removeAttribute(key){delete this[key]}
    append(...items){this.children.push(...items)} replaceChildren(...items){this.children=items}
    async play(){}
    getContext(){return {drawImage(){},getImageData(_x,_y,w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(255)}}}}
  }
  function install(){
    const doc=new EventTarget(),nodes=new Map();
    doc.getElementById=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
    doc.createElement=()=>new Node();
    const win=new EventTarget();win.jsQR=()=>{const data=queue.shift();return data?{data}:null};
    const nav={mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stops++}}]})}};
    for(const [key,value] of Object.entries({document:doc,window:win,navigator:nav,sessionStorage:storage,
      requestAnimationFrame:cb=>{raf=cb;return 1},cancelAnimationFrame:()=>{raf=null}}))
      Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    return doc.getElementById;
  }
  const step=(...values)=>{
    queue=values;assert.ok(raf,"camera scheduled a frame");
    const callback=raf;raf=null;clock+=400;callback(clock);
  };
  const click=async(get,id)=>{get(id).dispatchEvent(new Event("click"));await new Promise(resolve=>setTimeout(resolve,0))};
  try{
    let get=install();
    await import("../public/labs/paperbyte/app.mjs?camera-first");
    await click(get,"decode-tab");await click(get,"camera-toggle");
    assert.equal(get("scan-progress").hidden,false);
    assert.equal(get("progress-label").textContent,"0 codes");
    step(frames[2]);
    assert.equal(get("camera-counter").textContent,"1/4 · 25%");
    assert.equal(get("scan-grid").children[2].dataset.state,"done");
    step(frames[2],frames[0]); // duplicate centre; new QR in the alternate crop
    assert.equal(get("progress-label").textContent,"2/4 codes");
    assert.equal(JSON.parse(storage.getItem(SCAN_CACHE_KEY)).length,2);
    await click(get,"camera-toggle");
    assert.equal(get("camera-toggle").textContent,"Resume camera");
    assert.equal(get("progress-label").textContent,"2/4 codes");
    assert.ok(stops>0);
    get=install(); // same sessionStorage, fresh app/DOM
    await import("../public/labs/paperbyte/app.mjs?camera-restored");
    assert.equal(get("decode-panel").hidden,false);
    assert.equal(get("progress-label").textContent,"2/4 codes");
    assert.equal(get("camera-toggle").textContent,"Resume camera");
    assert.deepEqual(get("scan-grid").children.map(x=>x.dataset.state),["done","missing","done","missing"]);
    await click(get,"camera-toggle");
    step(frames[3]);
    assert.equal(get("scan-percent").textContent,"75%");
    step(frames[1]);
    assert.equal(get("scan-percent").textContent,"100%");
    assert.equal(get("decoded-text").textContent,"x".repeat(2000));
    assert.equal(storage.getItem(SCAN_CACHE_KEY),null);
    assert.equal(get("scan-cache-status").textContent,"All codes verified");
    assert.equal(get("camera-box").hidden,true);
    await click(get,"reset-receiver");
    assert.equal(get("scan-progress").hidden,true);
    assert.equal(get("scan-grid").children.length,0);
  }finally{
    for(const [key,descriptor] of Object.entries(prior)){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
    }
  }
});

test("Easy scan PB4 uses 16 lower-density Q-level QR codes and preserves compatibility",()=>{
  const original=file(testBytes(printBudget("example.bin","application/octet-stream",{easy:true})));
  const {frames}=encodeFile(original,{print:true,easy:true});
  assert.equal(EASY_BUDGET,5120);
  assert.equal(frames.length,16);
  assert.equal(parseFrame(frames[0]).bytes.length,EASY_CHUNK_BYTES);
  assert.ok(frames.every(s=>s.startsWith(EASY_PREFIX)));
  const qr=qrcode(0,"Q");qr.addData(frames[0],"Alphanumeric");qr.make();
  assert.equal(qr.getModuleCount(),85);
  assert.equal(Math.floor(600/(qr.getModuleCount()+8)),6);
  assert.throws(()=>encodeFile(file(testBytes(original.bytes.length+1)),{easy:true}),/5 KiB/);
  const r=new Receiver();let result;
  for(const frame of frames.reverse())result=r.add(frame);
  assert.deepEqual(result.file,original);
});

test("Easy scan 4×4 sheet recovers all sixteen codes from a lower-resolution warped image",async()=>{
  const {superLayout,paintSuperQR,findSuperQR,readSuperTile}=await import("../public/labs/paperbyte/superqr.mjs");
  const scan=await loadQrScanner(),original=file(testBytes(printBudget("example.bin","application/octet-stream",{easy:true})));
  const {frames}=encodeFile(original,{easy:true});
  const raster=superRaster(frames,paintSuperQR,superLayout),photo=perspectivePhoto(raster,1600);
  const board=findSuperQR(photo);assert.ok(board);assert.equal(board.grid,4);
  const receiver=new Receiver();let result;
  for(let i=0;i<16;i++){
    const value=readSuperTile(photo,board,4,i,scan);
    assert.ok(value,"easy tile "+i+" detected");result=receiver.add(value);
  }
  assert.deepEqual(result.file,original);
});

test("Camera reads a real close-up QR even with a small unrelated SuperQR marker pattern in view",async()=>{
  const {superLayout,paintSuperQR,findSuperQR}=await import("../public/labs/paperbyte/superqr.mjs");
  const scan=await loadQrScanner(),original=file(testBytes(1200));
  const {frames}=encodeFile(original,{print:true});
  const symbol=superRaster([frames[0]],paintSuperQR,superLayout);
  const smallSheet=superRaster(frames,paintSuperQR,superLayout);
  // Emulate the user's laptop: small sheet above a large standalone code,
  // a portrait camera, and the large code below the centre of the sensor.
  const width=720,height=1280,data=new Uint8ClampedArray(width*height*4).fill(32);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  function blit(src,sx,sy,sw,sh,dx,dy,dw,dh,blank=false){
    for(let y=0;y<dh;y++)for(let x=0;x<dw;x++){
      const xx=sx+Math.floor(x*sw/dw),yy=sy+Math.floor(y*sh/dh),j=(yy*src.width+xx)*4,k=((dy+y)*width+dx+x)*4;
      const v=blank&&xx>=144&&xx<src.width-144&&yy>=144&&yy<src.height-144?255:src.data[j];
      data[k]=data[k+1]=data[k+2]=v;
    }
  }
  blit(smallSheet,0,0,smallSheet.width,smallSheet.height,130,30,460,460,true);
  blit(symbol,144,144,600,600,100,690,520,520);
  const picture={width,height,data};
  const board=findSuperQR(picture);
  assert.ok(board,"small marker pattern is detected in the simulated camera view");
  const keys=["document","window","navigator","sessionStorage","requestAnimationFrame","cancelAnimationFrame"];
  const prior=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let raf=null,clock=0;
  class Node extends EventTarget{
    constructor(){super();this.dataset={};this.hidden=true;this.textContent="";this.children=[];this.value="";this.files=[];this.readyState=2;this.videoWidth=width;this.videoHeight=height;this.width=1;this.height=1;}
    setAttribute(){} removeAttribute(k){delete this[k]}
    append(...c){this.children.push(...c)} replaceChildren(...c){this.children=c}
    async play(){}
    getContext(){
      const canvas=this;
      return {drawImage(src,...args){
        const im=src.raster||picture;
        let sx=0,sy=0,sw=im.width,sh=im.height;
        if(args.length===8)[sx,sy,sw,sh]=args;
        const w=canvas.width,h=canvas.height,out=new Uint8ClampedArray(w*h*4);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const from=((sy+Math.floor(y*sh/h))*im.width+sx+Math.floor(x*sw/w))*4;
          out.set(im.data.subarray(from,from+4),(y*w+x)*4);
        }
        canvas.raster={width:w,height:h,data:out};
      },getImageData(_x,_y,w,h){return canvas.raster||{width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(255)}}};
    }
  }
  const doc=new EventTarget(),nodes=new Map();
  doc.getElementById=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
  doc.createElement=()=>new Node();
  const win=new EventTarget();win.jsQR=scan;
  const nav={mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}};
  for(const [key,value] of Object.entries({document:doc,window:win,navigator:nav,sessionStorage:fakeStorage(),requestAnimationFrame:cb=>{raf=cb;return 1},cancelAnimationFrame:()=>{raf=null}}))
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  try{
    await import("../public/labs/paperbyte/app.mjs?real-close-up");
    const get=doc.getElementById;
    get("camera-mode").value="sheet"; // even in sheet mode, close-up fallback must run
    get("decode-tab").dispatchEvent(new Event("click"));
    get("camera-toggle").dispatchEvent(new Event("click"));
    await new Promise(r=>setTimeout(r,0));
    for(let i=0;i<6&&get("progress-label").textContent==="0 codes";i++){
      assert.ok(raf);const cb=raf;raf=null;clock+=400;cb(clock);
    }
    assert.equal(get("progress-label").textContent,"1/"+frames.length+" codes");
    assert.equal(get("scan-grid").children[0].dataset.state,"done");
    get("camera-toggle").dispatchEvent(new Event("click"));
  }finally{
    for(const [key,descriptor] of Object.entries(prior)){
      if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
    }
  }
});
