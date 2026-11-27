/* CHRONOLITH / ASTRARIUM · instrument print, stereo ribbon and ephemeris */
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const fade = (a,b,x) => { const v=clamp((x-a)/(b-a),0,1);return v*v*(3-2*v); };
  const axis = Array.from({length:64}, (_,i)=>{
    const q = -1.30 + i/63*2.60;
    return [Math.cos(q),Math.sin(q)];
  });
  const pad = n => String(n).padStart(2,'0');

  class AstrolabeOverlay {
    constructor(canvas,rgbCanvas) {
      this.canvas=canvas;
      this.ctx=canvas.getContext('2d');
      this.rgb=rgbCanvas.getContext('2d',{willReadFrequently:true});
      this.packed=new Uint8Array(6000);
      this.smoothBins=new Float32Array(128);
      this.peakBins=new Float32Array(128);
      this.hold=new Float32Array(128);
      this.ripples=[];
      this.resize();
    }

    resize() {
      this.w=Math.max(1,innerWidth);this.h=Math.max(1,innerHeight);
      const px=this.w*this.h;
      this.dpr=Math.max(.55,Math.min(devicePixelRatio||1,2,Math.sqrt(7.5e6/px)));
      this.canvas.width=Math.max(1,Math.round(this.w*this.dpr));
      this.canvas.height=Math.max(1,Math.round(this.h*this.dpr));
      this.ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
      this.occupied=false;
      const s=Math.min(this.h,this.w);
      const r=s*.457, t=s*.348;
      const hair=new Path2D(), ticks=new Path2D(), ink=new Path2D(), cross=new Path2D();
      for(const [a,b] of [[-.96,-.39],[.45,.9],[2.26,2.60],[3.53,4.28],[4.56,4.90],[1.35,1.7]]) {
        hair.moveTo(r*Math.cos(a),r*Math.sin(a));hair.arc(0,0,r,a,b);
      }
      for(let i=0;i<144;i++) {
        const a=i*TAU/144;
        const ang=Math.atan2(Math.sin(a),Math.cos(a));
        if(!([[-.96,-.39],[.45,.9],[2.26,2.60],[-2.75,-2.0],[-1.72,-1.38],[1.35,1.7]]).some(([a,b])=>ang>=a&&ang<=b)) continue;
        const a1=Math.cos(a), a2=Math.sin(a), major=i%12===0, m=major?7:i%6===0?5:2.8;
        const path=major?ink:ticks;
        path.moveTo((r-m)*a1,(r-m)*a2);path.lineTo(r*a1,r*a2);
      }
      for(const [a,l] of [[-.74,7],[.76,5],[2.48,5],[-2.27,7]]) {
        const x=Math.cos(a)*t,y=Math.sin(a)*t;
        cross.moveTo(x-l,y);cross.lineTo(x+l,y);
        cross.moveTo(x,y-l);cross.lineTo(x,y+l);
      }
      for(const [a,length] of [[-Math.PI/2,12],[Math.PI/2,10]]) {
        cross.moveTo(Math.cos(a)*(r-6),Math.sin(a)*(r-6));cross.lineTo(Math.cos(a)*(r+length-6),Math.sin(a)*(r+length-6));
      }
      this.paths=[hair,ticks,ink,cross];
    }

    spawnRipple(nx,ny) {
      this.ripples.push({x:nx,y:ny,a:0});
      if(this.ripples.length>4) this.ripples.shift();
    }

    updateSpectrum(raw,dt,sensitivity,enable) {
      const rise=1-Math.exp(-dt*28), fall=1-Math.exp(-dt*7.4);
      for(let i=0;i<128;i++) {
        const target=enable?clamp(raw[i]*sensitivity||0,0,1.25):0;
        const cur=this.smoothBins[i];
        const val=cur+(target-cur)*(target>cur?rise:fall);
        this.smoothBins[i]=val;
        if(val>=this.peakBins[i]) {this.peakBins[i]=val;this.hold[i]=.13;}
        else if(this.hold[i]>0) this.hold[i]-=dt;
        else this.peakBins[i]=Math.max(val,this.peakBins[i]-dt*.90);
      }
    }

    render(state,dt) {
      const {ctx,w,h}=this;
      const scope=state.instrument&&!state.cinema;
      const eq=state.audioReactive && state.visualizerStyle==='equatorial'&&!state.cinema;
      const ribbon=state.audioReactive && state.visualizerStyle==='horizon'&&!state.cinema;
      if(!scope&&!eq&&!ribbon&&!this.ripples.length&&!this.occupied) return;
      ctx.clearRect(0,0,w,h);
      this.occupied=scope||eq||ribbon||this.ripples.length>0;
      const primary=state.primaryUi;
      const cool=state.secondaryUi;
      const unit=Math.min(w,h);
      const x=w/2-state.mouseX*unit*.007,y=h/2+state.mouseY*unit*.006;
      if(scope) this.drawRulers(x,y,state,unit,primary,cool);
      if(eq) this.drawEquator(x,y,state,unit,primary,cool);
      if(ribbon) this.drawRibbon(state,primary,cool);
      for(let i=this.ripples.length-1;i>=0;i--) {
        const r=this.ripples[i];r.a+=dt;
        if(r.a>1.16) {this.ripples.splice(i,1);continue;}
        const gain=Math.pow(1-r.a/1.16,2.4)*Math.min(1,r.a*20);
        const radius=.004*unit+r.a*unit*.66;
        ctx.lineWidth=.75;
        ctx.strokeStyle=`rgba(${primary},${gain*.35})`;
        ctx.beginPath();ctx.arc(r.x*w,r.y*h,radius,0,TAU);ctx.stroke();
        ctx.strokeStyle=`rgba(${cool},${gain*.25})`;
        ctx.beginPath();ctx.arc(r.x*w,r.y*h,radius*.86,0,TAU);ctx.stroke();
      }
    }

    drawRulers(x,y,state,unit,primary,cool) {
      const {ctx,paths}=this;
      ctx.save();ctx.translate(x,y);
      ctx.rotate(Math.sin(state.flow*.048)*.083);
      ctx.lineWidth=.7;ctx.strokeStyle=`rgba(${primary},.20)`;ctx.stroke(paths[0]);
      ctx.lineWidth=.65;ctx.strokeStyle=`rgba(${primary},.18)`;ctx.stroke(paths[1]);
      ctx.lineWidth=1;ctx.strokeStyle=`rgba(${primary},.38)`;ctx.stroke(paths[2]);
      ctx.lineWidth=.65;ctx.strokeStyle=`rgba(${cool},.22)`;ctx.stroke(paths[3]);
      if(unit>480) {
        const r=unit*.477,s=Math.max(7,unit*.009);
        ctx.font=`${s}px Plex, monospace`;
        ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillStyle=`rgba(${primary},.42)`;
        for(const [a,text] of [[-.72,'04'],[-2.50,'20'],[1.57,'12']]) ctx.fillText(text,r*Math.cos(a),r*Math.sin(a));
      }
      ctx.restore();
    }

    drawEquator(x,y,state,unit,primary,cool) {
      const {ctx}=this;
      const r=unit*.403,max=unit*.080;
      ctx.save();ctx.translate(x,y);ctx.rotate(-.18);
      ctx.lineWidth=clamp(unit*.00110,.7,1.9);
      for(let ch=0;ch<2;ch++) {
        const step=ch*64;
        const dir=ch===0?-1:1;
        for(let f=0;f<2;f++) {
          ctx.beginPath();
          for(let i=f*32;i<(f+1)*32;i++) {
            const v=this.smoothBins[step+i];
            const [xp,yp]=axis[63-i];
            const mask=.44+.56*Math.abs(yp);
            const h=(.65+max*Math.pow(Math.max(0,v-.009),.9))*mask;
            ctx.moveTo(dir*xp*r,yp*r);ctx.lineTo(dir*xp*(r+h),yp*(r+h));
          }
          ctx.strokeStyle=`rgba(${f?cool:primary},${.18 + .23*(f?state.high:state.bass)})`;
          ctx.stroke();
        }
        ctx.fillStyle=`rgba(${primary},.60)`;
        for(let i=0;i<64;i++) {
          const peak=this.peakBins[step+i];
          if(peak<.1) continue;
          const [xp,yp]=axis[63-i];
          const f=r+2.8+max*Math.pow(peak,.9)*(.44+.56*Math.abs(yp));
          const s=clamp(1+peak*.65,1.2,2.1);
          ctx.fillRect(dir*xp*f-s*.5,yp*f-s*.5,s,s);
        }
      }
      ctx.restore();
    }

    drawRibbon(state,primary,cool) {
      const {ctx,w,h}=this;
      const span=Math.min(w*.46,Math.max(h*.69,w*.22)), dx=span/128;
      const start=w*.5-span*.5,y=h-Math.max(69,h*.109), max=Math.min(78,h*.102);
      if(this.yRibbon!==y||this.xRibbon!==start||this.primaryRibbon!==primary||this.secondaryRibbon!==cool) {
        this.yRibbon=y;this.xRibbon=start;this.primaryRibbon=primary;this.secondaryRibbon=cool;
        const g=ctx.createLinearGradient(start,y,start+span,y);
        g.addColorStop(0,`rgba(${cool},.20)`);g.addColorStop(.50,`rgba(${primary},.65)`);g.addColorStop(1,`rgba(${cool},.20)`);
        this.gr=g;
      }
      ctx.strokeStyle=`rgba(${primary},.19)`;ctx.lineWidth=.6;
      ctx.beginPath();ctx.moveTo(start-8,y);ctx.lineTo(start+span+8,y);ctx.stroke();
      ctx.lineWidth=Math.max(.76,dx*.35);ctx.strokeStyle=this.gr;
      ctx.beginPath();
      for(let i=0;i<128;i++) {
        let k=i<64?63-i:i;
        const q=Math.pow(Math.max(0,this.smoothBins[k]-.011),.78);
        const x=start+(i+.5)*dx;
        const height=.7+max*q;
        ctx.moveTo(x,y+height*.23);ctx.lineTo(x,y-height);
      }
      ctx.stroke();
      ctx.fillStyle=`rgba(${primary},.55)`;
      for(let i=0;i<128;i++) {
        const k=i<64?63-i:i;
        const q=this.peakBins[k];
        if(q>.12)ctx.fillRect(start+(i+.5)*dx-.75,y-max*Math.pow(q,.78)-4,1.5,1.5);
      }
    }

    buildRGBHardwarePayload(state) {
      const c=this.rgb,p=state.primary,s=state.secondary;
      const breath=.19+.085*Math.sin(state.time*.92);
      const center=.33+state.bass*.22;
      const rgb=(color,strength)=>`rgb(${color.map(v=>Math.round(clamp(v*strength,0,1)*255)).join(',')})`;
      const g=c.createLinearGradient(0,0,100,0);
      g.addColorStop(0,rgb(s,breath*.70));g.addColorStop(.17,rgb(s,breath));
      g.addColorStop(.5,rgb(p,center+breath*.38));g.addColorStop(.8,rgb(s,breath));g.addColorStop(1,rgb(s,breath*.62));
      c.fillStyle=g;c.fillRect(0,0,100,20);
      for(let i=0;i<50;i++) {
        const band=Math.floor(i/49*58);
        for(let ch=0;ch<2;ch++) {
          const level=clamp(this.smoothBins[ch*64+band],0,1);
          if(level<=.06) continue;
          const bar=Math.round(level*20);
          const tone=p.map((v,k)=>Math.round((v*(1-band/61)+s[k]*(band/61))*255));
          c.fillStyle=`rgba(${tone.join(',')},${level*.86})`;
          c.fillRect(ch===0?49-i:50+i,20-bar,1,bar);
        }
      }
      const rgba=c.getImageData(0,0,100,20).data, data=this.packed;
      for(let i=0,j=0;i<rgba.length;i+=4) {data[j++]=rgba[i];data[j++]=rgba[i+1];data[j++]=rgba[i+2];}
      return String.fromCharCode.apply(null,data);
    }
  }

  // UTC-based JD; UTC approximates UT1 for the decorative GMST clock. Solar
  // and lunar longitudes use low-order J2000 terms (not an observing ephemeris).
  function compute(date) {
    const circle=(v,m)=>((v%m)+m)%m;
    const sin = v=>Math.sin(circle(v,360)*DEG);
    const jd=date.getTime()/86400000+2440587.5, d=jd-2451545.0;
    const t=d/36525;
    const gmstArc=circle(280.46061837+360.98564736629*d+.000387933*t*t-t*t*t/38710000,360);
    const sec=Math.floor(gmstArc*240);
    const gmst=`${pad(Math.floor(sec/3600))}h ${pad(Math.floor(sec/60)%60)}m ${pad(sec%60)}s`;
    const solM=357.52910+.98560028*d-.0001537*t*t;
    const sun=circle(280.46646+.98564736*d+.0003032*t*t
      +(1.914602-.004817*t)*sin(solM)+.019993*sin(solM*2)+.000289*sin(solM*3),360);
    const L=218.3164477+13.17639648*d-.0015786*t*t;
    const D=297.8501921+12.19074912*d-.0018819*t*t;
    const M=134.9633964+13.06499295*d+.0087414*t*t;
    const F=93.2720950+13.22935024*d-.0036539*t*t;
    const moon=L+6.289*sin(M)+1.274*sin(2*D-M)+.658*sin(2*D)+.214*sin(2*M)
      -.186*sin(solM)-.114*sin(2*F)+.059*sin(2*D-2*M)+.057*sin(2*D-solM-M)
      +.053*sin(2*D+M)+.046*sin(2*D-solM)+.041*sin(solM-M)-.035*sin(D)-.031*sin(solM+M)
      -.015*sin(2*F-2*D)+.011*sin(2*D-4*M);
    const lat=5.128*sin(F)+.280*sin(M+F)+.277*sin(M-F)+.173*sin(2*D-F)+.055*sin(2*D+F-M)+.046*sin(2*D-F-M);
    const angle=circle(moon-sun,360);
    const phase=angle/360;
    const brightness=clamp((1-Math.cos(angle*DEG)*Math.cos(lat*DEG))*.5,0,1);
    const names=['NEW MOON','WAXING CRESCENT','FIRST QUARTER','WAXING GIBBOUS','FULL MOON','WANING GIBBOUS','LAST QUARTER','WANING CRESCENT'];
    let name;
    if(phase<.022||phase>.978)name=names[0];
    else if(phase<.232)name=names[1];else if(phase<.268)name=names[2];
    else if(phase<.478)name=names[3];else if(phase<.522)name=names[4];
    else if(phase<.732)name=names[5];else if(phase<.768)name=names[6];else name=names[7];
    return {jd:jd.toFixed(4),gmst,solar:`${sun.toFixed(2)}°`,phase,brightness,phaseName:name,illumination:`${Math.round(brightness*100)}%`};
  }

  function moonPath(brightness,phase) {
    const cx=16,top=6,bottom=26,R=10;
    if(brightness<.0025) return '';
    const wax=phase<.5;
    const k=1-2*brightness;
    const a=Math.abs(k)*R;
    const sweep=Number(wax=== (k<0));
    const start=`M ${cx} ${top} A ${R} ${R} 0 0 ${Number(wax)} ${cx} ${bottom}`;
    return a<.04?`${start} Z`:`${start} A ${a.toFixed(3)} ${R} 0 0 ${sweep} ${cx} ${top} Z`;
  }
  window.AstrolabeOverlay=AstrolabeOverlay;
  window.ChronolithAstronomy={compute,moonPath};
})();
