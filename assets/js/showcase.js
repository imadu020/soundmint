(function(){
"use strict";
var text=document.getElementById('showText'),min=document.getElementById('showMin'),go=document.getElementById('showGo');
if(!text||!go)return;
document.querySelectorAll('.show-samples button').forEach(function(b){
  b.addEventListener('click',function(){text.value=b.getAttribute('data-text');if(min)min.value=b.getAttribute('data-min');text.focus();});
});
go.addEventListener('click',function(){
  var scText=document.getElementById('scText'),scMin=document.getElementById('scMin'),scSec=document.getElementById('scSec');
  if(scText)scText.value=text.value.trim()||'a cinematic video with a slow build to a big ending';
  if(scMin&&min)scMin.value=min.value;
  if(scSec)scSec.value=0;
  var tab=document.getElementById('tabBtnScore');if(tab)tab.click();
  var gen=document.getElementById('scGenerate');
  if(gen){gen.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(function(){gen.click();},350);}
});
// Lazy waveform canvas — skipped on reduced-motion / data-saver / slow network.
var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
var saveData=navigator.connection&&(navigator.connection.saveData||/2g/.test(navigator.connection.effectiveType||''));
var canvas=document.getElementById('scWaveCanvas');
if(!canvas||reduce||saveData)return;
function start(){
  var ctx=canvas.getContext('2d');if(!ctx)return;
  var bars=90,phase=0,running=true;
  function size(){canvas.width=canvas.clientWidth*Math.min(devicePixelRatio||1,1.5);canvas.height=canvas.clientHeight*Math.min(devicePixelRatio||1,1.5);}
  size();addEventListener('resize',size);
  if('IntersectionObserver'in window)new IntersectionObserver(function(e){running=e[0].isIntersecting;}).observe(canvas);
  (function draw(){
    requestAnimationFrame(draw);if(!running)return;phase+=0.02;
    var w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);
    var bw=w/bars;
    for(var i=0;i<bars;i++){
      var v=(Math.sin(i*0.35+phase)*0.5+Math.sin(i*0.13-phase*0.7)*0.5)*0.5+0.5;
      var bh=Math.max(4,v*h*0.85);
      ctx.fillStyle=i%9===0?'rgba(255,122,176,.85)':'rgba(197,17,98,.55)';
      ctx.fillRect(i*bw+bw*0.25,h-bh,bw*0.5,bh);
    }
  })();
}
if('requestIdleCallback'in window)requestIdleCallback(start,{timeout:2000});else setTimeout(start,600);
})();
