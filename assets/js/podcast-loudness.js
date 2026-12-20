"use strict";
/* Podcast loudness normaliser: BS.1770-style K-weighted gated loudness,
   sample-peak ceiling, head/tail silence trim, 16-bit WAV export. In-browser. */
function kWeight(ch,sr){
  // Pre-filter + RLB high-pass biquads (48 kHz coefficients; close at 44.1 kHz)
  const stages=[
    {b:[1.53512485958697,-2.69169618940638,1.19839281085285],a:[1,-1.69065929318241,0.73248077421585]},
    {b:[1,-2,1],a:[1,-1.99004745483398,0.99007225036621]}];
  let x=Float64Array.from(ch);
  for(const s of stages){
    const y=new Float64Array(x.length);
    for(let i=0;i<x.length;i++){
      y[i]=s.b[0]*x[i]+(i>0?s.b[1]*x[i-1]:0)+(i>1?s.b[2]*x[i-2]:0)
           -(i>0?s.a[1]*y[i-1]:0)-(i>1?s.a[2]*y[i-2]:0);
    }
    x=y;
  }
  return x;
}
function loudnessLUFS(channels,sr){
  const filtered=channels.map(c=>kWeight(c,sr));
  const block=Math.floor(sr*0.4), hop=Math.floor(sr*0.1);
  const energies=[];
  for(let start=0;start+block<=filtered[0].length;start+=hop){
    let sum=0;
    for(const ch of filtered)for(let i=start;i<start+block;i++)sum+=ch[i]*ch[i];
    energies.push(sum/block); // sum over channels, as BS.1770
  }
  if(!energies.length){ // shorter than 400 ms: whole-file energy
    let sum=0,n=filtered[0].length||1;
    for(const ch of filtered)for(let i=0;i<n;i++)sum+=ch[i]*ch[i];
    energies.push(sum/n);
  }
  const toLUFS=e=>-0.691+10*Math.log10(e);
  let gated=energies.filter(e=>toLUFS(e)>-70);
  if(!gated.length)return -Infinity;
  const mean=gated.reduce((a,b)=>a+b,0)/gated.length;
  const rel=toLUFS(mean)-10;
  gated=gated.filter(e=>toLUFS(e)>rel);
  return toLUFS(gated.reduce((a,b)=>a+b,0)/gated.length);
}
function peakDb(channels){
  let p=0; for(const ch of channels)for(let i=0;i<ch.length;i++)p=Math.max(p,Math.abs(ch[i]));
  return p?20*Math.log10(p):-Infinity;
}
function trimBounds(channels,sr,thresholdDb,padSec){
  const th=Math.pow(10,thresholdDb/20); let first=Infinity,last=-1;
  for(const ch of channels)for(let i=0;i<ch.length;i++)
    if(Math.abs(ch[i])>th){if(i<first)first=i;if(i>last)last=i;}
  if(last<0)return{start:0,end:channels[0].length};
  const pad=Math.floor(sr*(padSec==null?0.15:padSec));
  return{start:Math.max(0,first-pad),end:Math.min(channels[0].length,last+1+pad)};
}
function normalise(channels,sr,targetLUFS,ceilingDb,trim){
  let chans=channels.map(c=>Float32Array.from(c));
  let trimmedSec=0;
  if(trim){
    const b=trimBounds(chans,sr,-50,0.15);
    trimmedSec=(chans[0].length-(b.end-b.start))/sr;
    chans=chans.map(c=>c.slice(b.start,b.end));
  }
  const before=loudnessLUFS(chans,sr), peakBefore=peakDb(chans);
  if(!isFinite(before)||!isFinite(peakBefore)) // silent file: no gain maths on -Infinity
    return{channels:chans,before,after:before,peakBefore,peakAfter:peakBefore,gainDb:0,limited:false,trimmedSec,silent:true};
  let gainDb=targetLUFS-before;
  const maxGain=ceilingDb-peakBefore;
  const limited=gainDb>maxGain;
  if(limited)gainDb=maxGain;
  const g=Math.pow(10,gainDb/20);
  chans=chans.map(c=>{const o=new Float32Array(c.length);
    for(let i=0;i<c.length;i++)o[i]=Math.max(-1,Math.min(1,c[i]*g));return o;});
  return{channels:chans,before,after:loudnessLUFS(chans,sr),
    peakBefore,peakAfter:peakDb(chans),gainDb,limited,trimmedSec};
}
function encodeWAV(channels,sr){
  const nCh=channels.length,n=channels[0].length,bytes=44+n*nCh*2;
  const buf=new ArrayBuffer(bytes),v=new DataView(buf);
  const str=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  str(0,"RIFF");v.setUint32(4,bytes-8,true);str(8,"WAVEfmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,nCh,true);
  v.setUint32(24,sr,true);v.setUint32(28,sr*nCh*2,true);
  v.setUint16(32,nCh*2,true);v.setUint16(34,16,true);str(36,"data");
  v.setUint32(40,n*nCh*2,true);
  let o=44;
  for(let i=0;i<n;i++)for(let c=0;c<nCh;c++){
    v.setInt16(o,Math.round(Math.max(-1,Math.min(1,channels[c][i]))*32767),true);o+=2;
  }
  return new Uint8Array(buf);
}
if(typeof module!=="undefined")module.exports={loudnessLUFS,peakDb,trimBounds,normalise,encodeWAV};

if(typeof document!=="undefined"){
  const el=id=>document.getElementById(id);
  let decoded=null,fileName="episode";
  const f1=n=>isFinite(n)?n.toFixed(1):"−∞";
  el("pod-file").addEventListener("change",async e=>{
    const file=e.target.files[0]; if(!file)return;
    fileName=file.name.replace(/\.[^.]+$/,"");
    el("pod-status").textContent="Decoding "+file.name+" on your device…";
    try{
      const ctx=new (window.AudioContext||window.webkitAudioContext)();
      decoded=await ctx.decodeAudioData(await file.arrayBuffer());
      const chans=[];for(let c=0;c<decoded.numberOfChannels;c++)chans.push(decoded.getChannelData(c));
      el("pod-status").innerHTML=
        `<p class="nt-big">${f1(loudnessLUFS(chans,decoded.sampleRate))} LUFS</p>
         <p>${decoded.duration.toFixed(1)} seconds · peak ${f1(peakDb(chans))} dBFS · ${decoded.numberOfChannels===1?"mono":"stereo"} · nothing uploaded.</p>`;
      el("pod-go").disabled=false;
    }catch(err){
      el("pod-status").textContent="Could not decode that file. Try WAV, MP3, M4A or OGG exported from your editor.";
      el("pod-go").disabled=true;
    }
  });
  el("pod-go").addEventListener("click",()=>{
    if(!decoded)return;
    const chans=[];for(let c=0;c<decoded.numberOfChannels;c++)chans.push(decoded.getChannelData(c));
    const r=normalise(chans,decoded.sampleRate,+el("pod-target").value,-1,el("pod-trim-check").checked);
    if(r.silent){el("pod-result").innerHTML="<p>That file is silent (or near-silent), so there is nothing to normalise. Check you exported the right track, then try again.</p>";return;}
    const wav=encodeWAV(r.channels,decoded.sampleRate);
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([wav],{type:"audio/wav"}));
    a.download=fileName+"-normalised.wav";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),6000);
    el("pod-result").innerHTML=
      `<p class="nt-big">${f1(r.after)} LUFS · peak ${f1(r.peakAfter)} dBFS</p>
       <p>Was ${f1(r.before)} LUFS → gain ${r.gainDb>=0?"+":""}${r.gainDb.toFixed(1)} dB
       ${r.limited?"(limited by the −1 dB peak ceiling, so it could not reach the target without clipping — reduce peaks/compress first)":""}
       ${r.trimmedSec>0.05?"· trimmed "+r.trimmedSec.toFixed(1)+"s of head/tail silence":""}.
       WAV downloaded — check it in your editor before publishing.</p>`;
  });
}
