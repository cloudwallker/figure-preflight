import {test,expect} from '@playwright/test';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import AjvModule from 'ajv';
import {validateReportInvariants} from '../src/model.ts';
const Ajv=(AjvModule as any).default??AjvModule;
const validate=new Ajv({strict:false}).compile(JSON.parse(readFileSync('schemas/figure-report-v1.schema.json','utf8')));
test('near-threshold findings show distinct point sizes and the shortfall online and offline', async ({ page, browser }, testInfo) => {
 const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="144pt" height="72pt" viewBox="0 0 144 72">' +
  '<path d="M10 30 L100 30" fill="none" stroke="black" stroke-width="0.2498"/>' +
  '<text x="10" y="10" font-family="DejaVu Sans" font-size="5.9998">Results</text></svg>';
 await page.goto('/app');
 await page.locator('#width').fill('50.8');
 await page.locator('#file').setInputFiles({ name: 'stroke.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
 const expected = ['细线 · 0.2498 pt < 0.25 pt · 差 0.0002 pt', '小字 · 5.9998 pt < 6 pt · 差 0.0002 pt'];
 const finding = page.locator('[data-finding]');
 await expect(finding).toHaveText(expected);
 const filter = page.getByLabel('按问题类型筛选');
 await filter.selectOption('THIN_STROKE');
 await expect(finding).toHaveText([expected[0]]);
 await finding.first().click();
 await filter.selectOption('SMALL_TEXT');
 await expect(finding).toHaveText([expected[1]]);
 await filter.selectOption('');
 await expect(finding.first()).toHaveAttribute('aria-pressed', 'true');
 await expect(page.locator('#selection-detail')).toContainText('0.2498 pt');
 await finding.last().click();
 await expect(page.locator('#selection-detail')).toContainText('5.9998 pt');

 const download = page.waitForEvent('download');
 await page.locator('#save-html').click();
 const path = testInfo.outputPath('stroke.html');
 await (await download).saveAs(path);
 const offline = await browser.newContext({ offline: true });
 try {
  const replay = await offline.newPage();
  await replay.goto(pathToFileURL(path).href);
  await expect(replay.locator('[data-finding]')).toHaveText(expected);
  await replay.getByLabel('按问题类型筛选').selectOption('SMALL_TEXT');
  await expect(replay.locator('[data-finding]')).toHaveText([expected[1]]);
  await expect(replay.locator('#selection-detail')).toContainText('5.9998 pt');
 } finally {
  await offline.close();
 }
});

test('current production revision downloads consistent JSON and file HTML replays offline without measurement or network',async({page,browser,browserName})=>{
 await page.goto('/app');await page.locator('#file').setInputFiles('fixtures/01-bad.svg');await expect(page.locator('[data-finding]')).toHaveCount(4);
 const note='显示器默认缩放；灰度中红绿曲线亮度接近，需要结合线型。 </script><img src=x onerror=globalThis.hacked=1>\u2028\u2029';
 await page.locator('#review-status').selectOption('needs-change');await page.locator('#review-note').fill(note);
 await page.locator('[data-finding]').first().click();const savedSelection=await page.locator('#results').getAttribute('data-selected');
 const directory=resolve(process.env.FIGURE_DELIVERY_EVIDENCE??'.cache/delivery',browserName);mkdirSync(directory,{recursive:true});
 const jd=page.waitForEvent('download');await page.locator('#save-json').click();const json=await jd;await json.saveAs(resolve(directory,'bad-85mm.json'));
 const hd=page.waitForEvent('download');await page.locator('#save-html').click();const html=await hd;const output=resolve(directory,'bad-85mm.html');await html.saveAs(output);
 const report=JSON.parse(readFileSync(resolve(directory,'bad-85mm.json'),'utf8'));expect(validate(report),JSON.stringify(validate.errors)).toBe(true);expect(validateReportInvariants(report)).toEqual([]);expect(report.findings).toHaveLength(4);expect(report.manualReview.note).toBe(note);expect(report.measurement.finalSize.widthMm).toBe(85);
 expect(readFileSync(resolve(directory,'bad-85mm.json'),'utf8')).not.toMatch(/sanitizedMarkup|<script|metadata|[A-Z]:\\/);
 const context=await browser.newContext({offline:true,viewport:{width:1200,height:900}});const replay=await context.newPage();const network:string[]=[];replay.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
 await replay.addInitScript(()=>{SVGGraphicsElement.prototype.getBBox=()=>{throw Error('Offline replay must not measure');};});
 await replay.goto(pathToFileURL(output).href);await expect(replay.locator('html')).toHaveAttribute('data-replay-ready','true');await expect(replay.locator('[data-finding]')).toHaveCount(4);await expect(replay.locator('#saved-font')).toContainText('loaded');await expect(replay.locator('#saved-note')).toHaveText(note);
 expect(await replay.evaluate(()=>JSON.parse(document.getElementById('saved-data')!.textContent!).report)).toEqual(report);
 await expect(replay.locator('#results')).toHaveAttribute('data-selected',savedSelection!);
 await replay.locator('[data-finding]').first().click();expect(await replay.locator('[data-selection]').count()).toBeGreaterThanOrEqual(4);await expect(replay.locator('.preview-panel svg[role="group"]')).toHaveCount(4);
 expect(await replay.evaluate(()=>(globalThis as any).hacked)).toBeUndefined();expect(network).toEqual([]);
 await replay.screenshot({path:resolve(directory,'offline-report.png'),fullPage:true});await context.close();
});
for(const kind of ['disabled','partial'] as const)test(`production ${kind} export retains its stopped or unsupported state offline`,async({page,browser,browserName})=>{
 await page.goto('/app');await expect(page.locator('#input-status')).toContainText('准备就绪');
 const xml=kind==='disabled'?'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 72"><filter id="blur"/><text filter="url(#blur)" font-size="5px">HIM</text></svg>':'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 72">'+'<text x="10" y="20" font-family="DejaVu Sans" font-size="5px">HIM</text>'.repeat(4000)+'</svg>';
 if(kind==='partial'){
  await page.locator('#width').fill('5');
  const button=page.locator('#cancel'),box=await button.boundingBox();await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);
  await page.locator('#file').setInputFiles({name:'partial.svg',mimeType:'image/svg+xml',buffer:Buffer.from(xml)});await expect(button).toBeEnabled();await page.mouse.click(box!.x+box!.width/2,box!.y+box!.height/2);await expect(page.locator('#run-state')).toContainText(/部分结果|cancelled/);
 }else{await page.locator('#file').setInputFiles({name:'disabled.svg',mimeType:'image/svg+xml',buffer:Buffer.from(xml)});await expect(page.locator('.preview-disabled')).toHaveCount(4);}
 const dir=resolve(process.env.FIGURE_DELIVERY_EVIDENCE??'.cache/delivery',browserName);mkdirSync(dir,{recursive:true});const jd=page.waitForEvent('download');await page.locator('#save-json').click();await(await jd).saveAs(resolve(dir,kind+'.json'));const report=JSON.parse(readFileSync(resolve(dir,kind+'.json'),'utf8'));expect(validate(report)).toBe(true);expect(validateReportInvariants(report)).toEqual([]);
 if(kind==='partial'){expect(['partial','cancelled']).toContain(report.measurement.run.status);expect(report.measurement.coverage.text.pending+report.measurement.coverage.stroke.pending).toBeGreaterThan(0);}else{expect(report.preview.status).toBe('disabled');expect(report.measurement.objects.every((o:any)=>o.status!=='measured')).toBe(true);}
 const hd=page.waitForEvent('download');await page.locator('#save-html').click();const path=resolve(dir,kind+'.html');await(await hd).saveAs(path);
 const context=await browser.newContext({offline:true}),replay=await context.newPage();const requests:string[]=[];replay.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});await replay.goto(pathToFileURL(path).href);await expect(replay.locator('html')).toHaveAttribute('data-replay-ready','true');expect(await replay.evaluate(()=>JSON.parse(document.getElementById('saved-data')!.textContent!).report)).toEqual(report);expect(requests).toEqual([]);await context.close();
 await page.locator('#file').setInputFiles('fixtures/02-fixed.svg');await expect(page.locator('#source-label')).toHaveText('02-fixed.svg');await expect(page.locator('#run-state')).toHaveText('检查完成');
});
test('fallback fonts keep four modes and numeric size while saved positions remain downgraded',async({page,browser,browserName})=>{
 await page.goto('/app');await page.locator('#width').fill('50.8');const xml='<svg xmlns="http://www.w3.org/2000/svg" width="144pt" height="72pt" viewBox="0 0 144 72"><text x="10" y="15" font-size="5px" font-family="MissingFigureFont">HIM</text><text x="10" y="35" font-size="5px" font-family="DejaVu Sans">中文</text><text x="10" y="55" font-size="5px" font-family="DejaVu Sans" font-weight="bold">HIM</text></svg>';
 await page.locator('#file').setInputFiles({name:'fallback.svg',mimeType:'image/svg+xml',buffer:Buffer.from(xml)});await expect(page.locator('#save-html')).toBeEnabled();await expect(page.locator('svg[data-preview-ready="true"]')).toHaveCount(4);const dir=resolve(process.env.FIGURE_DELIVERY_EVIDENCE??'.cache/delivery',browserName);mkdirSync(dir,{recursive:true});const jd=page.waitForEvent('download');await page.locator('#save-json').click();await(await jd).saveAs(resolve(dir,'fallback.json'));const report=JSON.parse(readFileSync(resolve(dir,'fallback.json'),'utf8'));const objects=report.measurement.objects.filter((o:any)=>o.kind==='text');expect(objects).toHaveLength(3);for(const o of objects){expect(o.status).toBe('measured');expect(o.finalPt).toBeCloseTo(5,6);expect(o.locationAccuracy).toBe('approximate');expect(o.reasonCodes.length).toBeGreaterThan(0);}const live=await page.locator('.preview-panel svg>image').evaluateAll(es=>es.map(e=>e.getAttribute('href')));const hd=page.waitForEvent('download');await page.locator('#save-html').click();const output=resolve(dir,'fallback.html');await(await hd).saveAs(output);const context=await browser.newContext({offline:true}),replay=await context.newPage();await replay.goto(pathToFileURL(output).href);await expect(replay.locator('html')).toHaveAttribute('data-replay-ready','true');expect(await replay.locator('.preview-panel svg>image').evaluateAll(es=>es.map(e=>e.getAttribute('href')))).toEqual(live);expect(await replay.evaluate(()=>JSON.parse(document.querySelector('#saved-data')!.textContent!).report)).toEqual(report);await context.close();
});
test('offline simulations preserve the independent whole-image overlap pixels without a conversion pass',async({page,browser,browserName})=>{
 await page.goto('/app');await page.locator('#width').fill(String(200*25.4/96));const xml='<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="80px" viewBox="0 0 200 80"><rect width="200" height="80" fill="#132c5b" opacity=".25"/><rect x="100" width="100" height="80" fill="#cc3333" opacity=".5"/></svg>';
 await page.locator('#file').setInputFiles({name:'overlap.svg',mimeType:'image/svg+xml',buffer:Buffer.from(xml)});await expect(page.locator('#save-html')).toBeEnabled();const live=await page.locator('.preview-panel svg>image').evaluateAll(es=>es.map(e=>e.getAttribute('href')!));const dir=resolve(process.env.FIGURE_DELIVERY_EVIDENCE??'.cache/delivery',browserName);mkdirSync(dir,{recursive:true});const hd=page.waitForEvent('download');await page.locator('#save-html').click();const output=resolve(dir,'overlap.html');await(await hd).saveAs(output);const context=await browser.newContext({offline:true}),replay=await context.newPage();await replay.addInitScript(()=>{CanvasRenderingContext2D.prototype.getImageData=()=>{throw Error('Offline must not rasterize or convert');};});await replay.goto(pathToFileURL(output).href);await expect(replay.locator('html')).toHaveAttribute('data-replay-ready','true');const saved=await replay.locator('.preview-panel svg>image').evaluateAll(es=>es.map(e=>e.getAttribute('href')!));expect(saved).toEqual(live);
 const {pngPixels}=await import('./png.ts');const matrices=[[.2126,.7152,.0722,.2126,.7152,.0722,.2126,.7152,.0722],[.152286,1.052583,-.204868,.114503,.786281,.099216,-.003882,-.048116,1.051998],[.367322,.860646,-.227968,.280085,.672501,.047413,-.011820,.042940,.968881]];for(let i=0;i<3;i++){const png=pngPixels(Buffer.from(saved[i].split(',')[1],'base64'));for(const x of [50,150]){const alpha=x===50?64:160,rgb=x===50?[19,44,91]:[19,44,91].map((v,k)=>Math.round(([204,51,51][k]*128+v*64*(1-128/255))/160)),linear=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4),actual=png.at(x,40);for(let c=0;c<3;c++){const l=Math.max(0,Math.min(1,matrices[i].slice(c*3,c*3+3).reduce((n,v,k)=>n+v*linear[k],0))),expected=Math.round(255*(l<=.0031308?12.92*l:1.055*l**(1/2.4)-.055));expect(Math.abs(actual[c]-expected)).toBeLessThanOrEqual(2);}expect(Math.abs(actual[3]-alpha)).toBeLessThanOrEqual(1);}}await context.close();
});
