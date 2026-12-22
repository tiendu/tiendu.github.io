// A retained frame tracks changes per glyph, and repaints only affected
// rectangular regions when the background is stable. Regions have padding
// for glyph overhang; clipping means an unchanged neighbor stays identical.
export class RetainedPaint {
  constructor(){this.previous=[];this.key=null;this.stats={tiles:0,total:0,glyphs:0};}
  reset(){this.previous=[];this.key=null;}
  regions(layers,width,height,left,top,key,forceFull=false){
    const step=48,cols=Math.ceil(width/step),rows=Math.ceil(height/step),dirty=new Uint8Array(cols*rows);
    const full=forceFull||this.key!==key||this.previous.length!==layers.length;
    if(full)dirty.fill(1);
    for(let l=0;l<layers.length;l++){
      const layer=layers[l],{cells,cols:stride,cellW,cellH}=layer;
      const before=this.previous[l]??[];
      if(!full)for(let i=0;i<cells.length;i++){
        const a=cells[i],b=before[i];
        if(a===b||a?.char===b?.char&&a?.color===b?.color)continue;
        const x=left+(i%stride+.5)*cellW,y=top+(Math.floor(i/stride)+.5)*cellH;
        const pad=Math.ceil(layer.font*.75+1);
        for(let ty=Math.max(0,Math.floor((y-pad)/step));ty<=Math.min(rows-1,Math.floor((y+pad)/step));ty++)
          for(let tx=Math.max(0,Math.floor((x-pad)/step));tx<=Math.min(cols-1,Math.floor((x+pad)/step));tx++)dirty[ty*cols+tx]=1;
      }
      this.previous[l]=cells.slice();
    }
    this.key=key;
    const count=dirty.reduce((sum,v)=>sum+v,0);
    this.stats={tiles:count,total:dirty.length,glyphs:0};
    if(count===0)return [];
    // One full paint is cheaper when most of the scene has changed.
    if(count>=dirty.length*.36)return [{x:0,y:0,w:width,h:height,full:true}];
    const regions=[],active=new Map();
    for(let y=0;y<rows;y++){
      const next=new Map();
      for(let x=0;x<cols;){
        if(!dirty[y*cols+x]){x++;continue;}
        const start=x;while(x<cols&&dirty[y*cols+x])x++;
        const key=start+":"+x,section=active.get(key),h=Math.min(step,height-y*step);
        if(section){section.h+=h;next.set(key,section);}
        else{
          const region={x:start*step,y:y*step,w:Math.min(width,x*step)-start*step,h,full:false};
          regions.push(region);next.set(key,region);
        }
      }
      active.clear();for(const [k,v] of next)active.set(k,v);
    }
    return regions;
  }
}


// Color-independent glyph masks. The only image data comes from rasterizing
// the actual monospace ASCII font. A single opaque pixel buffer avoids
// thousands of text shaping calls and expensive canvas-to-canvas uploads.
export class GlyphMaskPainter {
  constructor(canvas,ctx){
    this.canvas=canvas;this.ctx=ctx;this.masks=new Map();this.colors=new Map();
    this.enabled=Boolean(canvas.ownerDocument?.createElement&&typeof ctx?.createImageData==="function"&&typeof ctx?.putImageData==="function");
    this.stats={frames:0,glyphs:0};
  }
  reset(){this.masks.clear();this.colors.clear();this.image=null;this.background=null;this.key=null;this.staging=null;}
  rgb(color){
    let rgb=this.colors.get(color);
    if(!rgb){
      if(this.colors.size>=4096)this.colors.clear();
      const n=parseInt(color.slice(1),16);rgb=[n>>16&255,n>>8&255,n&255];this.colors.set(color,rgb);
    }
    return rgb;
  }
  mask(font,char,dpr){
    const key=font+"|"+dpr;
    let glyphs=this.masks.get(key);
    if(!glyphs){
      if(this.masks.size>=4)this.masks.delete(this.masks.keys().next().value);
      glyphs=new Map();this.masks.set(key,glyphs);
    }
    if(glyphs.has(char))return glyphs.get(char);
    if(!this.staging)this.staging=this.canvas.ownerDocument.createElement("canvas");
    const size=Math.ceil((parseFloat(font.split(" ")[1])+6)*dpr),c=this.staging;
    c.width=size;c.height=size;
    const ctx=c.getContext("2d",{willReadFrequently:true});
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.font=font;ctx.textBaseline="middle";ctx.textAlign="center";ctx.fillStyle="#ffffff";
    ctx.fillText(char,size/(2*dpr),size/(2*dpr));
    const rgba=ctx.getImageData(0,0,size,size).data,marks=[];
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const a=rgba[(y*size+x)*4+3];
      if(a)marks.push(x-Math.floor(size/2),y-Math.floor(size/2),a);
    }
    const mask=new Int16Array(marks);
    if(glyphs.size>=95)glyphs.delete(glyphs.keys().next().value);
    glyphs.set(char,mask);return mask;
  }
  prepare(width,height,key,colors){
    if(!this.image||this.image.width!==width||this.image.height!==height){
      this.image=this.ctx.createImageData(width,height);this.background=new Uint32Array(width*height);this.key=null;
    }
    if(this.key===key)return false;
    const [top,mid,bed]=colors.map(c=>this.rgb(c));
    const little=new Uint8Array(new Uint32Array([1]).buffer)[0]===1;
    for(let y=0;y<height;y++){
      const t=(y+.5)/height,a=t<.52?top:mid,b=t<.52?mid:bed,f=t<.52?t/.52:(t-.52)/.48;
      const r=Math.round(a[0]+(b[0]-a[0])*f),g=Math.round(a[1]+(b[1]-a[1])*f),b2=Math.round(a[2]+(b[2]-a[2])*f);
      this.background.fill(little?(0xff000000|b2<<16|g<<8|r):(r<<24|g<<16|b2<<8|255),y*width,(y+1)*width);
    }
    this.key=key;return true;
  }
  paint(layers,width,height,dpr,left,top,fontFamily,backgroundKey,colors,regions=null){
    if(!this.enabled)return false;
    const w=Math.round(width*dpr),h=Math.round(height*dpr);
    // Keep buffer use bounded (two 4-byte buffers + staging masks).
    if(w*h>2800000||w<1||h<1)return false;
    try{
      const refresh=this.prepare(w,h,backgroundKey,colors);
      const data=this.image.data,words=new Uint32Array(data.buffer,data.byteOffset,w*h);
      const rects=refresh||!regions?.length?[{x:0,y:0,w:width,h:height,full:true}]:regions;
      const plans=layers.map(layer=>({layer,font:layer.weight+" "+layer.font+"px "+fontFamily,maskCache:new Map(),inkCache:new Map()}));
      let glyphs=0;
      for(const r of rects){
        const x0=Math.max(0,Math.round(r.x*dpr)),y0=Math.max(0,Math.round(r.y*dpr)),
          x1=Math.min(w,Math.round((r.x+r.w)*dpr)),y1=Math.min(h,Math.round((r.y+r.h)*dpr));
        if(r.full)words.set(this.background);
        else for(let y=y0;y<y1;y++){
          const start=y*w+x0,end=y*w+x1;words.set(this.background.subarray(start,end),start);
        }
        for(const {layer,font,maskCache,inkCache} of plans){
          const {cells,cols,cellW,cellH}=layer,pad=Math.ceil(layer.font*.75+1);
          const sx=Math.max(0,Math.floor((r.x-left-pad)/cellW)),ex=Math.min(cols-1,Math.floor((r.x+r.w-left+pad)/cellW));
          const sy=Math.max(0,Math.floor((r.y-top-pad)/cellH)),ey=Math.min(cells.length/cols-1,Math.floor((r.y+r.h-top+pad)/cellH));
          for(let row=sy;row<=ey;row++)for(let col=sx;col<=ex;col++){
            const cell=cells[row*cols+col];if(!cell)continue;
            let mask=maskCache.get(cell.char);
            if(!mask){mask=this.mask(font,cell.char,dpr);maskCache.set(cell.char,mask);}
            let rgb=inkCache.get(cell.color);
            if(!rgb){rgb=this.rgb(layer.color(cell.color));inkCache.set(cell.color,rgb);}
            const cr=rgb[0],cg=rgb[1],cb=rgb[2];
            const px=Math.round((left+(col+.5)*cellW)*dpr),py=Math.round((top+(row+.5)*cellH)*dpr);
            glyphs++;
            for(let i=0;i<mask.length;i+=3){
              const x=px+mask[i],y=py+mask[i+1],a=mask[i+2];if(x<x0||x>=x1||y<y0||y>=y1)continue;
              const n=(y*w+x)*4;
              if(a===255){data[n]=cr;data[n+1]=cg;data[n+2]=cb;continue;}
              const inv=255-a;
              data[n]=(data[n]*inv+cr*a+127)/255|0;
              data[n+1]=(data[n+1]*inv+cg*a+127)/255|0;
              data[n+2]=(data[n+2]*inv+cb*a+127)/255|0;
            }
          }
        }
      }
      // Set identity explicitly: Canvas2D specifies device coordinates for
      // putImageData; some software backends nevertheless apply transforms.
      this.ctx.setTransform(1,0,0,1,0,0);
      try{this.ctx.putImageData(this.image,0,0);}
      finally{this.ctx.setTransform(dpr,0,0,dpr,0,0);}
      this.stats.frames++;this.stats.glyphs=glyphs;return true;
    }catch{this.enabled=false;this.reset();return false;}
  }
}
