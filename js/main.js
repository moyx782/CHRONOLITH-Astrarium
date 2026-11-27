/* CHRONOLITH / ASTRARIUM · Wallpaper Engine host + standalone director */
(function () {
  'use strict';
  const $=id=>document.getElementById(id);
  const body=document.body;
  const params=new URLSearchParams(location.search);
  const capture=params.get('capture')==='1';
  const isWE=['wallpaperRegisterAudioListener','wallpaperRegisterMediaPropertiesListener','wallpaperRequestRandomFileForProperty'].some(key=>typeof window[key]==='function');
  const calm=!isWE&&!capture&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const defaultQuality=calm?'plate':'auto';
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const clip=(v,range)=>{const n=Number(v);return Number.isFinite(n)?clamp(n,range[0],range[1]):range[2];};
  const pad=n=>String(n).padStart(2,'0');
  const lerp=(a,b,t)=>a+(b-a)*t;
  const presets={
    solaris: {name:'Solaris',plate:0, p:[.95,.68,.28], s:[.22,.56,.92]},
    aether: {name:'Aether',plate:159,p:[.26,.88,.96], s:[.54,.34,.96]},
    crimson: {name:'Crimson',plate:-28,p:[.96,.31,.24], s:[.98,.68,.24]},
    jade: {name:'Jade',plate:99,p:[.22,.91,.64], s:[.16,.58,.85]}
  };
  const enumValues={themepreset:['solaris','aether','crimson','jade','custom'],qualitymode:['auto','fixed','eco','plate'],visualizerstyle:['equatorial','horizon','minimal']};
  const ranges={renderscale:[.35,1.25,1],bloomstrength:[0,2.5,.85],cameraparallax:[0,2,.80],orbitspeed:[0,3,1],lensing:[0,2,1],nebuladensity:[0,2,1],particledensity:[0,1.5,.60],audiosensitivity:[.1,3,1.25],mediascale:[75,175,100]};
  const defaults={
    themepreset:'solaris',primarycolor:'0.95 0.68 0.28',secondarycolor:'0.22 0.56 0.92',
    qualitymode:defaultQuality,renderscale:1,bloomstrength:.85,cameraparallax:.80,orbitspeed:1,lensing:1,nebuladensity:1,particledensity:.60,
    instrument:true,audioreactive:true,audiosensitivity:1.25,visualizerstyle:'equatorial',
    showclock:true,clock24h:true,custommotto:'Chronolith',showmedia:true,mediascale:100,syncmediacolor:false,rgbled:false
  };
  const boolKeys=new Set(Object.keys(defaults).filter(k=>typeof defaults[k]==='boolean'));
  const settings={...defaults};
  const S={
    time:3.90,flow:3.90,effectiveScale:.80,lensing:1,bloomStrength:.85,nebulaDensity:1,particleDensity:.60,instrument:true,
    primary:presets.solaris.p.slice(),secondary:presets.solaris.s.slice(),primaryUi:'235,180,105',secondaryUi:'72,128,189',
    audioReactive:true,visualizerStyle:'equatorial',bass:0,mid:0,high:0,mouseX:0,mouseY:0,hasCustomBg:false,cinema:false,
    impact:{x:.5,y:.5,t:-100}
  };
  const media={enabled:true,playing:false,stopped:false,title:'',artist:'',cover:'',p:null,s:null,position:0,duration:0,at:0,timelineKey:''};
  const raw=new Float32Array(128);
  const waitingBins=new Float32Array(128);
  const clock={second:-1,minute:-1,phaseBucket:-1};
  const controls=Array.from(document.querySelectorAll('input[data-prop],select[data-prop]'));
  const conditional=Array.from(document.querySelectorAll('[data-when]'));
  const themeButtons=Array.from(document.querySelectorAll('[data-theme-btn]'));
  const refs={
    hud:$('astro-hud'),motto:$('motto-label'),clock:$('clock-hm'),sec:$('clock-sec'),ampm:$('clock-ampm'),zone:$('clock-zone'),date:$('clock-date'),
    jd:$('tele-jd'),gmst:$('tele-gmst'),sun:$('tele-sol'),moonPath:$('lunar-lit-path'),moonName:$('lunar-label'),moonLight:$('lunar-illum'),
    card:$('media-card'),thumb:$('media-thumbnail'),artist:$('media-artist'),title:$('media-title'),badge:$('media-badge'),mediaTime:$('media-time'),progress:$('media-progress'),line:$('media-progress-bar'),
    plate:$('celestial-plate'),backdrop:$('custom-backdrop'),dock:$('director-dock'),settings:$('inspector-panel'),message:$('preview-message'),
    synth:$('btn-demo-synth'),mic:$('btn-demo-mic'),fps:$('tele-fps'),palette:$('palette-name'),preview:$('preview-ui')
  };
  let renderer=null, mode='boot', fieldWait=false;
  let astrolabe=null, demo=null, audioBusy=false;
  let ledReady=false, ledTime=0, outputWarned=false;
  let lastAudio=-Infinity, lastFrame=-1, nextTime=0, frameId=null, paused=false, nowPlaying=false;
  let fpsLimit=isWE?0:30, audioButtonMode='', targetX=0,targetY=0, hitImpulse=0;
  let targetP=presets.solaris.p,targetS=presets.solaris.s, plateTint=0, lastColorKey='';
  let ariaSettings=false, liveBlob='', backdropToken=0, persistId=0, toastId=0;
  let scaleKey='', autoScale=.80, adaptSince=0, msSamples=0, perfCount=0, avgDt=0, displayFps=0;
  let phaseReset=true, resumeTime=0;
  let lastCardHeight=-1;
  const observesMediaSize=typeof ResizeObserver==='function';
  const storageKey='chronolith.astrarium.settings.2';

  function parseColor(value) {
    if(typeof value!=='string')return null;
    const str=value.trim().toLowerCase();
    let match=str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if(match) {
      const chars=match[1].length===3?match[1].replace(/./g,v=>v+v):match[1];
      return [0,2,4].map(i=>parseInt(chars.slice(i,i+2),16)/255);
    }
    match=str.match(/^rgba?\(\s*([\d.]+%?)[ ,]+([\d.]+%?)[ ,]+([\d.]+%?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/);
    if(match) {
      const v=[1,2,3].map(i=>parseFloat(match[i])/(match[i].endsWith('%')?100:255));
      return v.every(Number.isFinite)?v.map(x=>clamp(x,0,1)):null;
    }
    const list=str.split(/\s+/).map(Number);
    return list.length===3&&list.every(Number.isFinite)?list.map(v=>clamp(v,0,1)):null;
  }
  const colorText=c=>c.map(v=>Math.round(v*255)).join(',');
  const colorHex=c=>'#'+c.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');
  const asProps=obj=>Object.fromEntries(Object.entries(obj).map(([key,value])=>[key,{value}]));
  function normalize(key,value) {
    if(ranges[key])return clip(value,ranges[key]);
    if(boolKeys.has(key))return value===true||value===1||value==='true'||value==='1';
    if(enumValues[key])return enumValues[key].includes(value)?value:defaults[key];
    if(key==='custommotto')return String(value??'').replace(/[\r\n\t]/g,' ').slice(0,42);
    if(key==='primarycolor'||key==='secondarycolor')return (parseColor(value)||parseColor(defaults[key])).join(' ');
    return value;
  }

  function localImageURL(value) {
    if(typeof value!=='string'||!value)return '';
    const path=value.trim().replace(/\\/g,'/');
    if (path.startsWith('file:///')) return path;
    const seg=path.replace(/^\/+/, '').split('/');
    const safe=seg.map((v,i)=>i===0&&/^[a-z]:$/i.test(v)?v:encodeURIComponent(v));
    if(path.startsWith('//'))return 'file://'+safe.join('/');
    return 'file:///'+safe.join('/');
  }

  function setBackdrop(url) {
    const token=++backdropToken;
    refs.backdrop.classList.remove('active');
    S.hasCustomBg=false;
    if(!url) {
      refs.backdrop.style.backgroundImage='';
      $('btn-clear-backdrop').hidden=true;
      return;
    }
    const probe=new Image();
    probe.onload=()=>{
      if(token!==backdropToken)return;
      refs.backdrop.style.backgroundImage=`url(${JSON.stringify(url)})`;
      refs.backdrop.classList.add('active');
      S.hasCustomBg=true;
      $('btn-clear-backdrop').hidden=false;
    };
    probe.onerror=()=>{if(token===backdropToken&&!isWE)toast('无法读取这张背景图。已保留内置深空。');};
    probe.src=url;
  }

  function applyUserProperties(changes) {
    if(!changes)return;
    let changed=[];
    const before=valuesForDevice();
    for(const key of Object.keys(settings)) {
      if(!changes[key]||!Object.prototype.hasOwnProperty.call(changes[key],'value'))continue;
      const value=normalize(key,changes[key].value);
      if(value!==settings[key]) {settings[key]=value;changed.push(key);}
    }
    if(isWE&&changes.custombgimage)setBackdrop(localImageURL(changes.custombgimage.value));
    if(!changed.length)return;
    S.lensing=settings.lensing;S.bloomStrength=settings.bloomstrength;S.nebulaDensity=settings.nebuladensity;
    S.particleDensity=settings.particledensity;S.instrument=settings.instrument;
    S.audioReactive=settings.audioreactive;S.visualizerStyle=settings.visualizerstyle;
    if(changed.includes('qualitymode')||changed.includes('renderscale')) {scaleKey='';resetCadence();}
    if(changed.includes('clock24h')||changed.includes('showclock'))phaseReset=true;
    if(!settings.rgbled&&before)clearLed();
    reflectUI();
    refreshMedia();
    if(!isWE&&!capture)persist();
  }

  // Global definitions are installed synchronously, before the first GPU draw.
  window.wallpaperPropertyListener={
    applyUserProperties,
    applyGeneralProperties:properties=>{
      if(properties&&properties.fps!==undefined) {
        const n=Number(properties.fps);
        fpsLimit=Number.isFinite(n)?clamp(n,0,360):0;
        resetCadence();
      }
    },
    setPaused:next=>{
      paused=Boolean(next);
      body.classList.toggle('suspended',paused);
      if(paused)freeze();else thaw();
    }
  };
  window.wallpaperPluginListener={onPluginLoaded:name=>{if(name==='led')ledReady=true;}};

  function valuesForDevice() {
    const x=window.wpPlugins&&window.wpPlugins.led;
    return settings.rgbled&&ledReady&&x&&typeof x.setAllDevicesByImageData==='function'?x:null;
  }
  function clearLed() {
    const plugin=window.wpPlugins&&window.wpPlugins.led;
    if(!ledReady||!plugin||typeof plugin.setAllDevicesByImageData!=='function')return;
    try {if(typeof plugin.clear==='function')plugin.clear();else plugin.setAllDevicesByImageData('\0'.repeat(6000),100,20);}
    catch(_e) {/* The host may already be releasing the peripheral. */}
  }
  function receiveAudio(a) {
    if(!a||a.length<128)return;
    for(let i=0;i<128;i++)raw[i]=clamp(Number(a[i])||0,0,1);
    lastAudio=performance.now();
  }
  function trimText(v){return typeof v==='string'?v.trim().slice(0,420):'';}
  function readMetadata(event) {
    if(!event)return;
    const who=trimText(event.artist)||trimText(event.albumArtist)||trimText(event.albumTitle)||'System media session';
    const title=trimText(event.title);
    if(media.title!==title||media.artist!==who) {
      if(media.title) {media.position=0;media.duration=0;media.at=performance.now();}
      media.title=title;media.artist=who;
    }
    refreshMedia();
  }
  function coverFromEvent(event) {
    const raw=event&&typeof event.thumbnail==='string'?event.thumbnail.trim():'';
    if(!raw||raw.length>9e6)return '';
    if(/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(raw))return raw;
    if(/^[a-z0-9+/]{24}/i.test(raw))return 'data:image/png;base64,'+raw;
    return '';
  }
  refs.thumb.addEventListener('load',()=>{if(media.cover)refs.thumb.classList.add('loaded');});
  refs.thumb.addEventListener('error',()=>refs.thumb.classList.remove('loaded'));
  function readCover(event) {
    const next=coverFromEvent(event);
    if(next!==media.cover) {
      media.cover=next;
      refs.thumb.classList.remove('loaded');
      if(next)refs.thumb.src=next;else refs.thumb.removeAttribute('src');
    }
    media.p=parseColor(event&&event.primaryColor);
    media.s=parseColor(event&&event.secondaryColor);
    updatePaletteTarget();
  }
  function readPlayback(event) {
    if(!event)return;
    const w=window.wallpaperMediaIntegration||{};
    const group=w.playback||{};
    const e=event.state;
    const type = [['PLAYING','playing'],['PAUSED','paused'],['STOPPED','stopped']].find(([key,text])=>
      e===text||e===key||(w['PLAYBACK_'+key]!==undefined&&e===w['PLAYBACK_'+key])||(group[key]!==undefined&&e===group[key]));
    if(!type)return;
    media.position=getPosition(performance.now());
    media.at=performance.now();
    media.playing=type[1]==='playing';media.stopped=type[1]==='stopped';
    refreshMedia();
  }
  function readTimeline(event) {
    if(!event)return;
    const d=Number(event.duration), p=Number(event.position);
    media.duration=Number.isFinite(d)&&d>0?d:0;
    media.position=Number.isFinite(p)&&p>0?p:0;
    media.at=performance.now();
    drawTimeline(media.at);
  }
  function getPosition(now) {
    return clamp(media.position+(media.playing?(now-media.at)/1000:0),0,media.duration||Number.MAX_SAFE_INTEGER);
  }
  const prettyTime=v=>{const q=Math.max(0,Math.floor(v));return q>=3600?`${Math.floor(q/3600)}:${pad(Math.floor(q/60)%60)}:${pad(q%60)}`:`${pad(Math.floor(q/60))}:${pad(q%60)}`;};
  function drawTimeline(now) {
    if(!nowPlaying)return;
    const d=media.duration;
    const p=getPosition(now);
    const shown=d>0?`${prettyTime(p)} / ${prettyTime(d)}`:audioButtonMode==='mic'?'LIVE':'';
    const frac=d>0?(p/d).toFixed(3):'0';
    const key=shown+frac;
    if(media.timelineKey===key)return;
    media.timelineKey=key;
    refs.mediaTime.textContent=shown;
    const hideProgress=!(d>0);
    if(refs.progress.hidden!==hideProgress) {
      refs.progress.hidden=hideProgress;
      if(!observesMediaSize)syncMediaStack();
    }
    refs.line.style.transform=`scaleX(${frac})`;
  }
  function syncMediaStack() {
    const height=refs.card.offsetHeight;
    if(height===lastCardHeight)return;
    lastCardHeight=height;
    body.style.setProperty('--media-height',`${height}px`);
  }

  function refreshMedia() {
    nowPlaying=settings.showmedia&&media.enabled&&!media.stopped&&!!media.title;
    refs.card.classList.toggle('hidden',!nowPlaying);
    refs.card.setAttribute('aria-hidden',String(!nowPlaying||S.cinema));
    body.classList.toggle('media-on',nowPlaying);
    if(nowPlaying) {
      refs.title.textContent=media.title;refs.artist.textContent=media.artist;
      refs.badge.textContent=audioButtonMode==='mic'?'LOCAL / LIVE':audioButtonMode==='synth'?'ORIGINAL SCORE':media.playing?'NOW PLAYING':'MEDIA SESSION';
      if(!media.playing&&!audioButtonMode&&media.duration)refs.badge.textContent='PAUSED';
      drawTimeline(performance.now());
      if(!observesMediaSize)syncMediaStack();
    }
    updatePaletteTarget();
  }

  const listeners={
    wallpaperRegisterAudioListener:receiveAudio,
    wallpaperRegisterMediaStatusListener:event=>{media.enabled=!!(event&&event.enabled);refreshMedia();},
    wallpaperRegisterMediaPropertiesListener:readMetadata,
    wallpaperRegisterMediaThumbnailListener:readCover,
    wallpaperRegisterMediaPlaybackListener:readPlayback,
    wallpaperRegisterMediaTimelineListener:readTimeline
  };
  for(const [name,callback] of Object.entries(listeners)) {
    if(typeof window[name]==='function')window[name](callback);
  }

  function updatePaletteTarget() {
    const preset=presets[settings.themepreset];
    const p=preset?preset.p:parseColor(settings.primarycolor);
    const s=preset?preset.s:parseColor(settings.secondarycolor);
    targetP=p;targetS=s;
    if(settings.syncmediacolor&&nowPlaying&&media.p) {
      const toNight=(color,base,amount)=>{
        const peak=Math.max(...color),lo=Math.min(...color);
        if(peak<.10||peak-lo<.07)return base;
        const norm=clamp(.83/peak,.84,2.7);
        return base.map((v,k)=>lerp(v,clamp(color[k]*norm+.035,.10,.96),amount));
      };
      targetP=toNight(media.p,p,.62);
      if(media.s)targetS=toNight(media.s,s,.53);
    }
  }
  const hue=c=>{
    const hi=Math.max(...c),lo=Math.min(...c),d=hi-lo;
    if(d<.02)return 36;
    if(hi===c[0])return 60*((c[1]-c[2])/d+6)%360;
    if(hi===c[1])return 60*((c[2]-c[0])/d+2);
    return 60*((c[0]-c[1])/d+4);
  };
  function updatePalette(t) {
    for(let i=0;i<3;i++) {
      const a=targetP[i]-S.primary[i],b=targetS[i]-S.secondary[i];
      S.primary[i]=Math.abs(a)<.0006?targetP[i]:S.primary[i]+a*t;
      S.secondary[i]=Math.abs(b)<.0006?targetS[i]:S.secondary[i]+b*t;
    }
    const p=colorText(S.primary),s=colorText(S.secondary);
    const key=p+'|'+s;
    if(key!==lastColorKey) {
      lastColorKey=key;
      const root=document.documentElement.style;
      S.primaryUi=colorText(S.primary.map((v,i)=>lerp(v,[.99,.92,.82][i],.26)));
      S.secondaryUi=colorText(S.secondary.map((v,i)=>lerp(v,[.70,.76,.87][i],.20)));
      root.setProperty('--accent',p);root.setProperty('--secondary',s);root.setProperty('--accent-ui',S.primaryUi);
      const preset=presets[settings.themepreset];
      plateTint=settings.syncmediacolor&&media.p&&nowPlaying ? ((hue(S.primary)-36+540)%360)-180 : preset?preset.plate:hue(S.primary)-36;
      refs.plate.style.setProperty('--plate-tint',`${plateTint.toFixed(1)}deg`);
    }
  }

  function clockAndSky(now) {
    const sec=Math.floor(now.getTime()/1000);
    const jump=phaseReset;
    if(sec===clock.second&&!jump)return;
    phaseReset=false;clock.second=sec;
    const h=now.getHours(),m=now.getMinutes();
    const real=`${pad(h)}:${pad(m)}`;
    const hour=settings.clock24h?h:(h%12||12);
    const marker=settings.clock24h?'':h>=12?'PM':'AM';
    const shown=`${pad(hour)}:${pad(m)}`;
    if(refs.clock.textContent!==shown){refs.clock.textContent=shown;refs.clock.dateTime=real;}
    refs.sec.textContent=pad(now.getSeconds());refs.ampm.textContent=marker;
    const ast=window.ChronolithAstronomy.compute(now);
    refs.jd.textContent=ast.jd;refs.gmst.textContent=ast.gmst;refs.sun.textContent=ast.solar;
    if(clock.phaseBucket!==Math.floor(sec/60)||jump) {
      clock.phaseBucket=Math.floor(sec/60);
      const ms=-now.getTimezoneOffset();
      const zone=`UTC${ms>=0?'+':'−'}${pad(Math.floor(Math.abs(ms)/60))}${ms%60?':'+pad(Math.abs(ms)%60):''}`;
      refs.zone.textContent=zone;
      const mon=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
      const day=['SUN','MON','TUE','WED','THU','FRI','SAT'];
      refs.date.textContent=`${day[now.getDay()]} ${pad(now.getDate())} ${mon[now.getMonth()]} ${now.getFullYear()}`;
      refs.moonPath.setAttribute('d',window.ChronolithAstronomy.moonPath(ast.brightness,ast.phase));
      refs.moonName.textContent=ast.phaseName;
      refs.moonLight.textContent=ast.illumination;
    }
  }

  function reflectUI() {
    refs.hud.classList.toggle('hidden',!settings.showclock);
    refs.hud.setAttribute('aria-hidden',String(!settings.showclock||S.cinema));
    body.classList.toggle('ui-off',!settings.showclock&&!settings.instrument);
    body.classList.toggle('instrument-on',settings.instrument);
    refs.motto.textContent=settings.custommotto;
    body.style.setProperty('--media-scale',String(settings.mediascale/100));
    if(!observesMediaSize)syncMediaStack();
    if(isWE)return;
    refs.palette.textContent=presets[settings.themepreset]?.name||'Custom';
    for(const b of themeButtons)b.setAttribute('aria-pressed',String(b.dataset.themeBtn===settings.themepreset));
    for(const el of controls) {
      const v=settings[el.dataset.prop];
      if(el.type==='checkbox')el.checked=v;
      else if(el.type==='color')el.value=colorHex(parseColor(v));
      else if(document.activeElement!==el||el.type!=='text')el.value=String(v);
      if(el.type==='range') {
        const key=el.dataset.prop;
        el.parentElement.querySelector('output').value=key==='mediascale'?`${Math.round(v)}%`:key==='renderscale'?`${Math.round(v*100)}%`:Number(v).toFixed(2);
      }
    }
    const conditions={custom:settings.themepreset==='custom',clock:settings.showclock,media:settings.showmedia,audio:settings.audioreactive,fixed:settings.qualitymode==='fixed',gpu:settings.qualitymode!=='plate'};
    for(const el of conditional)el.hidden=!conditions[el.dataset.when];
  }

  function applyMode(m) {
    mode=m;
    const plate=m==='plate'||m==='fallback'||m==='lost';
    body.classList.toggle('plate-mode',plate);
    if(m!=='boot')body.classList.remove('booting');
    body.dataset.renderMode=m;
    if(plate&&astrolabe)astrolabe.occupied=true;
  }
  function initializeRenderer() {
    if(renderer)return;
    renderer=new window.ChronolithRenderer($('gl-canvas'), kind=>{
      if(kind==='lost'||kind==='fallback')applyMode(kind);
      else if(settings.qualitymode!=='plate') {scaleKey='';fieldWait=true;}
    });
  }
  function selectScale() {
    const dpr=Math.min(devicePixelRatio||1,2);
    const px=innerWidth*innerHeight*dpr*dpr;
    const fixed=settings.qualitymode==='fixed';
    const eco=settings.qualitymode==='eco';
    const sw=!!renderer?.software;
    const key=[innerWidth,innerHeight,dpr,settings.qualitymode,settings.renderscale,sw].join('/');
    if(scaleKey!==key) {
      autoScale=fixed?settings.renderscale:clamp(Math.sqrt((sw?(eco?189000:365000):(eco?720000:2350000))/Math.max(1,px)),sw?.30:.38,sw?.80:eco?.73:1);
      scaleKey=key;
      S.effectiveScale=Math.round(autoScale*100)/100;
      msSamples=0;perfCount=0;adaptSince=performance.now();avgDt=0;
    }
    return {fixed,eco,sw,px};
  }
  function adapt(dt,meta,now) {
    if(capture||meta.fixed||meta.eco||settings.qualitymode==='plate'||!renderer?.supported)return;
    avgDt=avgDt?lerp(avgDt,dt,.055):dt;
    perfCount++;
    if(now-adaptSince<2900||perfCount<17||now-resumeTime<2400)return;
    const budget=1/(fpsLimit||60);
    const low=meta.sw?.28:.35;
    const hi=Math.min(meta.sw?.80:1,Math.sqrt((meta.sw?620000:4100000)/Math.max(1,meta.px)));
    if(avgDt>budget*1.30&&autoScale>low)autoScale=Math.max(low,autoScale*.83);
    else if(avgDt<budget*1.025&&autoScale+0.031<hi&&(!meta.sw||avgDt<.042))autoScale=Math.min(hi,autoScale+.042);
    S.effectiveScale=Math.round(autoScale*100)/100;
    adaptSince=now;perfCount=0;
  }
  function fpsBudget() {
    const mode=settings.qualitymode;
    const throttle=mode==='eco'?24:mode==='plate'||!renderer?.supported?30:0;
    return throttle?Math.min(fpsLimit||throttle,throttle):fpsLimit;
  }
  function resetCadence() {nextTime=0;lastFrame=-1;avgDt=0;perfCount=0;adaptSince=performance.now();}
  function freeze() {
    if(frameId!==null) {cancelAnimationFrame(frameId);frameId=null;}
    resetCadence();
  }
  function thaw() {
    resetCadence();resumeTime=performance.now();phaseReset=true;
    if(!capture&&!paused&&!document.hidden&&frameId===null)frameId=requestAnimationFrame(frame);
  }

  function idleAudio() {
    for(let i=0;i<128;i++) {
      const x=(i%64)/63;
      waitingBins[i]=(.004+.009*(.5+.5*Math.sin(S.time*1.35+x*12+i*.008)))*(1.-x*.49);
    }
  }
  function getSound(dt,now) {
    let bins=waitingBins;
    if(isWE&&now-lastAudio<450)bins=raw;
    else if(demo?.playing) {
      if(!demo.sample128Bins(waitingBins))waitingBins.fill(0);
      if(demo.mode==='synth'&&nowPlaying) {
        const tl=demo.getTimeline();
        if(tl) {media.position=tl.position;media.duration=tl.duration;media.at=now;}
      }
    } else idleAudio();
    astrolabe.updateSpectrum(bins,dt,settings.audiosensitivity,S.audioReactive);
    const channels=astrolabe.smoothBins;
    let low=0, mid=0, high=0;
    for(let i=0;i<64;i++) {
      const v=channels[i]+channels[64+i];
      if(i<8)low+=v;else if(i<27)mid+=v;else high+=v;
    }
    hitImpulse*=Math.exp(-dt*4.1);
    S.bass=lerp(S.bass,clamp(low/16+hitImpulse,0,1.22),1-Math.exp(-dt*12));
    S.mid=lerp(S.mid,mid/38,1-Math.exp(-dt*9));
    S.high=lerp(S.high,high/74,1-Math.exp(-dt*12));
  }

  function plateFrame() {
    const x=S.mouseX*4.3+Math.sin(S.flow*.23)*1.4,y=S.mouseY*3.9+Math.cos(S.flow*.19)*1.1;
    refs.plate.style.setProperty('--plate-x',`${x.toFixed(2)}px`);
    refs.plate.style.setProperty('--plate-y',`${y.toFixed(2)}px`);
    refs.plate.style.setProperty('--plate-zoom',(1.035+.007*Math.sin(S.flow*.46)+S.bass*.018).toFixed(4));
    refs.plate.style.setProperty('--plate-shade',(.65-S.bass*.23+.07*Math.sin(S.flow*.36)).toFixed(3));
  }

  function paint(dt,now,force=false) {
    if(settings.qualitymode==='plate') {
      if(mode!=='plate')applyMode('plate');
      plateFrame();
    } else {
      initializeRenderer();
      if(renderer.supported) {
        const ok=renderer.render(S);
        if(ok&&(!fieldWait||renderer.hasField||now-resumeTime>1600||force)) {
          fieldWait=false;
          const variant=renderer.hdr?'hdr':'ldr';
          if(mode!==variant)applyMode(variant);
        }
      }
      if(!renderer.supported) {
        if(mode!=='lost'&&mode!=='fallback')applyMode('fallback');
        plateFrame();
      }
    }
    astrolabe.render(S,dt);
  }

  function frame(now) {
    frameId=null;
    if(paused||document.hidden)return;
    frameId=requestAnimationFrame(frame);
    const fps=fpsBudget();
    const gap=fps?1000/fps:0;
    if(gap&&now+.75<nextTime)return;
    if(gap)nextTime=nextTime>0?Math.max(nextTime+gap,now+gap*.15):now+gap;
    const elapsed=lastFrame<0?Math.min(.04,gap/1000||1/60):Math.max(.001,(now-lastFrame)/1000);
    lastFrame=now;
    const dt=Math.min(elapsed,.20);
    const meta=selectScale();
    S.time+=dt;
    S.flow+=dt*(calm?0:settings.orbitspeed);
    const follow=1-Math.exp(-4.3*dt);
    const amp=calm?0:settings.cameraparallax;
    S.mouseX=lerp(S.mouseX,targetX*amp,follow);
    S.mouseY=lerp(S.mouseY,targetY*amp,follow);
    updatePalette(1-Math.exp(-dt*2.35));
    getSound(dt,now);
    paint(dt,now);
    if(settings.showclock)clockAndSky(new Date());
    drawTimeline(now);
    if(now-msSamples>.20*1000) {
      msSamples=now;
      displayFps=displayFps?lerp(displayFps,1/elapsed,.24):1/elapsed;
      if(ariaSettings) {
        const name={'hdr':'HDR / WEBGL2','ldr':'LDR / WEBGL2','plate':'2D / COMPATIBILITY','lost':'2D / CONTEXT LOST','fallback':'2D / FALLBACK'}[mode]||'INITIALIZING';
        const percent=renderer?.actualScale&&mode!=='plate'&&mode!=='fallback'&&mode!=='lost'?` · ${Math.round(renderer.actualScale*100)}%` : '';
        refs.fps.textContent=`${name}${percent} · ${Math.round(displayFps)} FPS`;
      }
    }
    adapt(elapsed,meta,now);
    const plugin=valuesForDevice();
    if(plugin&&now-ledTime>49) {
      ledTime=now;
      try {plugin.setAllDevicesByImageData(astrolabe.buildRGBHardwarePayload(S),100,20);}
      catch(e) {if(!outputWarned){outputWarned=true;console.warn('[Chronolith] Host RGB bridge:',e);}}
    }
  }

  function persist() {
    clearTimeout(persistId);
    persistId=setTimeout(()=>{
      try {localStorage.setItem(storageKey,JSON.stringify({settings,fpsLimit}));}catch(_e){}
    },250);
  }
  function toast(text) {
    refs.message.textContent=text;refs.message.hidden=false;
    clearTimeout(toastId);toastId=setTimeout(()=>{refs.message.hidden=true;},4200);
  }
  function drawer(show,focus=true) {
    ariaSettings=Boolean(show);
    refs.settings.hidden=!ariaSettings;
    const button=$('btn-inspector');
    button.setAttribute('aria-expanded',String(ariaSettings));
    if(focus) (ariaSettings?$('insp-close'):button).focus({preventScroll:true});
  }
  function cinema(next) {
    S.cinema=Boolean(next);
    body.classList.toggle('cinema',S.cinema);
    refs.dock.hidden=S.cinema;
    const restore=$('zen-restore-btn');
    restore.hidden=!S.cinema;
    drawer(false,false);
    document.activeElement?.blur?.();
    reflectUI();refreshMedia();
  }
  function demoUI() {
    const synth=audioButtonMode==='synth',mic=audioButtonMode==='mic';
    refs.synth.setAttribute('aria-pressed',String(synth));
    refs.synth.querySelector('.dock-caption').textContent=synth?'停止配乐':'试听配乐';
    refs.synth.setAttribute('aria-label',synth?'停止配乐 / Stop score':'试听配乐 / Play score');
    refs.mic.setAttribute('aria-pressed',String(mic));
    refs.mic.textContent=mic?'停用本机麦克风':'启用本机麦克风';
  }
  function demoStop() {
    if(demo)demo.stop();
    audioButtonMode='';
    Object.assign(media,{title:'',artist:'',duration:0,position:0,playing:false,stopped:false});
    readCover(null);demoUI();refreshMedia();
  }
  async function toggleAudio(next) {
    if(audioBusy)return;
    if(next===audioButtonMode){demoStop();return;}
    audioBusy=true;
    demoStop();
    try {
      if(!demo)demo=new window.CosmicAudioDemo();
      const ok=next==='synth'?await demo.startSynth():await demo.startMicrophone();
      if(ok===false)throw new Error('Audio unavailable');
      audioButtonMode=next;
      media.playing=true;media.stopped=false;
      if(next==='synth') {
        readMetadata(demo.trackMeta);
        readCover({primaryColor:'#ad5d35',secondaryColor:'#4f4eac'});
      }
      else readMetadata({title:'Local Microphone',artist:'Local stereo spectrum analysis'});
      demoUI();
    } catch(_e) {
      if(demo)demo.stop();
      toast(next==='mic'?'麦克风未开启：请检查浏览器权限，或改用配乐试听。':'当前浏览器无法播放配乐。壁纸仍可正常运行。');
    } finally {audioBusy=false;}
  }
  function wirePreview() {
    if(!capture&&!params.has('reset')) {
      try {
        const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
        if(saved?.settings)applyUserProperties(asProps(saved.settings));
        if(saved&&[0,15,30,60].includes(saved.fpsLimit))fpsLimit=saved.fpsLimit;
      } catch(_e){}
    }
    if(capture) return;
    if(params.get('view')==='wallpaper')return;
    body.classList.add('preview');
    refs.preview.hidden=false;
    for(const b of themeButtons)b.addEventListener('click',()=>applyUserProperties(asProps({themepreset:b.dataset.themeBtn})));
    $('inspector-form').addEventListener('submit',e=>e.preventDefault());
    for(const el of controls) {
      const range=el.type==='range', text=el.type==='text', color=el.type==='color';
      el.addEventListener(range||text||color?'input':'change',()=>{
        const value=el.type==='checkbox'?el.checked:range?Number(el.value):el.value;
        applyUserProperties(asProps({[el.dataset.prop]:value}));
      });
    }
    $('insp-fps').value=String(fpsLimit);
    $('insp-fps').addEventListener('change',event=>{
      window.wallpaperPropertyListener.applyGeneralProperties({fps:Number(event.target.value)});persist();
    });
    $('btn-inspector').addEventListener('click',()=>drawer(!ariaSettings));
    $('insp-close').addEventListener('click',()=>drawer(false));
    $('btn-zen').addEventListener('click',()=>cinema(true));
    $('zen-restore-btn').addEventListener('click',()=>cinema(false));
    refs.synth.addEventListener('click',()=>toggleAudio('synth'));
    refs.mic.addEventListener('click',()=>toggleAudio('mic'));
    $('btn-fullscreen').addEventListener('click',async()=>{
      try {
        if(document.fullscreenElement)await document.exitFullscreen();
        else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();
        else throw new Error('Fullscreen unavailable');
      } catch(_e) {toast('此预览不支持全屏，可在浏览器中使用 F11。');}
    });
    const upload=$('insp-backdrop');
    const clearBg=()=>{
      const old=liveBlob;liveBlob='';setBackdrop('');upload.value='';
      if(old)URL.revokeObjectURL(old);
    };
    upload.addEventListener('change',()=>{
      const file=upload.files[0];
      if(!file)return;
      if(file.size>25*1024*1024){toast('请选择小于 25 MB 的背景图。');upload.value='';return;}
      const old=liveBlob;
      liveBlob=URL.createObjectURL(file);setBackdrop(liveBlob);
      if(old)URL.revokeObjectURL(old);
    });
    $('btn-clear-backdrop').addEventListener('click',clearBg);
    $('btn-reset').addEventListener('click',()=>{
      document.activeElement?.blur?.();applyUserProperties(asProps(defaults));clearBg();
      fpsLimit=30;$('insp-fps').value='30';resetCadence();reflectUI();persist();toast('已恢复默认参数。');
    });
    window.addEventListener('keydown',event=>{
      if(event.key==='Escape') {if(S.cinema)cinema(false);else if(ariaSettings)drawer(false);}
    });
  }

  window.addEventListener('pointermove',e=>{
    if(e.target instanceof Element&&e.target.closest('#preview-ui')) { targetX=targetY=0; return; }
    targetX=clamp(e.clientX/Math.max(innerWidth,1)*2-1,-1,1);
    targetY=clamp(1-e.clientY/Math.max(innerHeight,1)*2,-1,1);
  },{passive:true});
  const recenter=()=>{targetX=targetY=0;};
  document.addEventListener('pointerleave',recenter,{passive:true});
  window.addEventListener('blur',recenter);
  window.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||paused||calm||!(e.target instanceof Element)||e.target.closest('#preview-ui'))return;
    const x=clamp(e.clientX/Math.max(1,innerWidth),0,1), y=clamp(e.clientY/Math.max(1,innerHeight),0,1);
    if(astrolabe)astrolabe.spawnRipple(x,y);
    S.impact={x,y,t:S.time};
    hitImpulse=Math.min(.43,hitImpulse+.23);
  },{passive:true});
  window.addEventListener('resize',()=>{
    if(astrolabe)astrolabe.resize();
    scaleKey='';
  },{passive:true});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) {
      freeze();
      if(!isWE&&(demo?.playing||audioBusy))demoStop();
    } else thaw();
  });
  window.addEventListener('pagehide',()=>{if(demo)demo.stop();});

  astrolabe=new window.AstrolabeOverlay($('hud-canvas'),$('rgb-led-canvas'));
  if(!isWE)wirePreview();
  reflectUI();refreshMedia();updatePalette(1);clockAndSky(new Date());
  syncMediaStack();
  if(observesMediaSize)new ResizeObserver(syncMediaStack).observe(refs.card,{box:'border-box'});
  else window.addEventListener('resize',syncMediaStack,{passive:true});
  if(settings.qualitymode!=='plate')initializeRenderer();
  if(!capture)thaw();

  // Deterministic, opt-in capture surface for cover art and regression sampling.
  // Not exposed in a normal wallpaper session.
  if(capture)window.ChronolithCapture={
    async draw(options={}) {
      if(options.properties)applyUserProperties(asProps(options.properties));
      if(settings.qualitymode!=='plate') {
        initializeRenderer();
        if(renderer?.fieldReady)await renderer.fieldReady;
      }
      if(document.fonts?.ready)await document.fonts.ready;
      if(options.cinema!==undefined)cinema(options.cinema);
      S.effectiveScale=options.scale||1;
      S.time=options.time??3.90;S.flow=options.flow??S.time;
      S.mouseX=options.x||0;S.mouseY=options.y||0;
      updatePalette(1);getSound(.034,performance.now());
      paint(1/60,performance.now(),true);
      if(options.date) {phaseReset=true;clockAndSky(new Date(options.date));}
      return {mode,scale:renderer?.actualScale||1,profiles:renderer?.targets?.map(t=>[t.w,t.h])||[],error:renderer?.supported?renderer.gl.getError():0};
    },
    gl:()=>renderer?.gl||null
  };
})();
