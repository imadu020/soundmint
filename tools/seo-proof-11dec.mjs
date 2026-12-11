/* 11 Dec proof: prompt-to-song MP3 == player render; short Score exact length;
   new pages + mobile targets. Run: node tools/seo-proof-11dec.mjs */
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path'; import os from 'node:os';
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { const req = createRequire(process.env.PW_PKG || '/home/hatch/workspace/capfix-assets/package.json'); ({ chromium } = req('playwright-core')); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.mp3':'audio/mpeg','.xml':'application/xml','.webmanifest':'application/manifest+json','.png':'image/png','.ico':'image/x-icon','.json':'application/json','.ogg':'audio/ogg' };
const server = http.createServer(async (req,res)=>{ try{ let p=decodeURIComponent(new URL(req.url,'http://x').pathname); if(p.endsWith('/'))p+='index.html'; const f=path.join(ROOT,p); if(!f.startsWith(ROOT)){res.writeHead(403);return res.end();} const d=await readFile(f); res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'}); res.end(d);}catch{res.writeHead(404);res.end('nf');} });
await new Promise(r=>server.listen(8981,r));
const BASE='http://127.0.0.1:8981';
const exe=process.env.CHROME||path.join(os.homedir(),'.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');
const browser=await chromium.launch({executablePath:exe,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--mute-audio']});
let pass=0,fail=0; const check=(n,ok,d='')=>{ if(ok){pass++;console.log('  ok  '+n);}else{fail++;console.log('FAIL  '+n+(d?' — '+d:''));} };
const errors=[];
function watch(page){ page.on('pageerror',e=>errors.push(e.message)); page.on('popup',p=>p.close().catch(()=>{}));
  page.on('console',m=>{ if(m.type()!=='error')return; const loc=(m.location()&&m.location().url)||''; if(/googletagmanager|bauval|araplhn|google-analytics|fonts\.googleapis|fonts\.gstatic/.test(loc))return; errors.push(m.text()+' @ '+loc); }); }
await mkdir('/tmp/sm-proof',{recursive:true});
const probe=f=>JSON.parse(execFileSync('ffprobe',['-v','quiet','-print_format','json','-show_format','-show_streams',f]).toString());

/* --- prompt-to-song MP3 --- */
const page=await browser.newPage({viewport:{width:1280,height:800}}); watch(page);
await page.goto(BASE+'/',{waitUntil:'load'});
check('homepage exactly one H1', await page.evaluate(()=>document.querySelectorAll('h1').length)===1);
await page.fill('#mkPrompt','a calm piano song for studying, slow and soft');
await page.click('#mkGenerate');
await page.waitForFunction(()=>window.__maker && !document.getElementById('mkResult').hidden,null,{timeout:60000});
const [dl]=await Promise.all([page.waitForEvent('download',{timeout:30000}), page.click('#mkDlMp3')]);
await dl.saveAs('/tmp/sm-proof/song.mp3');
check('MP3 filename', /\.mp3$/.test(dl.suggestedFilename()), dl.suggestedFilename());
const wavB64=await page.evaluate(()=>{ const b=window.__maker.wavBytes; let s=''; for(let i=0;i<b.length;i+=32768) s+=String.fromCharCode.apply(null,b.subarray(i,i+32768)); return btoa(s); });
await writeFile('/tmp/sm-proof/song.wav',Buffer.from(wavB64,'base64'));
const mp=probe('/tmp/sm-proof/song.mp3'), wv=probe('/tmp/sm-proof/song.wav');
const md=+mp.format.duration, wd=+wv.format.duration;
console.log(`  song WAV ${wd.toFixed(3)}s  MP3 ${md.toFixed(3)}s  bitrate ${mp.format.bit_rate}`);
check('MP3 duration matches player WAV within 0.1s', Math.abs(md-wd)<0.1, `${md} vs ${wd}`);
check('MP3 is ~192kbps stereo 44.1k', Math.abs(+mp.format.bit_rate-192000)<8000 && mp.streams[0].channels===2, mp.format.bit_rate);
/* decode both, correlate mono mix (MP3 encoder delay: search small lag) */
function pcm(f){ const out=execFileSync('ffmpeg',['-v','quiet','-i',f,'-ac','1','-ar','44100','-f','f32le','-'],{maxBuffer:1<<28}); return new Float32Array(out.buffer,out.byteOffset,out.byteLength/4); }
const a=pcm('/tmp/sm-proof/song.wav'), b=pcm('/tmp/sm-proof/song.mp3');
let best=-1,bestLag=0;
for(let lag=-3000;lag<=3000;lag+=50){ let sa=0,sb=0,sab=0; const n=Math.min(a.length,b.length)-Math.abs(lag);
  for(let i=0;i<n;i+=7){ const x=a[i+(lag>0?lag:0)],y=b[i+(lag<0?-lag:0)]; sa+=x*x;sb+=y*y;sab+=x*y; }
  const c=sab/Math.sqrt(sa*sb||1); if(c>best){best=c;bestLag=lag;} }
console.log(`  WAV<->MP3 correlation ${best.toFixed(4)} at lag ${bestLag} samples`);
check('MP3 is the same performance as player (corr>0.95)', best>0.95, String(best));

/* --- short Score Mode exact length (1:00 calm) --- */
await page.goto(BASE+'/#score',{waitUntil:'load'});
await page.fill('#scText','calm piano background music for a study video');
await page.fill('#scMin','1'); await page.fill('#scSec','0');
await page.click('#scGenerate');
await page.waitForFunction(()=>window.__score && !document.getElementById('scResult').hidden,null,{timeout:240000});
const [sdl]=await Promise.all([page.waitForEvent('download',{timeout:30000}), page.click('#scDlMp3')]);
await sdl.saveAs('/tmp/sm-proof/score.mp3');
const sp=probe('/tmp/sm-proof/score.mp3'); const sd=+sp.format.duration;
console.log(`  score MP3 ${sd.toFixed(3)}s (asked 60) file ${sdl.suggestedFilename()}`);
check('Score 1:00 exact within 0.15s', Math.abs(sd-60)<0.15, String(sd));
const playerEq=await page.evaluate(async()=>{ const src=document.getElementById('scAudio').src; const buf=await (await fetch(src)).arrayBuffer(); let fnv=0x811c9dc5; const u=new Uint8Array(buf); for(let i=0;i<u.length;i++){fnv^=u[i];fnv=Math.imul(fnv,0x01000193)>>>0;} return {len:u.length,fnv,meta:window.__score}; });
console.log('  score player bytes',playerEq.len,'meta',JSON.stringify(playerEq.meta));
check('Score player bytes == download meta length', playerEq.len===playerEq.meta.mp3Len);

/* --- new pages + mobile --- */
for(const p of ['/background-music-generator/','/guides/background-music-for-youtube/','/guides/ai-song-maker-free-downloads/']){
  const r=await page.goto(BASE+p,{waitUntil:'load'});
  const info=await page.evaluate(()=>({h1:document.querySelectorAll('h1').length,title:document.title,canon:document.querySelector('link[rel=canonical]')?.href}));
  check(p+' 200/one H1/canonical -b7t', r.status()===200&&info.h1===1&&info.canon.includes('soundmint-b7t.pages.dev'), JSON.stringify(info));
}
const mob=await browser.newPage({viewport:{width:390,height:844}}); watch(mob);
for(const p of ['/','/background-music-generator/','/guides/background-music-for-youtube/']){
  await mob.goto(BASE+p,{waitUntil:'load'});
  const m=await mob.evaluate(()=>({overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
    small:[...document.querySelectorAll('a.btn,button')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height>0&&e.getBoundingClientRect().height<44).map(e=>e.textContent.trim().slice(0,30)+':'+Math.round(e.getBoundingClientRect().height))}));
  check('mobile 390 no h-overflow '+p, !m.overflow);
  console.log('  mobile small btns',p,JSON.stringify(m.small.slice(0,8)));
}
check('zero app errors', errors.length===0, errors.join(' | ').slice(0,400));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); server.close();
process.exit(fail?1:0);
