import {test,expect} from '@playwright/test';
import {pngPixels} from './png.ts';
const modes=['original','grayscale','protanopia-simulation','deuteranopia-simulation'];
test('vector bitmap previews match both SVG fallback paths, including local use and clipping', async ({page}) => {
 await page.goto('/');
 await page.waitForFunction(() => Boolean((window as any).ready));
 const result = await page.evaluate(async () => {
  const w = window as any;
  const nativeBitmap = w.createImageBitmap;
  const font = await (await fetch('/font-assets.json')).json();
  const xml = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><defs><style>*{stroke-linejoin:round;stroke-linecap:butt}</style><rect id="block" width="32" height="26" fill="#cc3333" opacity=".5"/><clipPath id="window"><rect x="10" y="2" width="40" height="28"/></clipPath></defs><g clip-path="url(#window)"><use href="#block" x="4" y="4"/><use href="#block" x="23" y="9"/></g></svg>';
  const prepared = w.api.parseSvg(new TextEncoder().encode(xml), 'clipped.svg').prepared;
  const finalSize = {widthPx:80,heightPx:40,widthMm:80*25.4/96,heightMm:40*25.4/96};
  const snapshots: string[] = [];
  let conversions = 0, successfulConversions = 0;
  try {
   for (const strategy of ['native', 'unavailable', 'rejected']) {
    w.createImageBitmap = strategy === 'unavailable' ? undefined : (image: HTMLImageElement) => {
     conversions++;
     if (strategy === 'rejected') return Promise.reject(new Error('Unsupported SVG bitmap'));
     return nativeBitmap.call(w, image).then((bitmap:ImageBitmap) => {successfulConversions++;return bitmap;});
    };
    const handle = w.api.createPreview(prepared, 'grayscale', document.querySelector('#previews'), {font,finalSize,onSelect:()=>{}});
    try {
     await w.api.whenPreviewReady(handle);
     snapshots.push(handle.root.querySelector('image').getAttribute('href'));
    } finally { handle.dispose(); }
   }
  } finally { w.createImageBitmap = nativeBitmap; }
  return {conversions,successfulConversions,matches: snapshots.every(value => value.startsWith('data:image/png;') && value === snapshots[0])};
 });
 expect(result).toEqual({conversions:2,successfulConversions:1,matches:true});
});
test('retained disposed handles release completed snapshot objects and owned DOM',async({page,browserName})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready));
 await page.evaluate(async()=>{const w=window as any,a=w.api,font=await(await fetch('/font-assets.json')).json(),p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50" fill="red"/></svg>'),'release.svg').prepared,finalSize={widthPx:100,heightPx:50,widthMm:100*25.4/96,heightMm:50*25.4/96},measurement={revision:1,finalSize,run:{status:'complete',stopReason:null}};
  w.disposedHandles=['original','grayscale','protanopia-simulation','deuteranopia-simulation'].map(mode=>a.createPreview(p,mode,document.querySelector('#previews'),{onSelect:()=>{},font,revision:1,finalSize,objects:[]}));await Promise.all(w.disposedHandles.map(a.whenPreviewReady));const saved=a.savedPreviewState(p,measurement,font);w.snapshotRefs=saved.snapshots.map((s:object)=>new WeakRef(s));w.disposedHandles.forEach((h:any)=>h.dispose());
 });
 let retainedSnapshots:number|null=null;
 if(browserName==='chromium'){const session=await page.context().newCDPSession(page);await session.send('HeapProfiler.collectGarbage');await session.send('HeapProfiler.collectGarbage');retainedSnapshots=await page.evaluate(()=>(window as any).snapshotRefs.filter((r:WeakRef<object>)=>r.deref()!==undefined).length);await session.detach();}
 const ownedChildren=await page.evaluate(()=>(window as any).disposedHandles.map((h:any)=>h.root.childElementCount));console.log(JSON.stringify({browserName,retainedSnapshots,ownedChildren}));if(retainedSnapshots!==null)expect(retainedSnapshots).toBe(0);expect(ownedChildren).toEqual([0,0,0,0]);
});

test('large safe hit layers yield before ready and disposal prevents a late source mount',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready));
 const result=await page.evaluate(async()=>{const a=(window as any).api,p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">'+'<g/>'.repeat(4000)+'<text font-size="5px">HIM</text></svg>'),'large.svg').prepared;let tick=false;setTimeout(()=>tick=true,0);const target=document.querySelector('#previews')!,started=performance.now(),h=a.createPreview(p,'original',target,{onSelect:()=>{}}),syncMs=performance.now()-started;await a.whenPreviewReady(h);const yielded=tick;h.dispose();const late=a.createPreview(p,'original',target,{onSelect:()=>{}});late.dispose();let cancelled=false;try{await a.whenPreviewReady(late);}catch{cancelled=true;}return {yielded,cancelled,roots:target.querySelectorAll('svg').length,syncMs};});console.log(JSON.stringify({phase:'createPreview-before-ready',...result}));expect(result.yielded).toBe(true);expect(result.cancelled).toBe(true);expect(result.roots).toBe(0);
});
test('replacement releases old completed jobs and old disposal cannot invalidate its new owner',async({page,browserName})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready));
 await page.evaluate(async()=>{const w=window as any,a=w.api,font=await(await fetch('/font-assets.json')).json(),p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100" height="50" fill="red"/></svg>'),'replacement.svg').prepared,finalSize={widthPx:100,heightPx:50,widthMm:100*25.4/96,heightMm:50*25.4/96};const make=(revision:number)=>['original','grayscale','protanopia-simulation','deuteranopia-simulation'].map(mode=>a.createPreview(p,mode,document.querySelector('#previews'),{onSelect:()=>{},font,revision,finalSize,objects:[]}));w.oldHandles=make(1);await Promise.all(w.oldHandles.map(a.whenPreviewReady));w.oldRefs=a.savedPreviewState(p,{revision:1,finalSize,run:{status:'complete'}},font).snapshots.map((s:object)=>new WeakRef(s));w.newHandles=make(2);await Promise.all(w.newHandles.map(a.whenPreviewReady));w.checkCurrent=()=>a.savedPreviewState(p,{revision:2,finalSize,run:{status:'complete'}},font).snapshots.length;});
 if(browserName==='chromium'){const session=await page.context().newCDPSession(page);await session.send('HeapProfiler.collectGarbage');await session.send('HeapProfiler.collectGarbage');expect(await page.evaluate(()=>(window as any).oldRefs.filter((r:WeakRef<object>)=>r.deref()).length)).toBe(0);await session.detach();}
 const result=await page.evaluate(()=>{const w=window as any;w.oldHandles.forEach((h:any)=>h.dispose());const available=w.checkCurrent(),ready=w.newHandles.every((h:any)=>h.root.dataset.previewReady==='true');w.newHandles.forEach((h:any)=>h.dispose());return {available,ready,roots:document.querySelector('#previews')!.childElementCount};});expect(result).toEqual({available:3,ready:true,roots:0});
});

test('production four previews render independently calculated linear RGB pixels and unchanged alpha',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready),{},{timeout:5000});
 expect(await page.evaluate(()=>typeof (window as any).api.createPreview),'production preview API exists').toBe('function');
 await page.evaluate(async(modes)=>{const w=window as any;w.fontAssets=await(await fetch('/font-assets.json')).json();const p=w.api.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="100px" height="50px" viewBox="0 0 100 50"><rect x="0" y="0" width="50" height="50" fill="#cc3333"/><rect x="50" y="0" width="50" height="50" fill="#339944" opacity="0.5"/></svg>'),'colors.svg');w.handles=modes.map(mode=>{const d=document.createElement('div');document.querySelector('#previews')!.append(d);return w.api.createPreview(p.prepared,mode,d,{onSelect:()=>{},font:w.fontAssets,finalSize:{widthMm:100*25.4/96,heightMm:50*25.4/96,widthPx:100,heightPx:50},objects:[]});});await Promise.all(w.handles.map(w.api.whenPreviewReady));},modes);
 const png=await page.screenshot({clip:{x:0,y:0,width:400,height:50}});
 const actual=await page.evaluate(async(base64)=>{const img=new Image();img.src='data:image/png;base64,'+base64;await img.decode();const c=document.createElement('canvas');c.width=400;c.height=50;const x=c.getContext('2d')!;x.drawImage(img,0,0);return Array.from({length:4},(_,i)=>[Array.from(x.getImageData(i*100+25,25,1,1).data),Array.from(x.getImageData(i*100+75,25,1,1).data)]);},png.toString('base64'));
 // Independent oracle: IEC sRGB transfer + published Machado endpoint coefficients, never product helpers.
 const matrices=[[1,0,0,0,1,0,0,0,1],[.2126,.7152,.0722,.2126,.7152,.0722,.2126,.7152,.0722],[.152286,1.052583,-.204868,.114503,.786281,.099216,-.003882,-.048116,1.051998],[.367322,.860646,-.227968,.280085,.672501,.047413,-.011820,.042940,.968881]];
 const pngUrls=await page.evaluate(async()=>{const result:string[]=[];for(const h of (window as any).handles){const saved=h.root.querySelector(':scope>image');if(saved){result.push(saved.getAttribute('href'));continue;}const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(Array.from(new TextEncoder().encode(new XMLSerializer().serializeToString(h.root)),b=>String.fromCharCode(b)).join(''));await image.decode();const canvas=document.createElement('canvas');canvas.width=100;canvas.height=50;canvas.getContext('2d')!.drawImage(image,0,0);result.push(canvas.toDataURL('image/png'));}return result;});
 const alphaPng=pngUrls.map(url=>{const png=pngPixels(Buffer.from(url.split(',')[1],'base64'));return [png.at(25,25),png.at(75,25)];});
 console.log(JSON.stringify({pagePixels:actual,transparentPng:alphaPng}));
 for(let i=0;i<4;i++)for(let j=0;j<2;j++){const source=(j?[51,153,68]:[204,51,51]).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);const expected=[0,1,2].map(row=>{const l=Math.max(0,Math.min(1,matrices[i].slice(row*3,row*3+3).reduce((s,c,k)=>s+c*source[k],0)));return Math.round(255*(l<=.0031308?12.92*l:1.055*l**(1/2.4)-.055));});for(let k=0;k<3;k++){expect(Math.abs(actual[i][j][k]-(j?Math.round((expected[k]+255)/2):expected[k])),`${modes[i]} page channel ${k}`).toBeLessThanOrEqual(2);expect(Math.abs(alphaPng[i][j][k]-expected[k]),`${modes[i]} transparent PNG channel ${k}`).toBeLessThanOrEqual(2);}expect(Math.abs(alphaPng[i][j][3]-(j?128:255))).toBeLessThanOrEqual(1);}
});
test('disposing the whole scene invalidates completed HTML snapshot eligibility',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready));
 const result=await page.evaluate(async()=>{const a=(window as any).api,font=await(await fetch('/font-assets.json')).json(),p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="100px" height="50px" viewBox="0 0 100 50"><rect width="100" height="50" fill="red"/></svg>'),'owned.svg');const finalSize={widthPx:100,heightPx:50,widthMm:100*25.4/96,heightMm:50*25.4/96},m={revision:1,finalSize,run:{status:'complete',stopReason:null}};const handles=['original','grayscale','protanopia-simulation','deuteranopia-simulation'].map(mode=>a.createPreview(p.prepared,mode,document.querySelector('#previews'),{onSelect:()=>{},font,revision:1,finalSize,objects:[]}));await Promise.all(handles.map(a.whenPreviewReady));a.savedPreviewState(p.prepared,m,font);handles.forEach(h=>h.dispose());try{a.savedPreviewState(p.prepared,m,font);return 'stale-export-allowed';}catch{return 'rejected';}});expect(result).toBe('rejected');
});
test('safe unsupported visuals disable every production preview without mounting sanitized fragments',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready),{},{timeout:5000});
 const states=await page.evaluate(modes=>{const a=(window as any).api,p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><filter id="blur"/><rect width="100" height="50" filter="url(#blur)"/></svg>'),'unknown.svg');return modes.map(mode=>{const target=document.createElement('div');document.body.append(target);const h=a.createPreview(p.prepared,mode,target,{onSelect:()=>{},finalSize:null,objects:[]});return [h.status,target.querySelectorAll('svg').length];});},modes);expect(states).toEqual(modes.map(()=>['disabled',0]));
});
test('trusted glyph raster matches the native SVG and whole-image overlap preserves alpha',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>Boolean((window as any).ready));
 await page.evaluate(async()=>{const w=window as any,a=w.api,font=await(await fetch('/font-assets.json')).json();await a.loadTrustedFont(font);const p=a.parseSvg(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="80px" viewBox="0 0 200 80"><text x="4" y="25" font-family="DejaVu Sans" font-size="20px">HIM Ω</text><rect x="100" width="100" height="80" fill="#132c5b" opacity=".25"/><rect x="140" width="60" height="80" fill="#cc3333" opacity=".5"/></svg>'),'overlap.svg');w.handles=['original','grayscale','protanopia-simulation','deuteranopia-simulation'].map(mode=>{const target=document.createElement('div');document.querySelector('#previews')!.append(target);return a.createPreview(p.prepared,mode,target,{font,revision:1,finalSize:{widthPx:200,heightPx:80,widthMm:200*25.4/96,heightMm:80*25.4/96},objects:[],onSelect:()=>{}});});await Promise.all(w.handles.map(a.whenPreviewReady));});
 // A native identity compositing layer removes Chromium LCD subpixel AA. This
 // isolates glyph/font fidelity from screen-only AA without changing production.
 await page.evaluate(()=>{const xml='<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="80px" viewBox="0 0 200 80"><text x="4" y="25" font-family="DejaVu Sans" font-size="20px">HIM Ω</text><rect x="100" width="100" height="80" fill="#132c5b" opacity=".25"/><rect x="140" width="60" height="80" fill="#cc3333" opacity=".5"/></svg>';const native=document.importNode(new DOMParser().parseFromString(xml,'image/svg+xml').documentElement,true) as unknown as SVGSVGElement;native.id='independent-native-reference';native.style.filter='opacity(1)';document.body.append(native);});
 const original=pngPixels(await page.locator('#independent-native-reference').screenshot());
 const urls=await page.locator('#previews>div>svg>image').evaluateAll(es=>es.map(e=>e.getAttribute('href')!));const previews=urls.map(url=>pngPixels(Buffer.from(url.split(',')[1],'base64')));
 let differences=0,ink=0;for(let y=0;y<35;y++)for(let x=0;x<95;x++){const a=original.at(x,y),b=previews[0].at(x,y),white=Math.round(b[0]*b[3]/255+255-b[3]);if(a[0]<250||white<250){ink++;if(Math.abs(a[0]-white)>2)differences++;}}
 expect(ink).toBeGreaterThan(100);expect(differences/ink,'trusted font native / embedded raster mismatch').toBeLessThanOrEqual(.01);
 const matrices=[[.2126,.7152,.0722,.2126,.7152,.0722,.2126,.7152,.0722],[.152286,1.052583,-.204868,.114503,.786281,.099216,-.003882,-.048116,1.051998],[.367322,.860646,-.227968,.280085,.672501,.047413,-.011820,.042940,.968881]];
 for(const x of [120,170]){const alpha=x===120?64:160;const rgb=x===120?[19,44,91]:[Math.round((204*128+19*64*(1-128/255))/160),Math.round((51*128+44*64*(1-128/255))/160),Math.round((51*128+91*64*(1-128/255))/160)];const linear=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);for(let mode=0;mode<3;mode++){const actual=previews[mode].at(x,50);for(let c=0;c<3;c++){const l=Math.max(0,Math.min(1,matrices[mode].slice(c*3,c*3+3).reduce((n,v,k)=>n+v*linear[k],0))),expected=Math.round(255*(l<=.0031308?12.92*l:1.055*l**(1/2.4)-.055));expect(Math.abs(actual[c]-expected),`overlap ${x} mode ${mode} channel ${c}`).toBeLessThanOrEqual(2);}expect(Math.abs(actual[3]-alpha)).toBeLessThanOrEqual(1);}}
});
