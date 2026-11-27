/* ASTRARIUM · Event Horizon Passacaglia, an original generated preview score.
 * This module is dormant inside Wallpaper Engine. It plays only after a
 * gesture. A microphone stream is analysed locally and never routes to output.
 */
(function () {
  'use strict';
  const tempo=81, beat=60/tempo, stepLength=beat/4, loopSteps=16*64;
  const HZ = key => 440*Math.pow(2,(key-69)/12);
  const mode=[
    [38,[50,57,60,64,65,69]], [34,[46,53,57,60,62,65]],
    [41,[48,55,57,60,64,67]], [36,[48,55,58,62,63,67]],
    [38,[50,57,60,64,65,72]], [33,[45,52,55,59,60,64]],
    [46,[46,53,57,60,62,69]], [36,[48,55,58,62,65,67]]
  ];
  const figure=[0,3,1,4,2,5,1,3,0,2,4,1,5,4,2,1];

  class CosmicAudioDemo {
    constructor() {
      this.playing=false;this.mode='none';this.epoch=0;this.graph=null;
      this.ctx=null;this.stream=null;this.timer=null;this.voices=new Set();
      this.trackMeta={title:'Event Horizon Passacaglia',artist:'Astrarium · Original procedural score'};
    }

    async open() {
      if(!this.ctx) {
        const Context=window.AudioContext||window.webkitAudioContext;
        if(!Context)return false;
        const c=this.ctx=new Context({latencyHint:'interactive'});
        const split=this.split=c.createChannelSplitter(2);
        this.analyzers=[c.createAnalyser(),c.createAnalyser()];
        this.buffers=[];
        const mute=c.createGain();mute.gain.value=0;mute.connect(c.destination);
        let i=0;
        for(const a of this.analyzers) {
          a.fftSize=4096;a.smoothingTimeConstant=.61;a.minDecibels=-96;a.maxDecibels=-26;
          split.connect(a,i++);a.connect(mute);
          this.buffers.push(new Uint8Array(a.frequencyBinCount));
        }
        const nyquist=c.sampleRate/2, low=Math.max(21,nyquist/2048*1.5), high=Math.min(15300,nyquist*.94);
        const axis=Array.from({length:65},(_,j)=>low*(high/low)**(j/64));
        this.edges=axis.map(f=>Math.round(f/nyquist*2048));
        this.speaker=c.createDynamicsCompressor();
        this.speaker.threshold.value=-16;this.speaker.knee.value=23;this.speaker.ratio.value=3.2;this.speaker.attack.value=.014;this.speaker.release.value=.21;
        this.speaker.connect(c.destination);
      }
      if(this.ctx.state==='suspended'||this.ctx.state==='interrupted')await this.ctx.resume();
      return this.ctx.state!=='closed';
    }

    synthBus() {
      const c=this.ctx;
      const output=c.createGain(), input=c.createGain(), wet=c.createGain();
      output.gain.value=.32;wet.gain.value=.21;
      input.connect(output);output.connect(this.speaker);output.connect(this.split);
      const delayL=c.createDelay(2.4),delayR=c.createDelay(2.4), feedback=c.createGain();
      const merge=c.createChannelMerger(2), lp=c.createBiquadFilter();
      delayL.delayTime.value=beat*.75;delayR.delayTime.value=beat*1.25;
      feedback.gain.value=.27;
      lp.type='lowpass';lp.frequency.value=3500;
      delayL.connect(lp);lp.connect(delayR);delayR.connect(feedback);feedback.connect(delayL);
      delayL.connect(merge,0,0);delayR.connect(merge,0,1);merge.connect(wet);wet.connect(output);
      return {output,input,send:delayL,feedback};
    }

    async startSynth() {
      this.stop();const token=this.epoch;
      if(!await this.open()||token!==this.epoch)return false;
      this.graph=this.synthBus();
      this.next=this.start=this.ctx.currentTime+.08;this.step=0;
      this.mode='synth';this.playing=true;
      const schedule=()=>{
        if(this.mode!=='synth'||token!==this.epoch)return;
        const now=this.ctx.currentTime;
        if(this.next<now-.05) {
          const skip=Math.ceil((now-this.next)/stepLength);
          this.next+=skip*stepLength;this.step+=skip;
        }
        while(this.next<now+.15) {
          this.play(this.next,this.step++);
          this.next+=stepLength;
        }
      };
      schedule();this.timer=setInterval(schedule,34);
      return true;
    }

    play(t,count) {
      const index=count%loopSteps;
      const bar=Math.floor(index/16), pos=index%16;
      const [bass,notes]=mode[Math.floor(bar/2)%mode.length];
      const stanza=Math.floor(bar/16);
      if(pos===0) {
        this.voice(t,HZ(bass-12)*2.02,beat*3.95,'sine',.22,{pan:0,fall:HZ(bass-12),attack:.52,cut:185});
        for(let i=0;i<3;i++)this.voice(t,HZ(notes[i+1]-12),beat*5.3,'triangle',.046,{pan:(i-1)*.61,attack:beat*1.5,cut:490+i*220,send:.35,detune:i-1});
      }
      if(pos===0||pos===8||(bar%4===3&&pos===14))
        this.voice(t,112,.36,'sine',pos===0?.47:.26,{pan:0,fall:33,attack:.014});
      if(pos===3||pos===7||pos===11||(bar%2!==0&&pos===13))
        this.voice(t,3870+Math.sin(index*1.3)*260,.075,'triangle',.042,{pan:pos%8===3?-.66:.57,attack:.004});
      if(pos%2===0||((stanza===1||stanza===3)&&pos%4===3)) {
        const note=notes[figure[(pos+bar%4)%16]];
        this.voice(t,HZ(note+(bar%8===7&&pos>=10?12:0)),beat*(pos===0?.88:1.24),'triangle',pos%4===0?.17:.103,
          {pan:Math.sin(index*.31)*.78,attack:.012,cut:HZ(note)*3.4,send:.53});
      }
      if(stanza!==0&&bar%4===2&&(pos===1||pos===12))
        this.voice(t,HZ(notes[pos===1?4:2]+12),beat*2.2,'sine',.042,{pan:pos===1?.67:-.72,attack:.03,send:.84});
    }

    voice(t,hz,length,type,volume,opts) {
      const c=this.ctx,b=this.graph;
      const osc=c.createOscillator(), gain=c.createGain(), pan=c.createStereoPanner();
      osc.type=type;osc.frequency.setValueAtTime(hz,t);
      if(opts.fall)osc.frequency.exponentialRampToValueAtTime(opts.fall,t+length*.76);
      if(opts.detune)osc.detune.setValueAtTime(opts.detune,t);
      let path=osc, filter;
      if(opts.cut) {
        filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.setValueAtTime(opts.cut,t);
        filter.frequency.exponentialRampToValueAtTime(Math.max(hz*.84,opts.cut*.45),t+length*.88);
        path.connect(filter);path=filter;
      }
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(volume,t+opts.attack);
      gain.gain.exponentialRampToValueAtTime(.0001,t+length);
      pan.pan.value=opts.pan;path.connect(gain);gain.connect(pan);pan.connect(b.input);
      let send;
      if(opts.send) {send=c.createGain();send.gain.value=opts.send;gain.connect(send);send.connect(b.send);}
      this.voices.add(osc);
      osc.onended=()=>{
        this.voices.delete(osc);osc.disconnect();filter?.disconnect();gain.disconnect();pan.disconnect();send?.disconnect();
      };
      osc.start(t);osc.stop(t+length+.013);
    }

    async startMicrophone() {
      this.stop();const token=this.epoch;
      if(!navigator.mediaDevices?.getUserMedia||!await this.open()||token!==this.epoch)return false;
      try {
        const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:2}},video:false});
        if(token!==this.epoch){stream.getTracks().forEach(t=>t.stop());return false;}
        this.stream=stream;
        const c=this.ctx, src=this.mic=c.createMediaStreamSource(stream);
        const count=stream.getAudioTracks()[0]?.getSettings?.().channelCount||1;
        if(count<2) {
          const m=this.mono=c.createChannelMerger(2);
          src.connect(m,0,0);src.connect(m,0,1);m.connect(this.split);
        } else src.connect(this.split);
        this.mode='mic';this.playing=true;
        return true;
      } catch(_e) {return false;}
    }

    stop() {
      const token=++this.epoch;
      this.playing=false;this.mode='none';
      clearInterval(this.timer);this.timer=null;
      if(this.graph) {
        const graph=this.graph;
        const now=this.ctx.currentTime;
        graph.output.gain.setTargetAtTime(.00001,now,.027);
        graph.feedback.gain.setTargetAtTime(0,now,.027);
        for(const voice of this.voices) {try {voice.stop(now+.12);}catch(_e){}}
        setTimeout(()=>{graph.output.disconnect();graph.feedback.disconnect();},180);
        this.graph=null;
      }
      if(this.stream) {this.stream.getTracks().forEach(t=>t.stop());this.stream=null;}
      if(this.mic) {this.mic.disconnect();this.mic=null;}
      if(this.mono) {this.mono.disconnect();this.mono=null;}
      if(this.ctx)setTimeout(()=>{if(token===this.epoch&&!this.playing&&this.ctx.state==='running')this.ctx.suspend().catch(()=>{});},270);
    }

    sample128Bins(data) {
      if(!this.playing||!this.analyzers)return false;
      for(let side=0;side<2;side++) {
        const buf=this.buffers[side];
        this.analyzers[side].getByteFrequencyData(buf);
        for(let i=0;i<64;i++) {
          const low=this.edges[i], high=Math.max(low+1,this.edges[i+1]);
          let sum=0,peak=0;
          for(let j=low;j<high;j++) {const v=buf[j];sum+=v*v;peak=Math.max(peak,v);}
          const signal=(.58*Math.sqrt(sum/(high-low))+.42*peak)/255;
          data[side*64+i]=Math.min(1,Math.pow(Math.max(0,signal-.075),1.46)*.89);
        }
      }
      return true;
    }

    getTimeline() {
      if(this.mode!=='synth')return null;
      const duration=loopSteps*stepLength;
      return {position:Math.max(0,this.ctx.currentTime-this.start)%duration,duration};
    }
  }
  window.CosmicAudioDemo=CosmicAudioDemo;
})();
