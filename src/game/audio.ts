import type {SaveData} from './storage';
import type {Driver} from './simulation';
import type {TrackId} from './content';
import {EngineVoice,ENGINE_BANKS,engineBank,engineLayers,type EngineBank} from './engine-voice';
import {publicUrl} from './urls';

export async function decodeTrackAudio(ctx:BaseAudioContext,name:string,source:'wav'|'ogg',production=import.meta.env.PROD) {
  const decode = async (extension:string) => {
    const response = await fetch(publicUrl(`assets/audio/${name}.${extension}`),{signal:AbortSignal.timeout(source==='ogg'?20000:15000)});
    if (!response.ok) throw new Error(`Audio unavailable: ${name}.${extension}`);
    return ctx.decodeAudioData(await response.arrayBuffer());
  };
  if (!production) return decode(source);
  if (document.createElement('audio').canPlayType('audio/ogg; codecs="opus"')) {
    try { return await decode('opus'); }
    catch { /* Some browsers advertise playback support but cannot decode this container in Web Audio. */ }
  }
  return decode('mp3');
}

const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n));
const target=(param:AudioParam,value:number,t:number,fade=.035)=>{param.cancelScheduledValues(t);param.setTargetAtTime(value,t,fade);};
type Layer={source:AudioBufferSourceNode;gain:GainNode};
/** Bounded five-layer engine; all buffers are shared by player and nearby opponents. */
class SampleVoice {
  bank?:EngineBank;layers:Layer[]=[];filter:BiquadFilterNode;body:BiquadFilterNode;gain:GainNode;pan:StereoPannerNode;
  constructor(private ctx:AudioContext,output:AudioNode,private buffers:Map<string,AudioBuffer>){
    this.filter=ctx.createBiquadFilter();this.filter.type='lowpass';this.filter.Q.value=.45;
    this.body=ctx.createBiquadFilter();this.body.type='lowshelf';this.body.frequency.value=185;
    this.gain=ctx.createGain();this.gain.gain.value=0;this.pan=ctx.createStereoPanner();
    this.filter.connect(this.body);this.body.connect(this.gain);this.gain.connect(this.pan);this.pan.connect(output);
  }
  update(id:string,rpm:number,load:number,volume:number,pan=0,doppler=1){
    const bank=engineBank(id),t=this.ctx.currentTime;
    if(bank!==this.bank){
      this.layers.forEach(({source,gain})=>{target(gain.gain,0,t,.01);source.stop(t+.06);source.onended=()=>{source.disconnect();gain.disconnect();};});this.layers=[];this.bank=bank;
      for(const base of ENGINE_BANKS[bank]){const source=this.ctx.createBufferSource(),gain=this.ctx.createGain();source.buffer=this.buffers.get(`${bank}-${base/1000}`)!;source.loop=true;gain.gain.value=0;source.connect(gain);gain.connect(this.filter);source.start();this.layers.push({source,gain});}
    }
    engineLayers(bank,rpm).forEach((layer,i)=>{target(this.layers[i].source.playbackRate,layer.rate*doppler,t,.045);target(this.layers[i].gain.gain,layer.gain,t,.045);});
    const orion=id==='orion-r';
    target(this.filter.frequency,650+rpm*.6+load*(orion?3450:2700),t,.055);
    target(this.body.gain,orion?1.4+load*1.1:0,t,.07);target(this.gain.gain,volume*(.32+load*.68),t);target(this.pan.pan,clamp(pan,-1,1),t,.06);
  }
  silence(){target(this.gain.gain,0,this.ctx.currentTime,.02);}
  dispose(){for(const {source,gain} of this.layers){source.stop();source.disconnect();gain.disconnect();}this.layers=[];this.filter.disconnect();this.body.disconnect();this.gain.disconnect();this.pan.disconnect();}
}
export function tireIntensity(driver:Pick<Driver,'speed'|'drift'|'sideSpeed'|'brakeInput'|'airborne'>){
  if(driver.airborne>.05)return 0;
  return clamp((Math.abs(driver.drift)*.85+Math.abs(driver.sideSpeed)*.1+driver.brakeInput*.48)*Math.min(1,Math.abs(driver.speed)/18));
}
export function speedAudioMix(speed:number,boost:number,cockpit:boolean,enclosed:boolean){
  const energy=clamp(Math.abs(speed)/102);
  return {
    wind:energy**1.75*(cockpit?.106:enclosed?.135:.205),
    cutoff:(cockpit?.50:enclosed?.68:1)*(320+2120*energy),
    boost:boost===2?.17:boost===3?.139:boost===1?.108:0,
  };
}

export class AudioSystem {
  context?:AudioContext;ready=false;starting?:Promise<void>;samplesLoading?:Promise<void>;sampleStatus:'idle'|'loading'|'ready'|'fallback'='idle';
  settings:SaveData['settings'];muted=false;voice=new EngineVoice();lastUpdate=0;
  master?:GainNode;engineBus?:GainNode;effectsBus?:GainNode;musicGain?:GainNode;limiter?:DynamicsCompressorNode;
  private playerVoice?:SampleVoice;private rivals:SampleVoice[]=[];private buffers=new Map<string,AudioBuffer>();
  private fallback?:OscillatorNode;private fallbackGain?:GainNode;private wind?:GainNode;private tires?:GainNode;private tireFilter?:BiquadFilterNode;private squeal?:OscillatorNode;private squealHarmonic?:OscillatorNode;private squealGain?:GainNode;private turbo?:OscillatorNode;private turboFilter?:BiquadFilterNode;private turboGain?:GainNode;private boost?:GainNode;private scrape?:GainNode;
  private windFilter?:BiquadFilterNode;private boostFilter?:BiquadFilterNode;private lastBoost=0;
  private loops:AudioScheduledSourceNode[]=[];private transients=new Set<AudioScheduledSourceNode>();private lastDriver:Driver|null=null;private lastImpact=0;private lastLanding=0;private lastThrottle=0;private lastPop=-10;private score?:AudioBufferSourceNode;
  private scoreRequest?:Promise<void>;
  private scoreWanted=false;
  private scoreRetryAfter=0;
  private scoreName='slipstream-signal';
  private underpass=false;
  private wet=false;
  private reflection?:GainNode;
  previewUntil=0;previewId='vanta';
  constructor(settings:SaveData['settings']){this.settings=settings;}
  start(){if(this.starting)return this.starting;this.starting=this.initialize().finally(()=>this.starting=undefined);return this.starting;}
  private async initialize(){
    if(this.context){if(this.context.state==='suspended')await this.context.resume();return;}
    const ctx=new AudioContext({latencyHint:'interactive'});
    try{
      this.master=ctx.createGain();this.master.gain.value=0;
      this.limiter=ctx.createDynamicsCompressor();this.limiter.threshold.value=-8;this.limiter.knee.value=10;this.limiter.ratio.value=8;this.limiter.attack.value=.003;this.limiter.release.value=.16;
      this.master.connect(this.limiter);this.limiter.connect(ctx.destination);
      this.engineBus=ctx.createGain();this.effectsBus=ctx.createGain();this.musicGain=ctx.createGain();
      for(const bus of [this.engineBus,this.effectsBus,this.musicGain]){bus.gain.value=0;bus.connect(this.master);}
      // Multi-tap stereo diffused concrete reflections give tunnels spatial depth without feedback.
      const chamber=ctx.createBiquadFilter();
      chamber.type='lowpass';chamber.frequency.value=1850;
      this.reflection=ctx.createGain();this.reflection.gain.value=0;
      this.engineBus.connect(chamber);
      for(const [seconds,amount,side] of [[.032,.52,-.75],[.061,.40,.70],[.104,.27,-.42],[.158,.17,.45]]){
        const tap=ctx.createDelay(.25),level=ctx.createGain(),pan=ctx.createStereoPanner();
        tap.delayTime.value=seconds;level.gain.value=amount;pan.pan.value=side;
        chamber.connect(tap);tap.connect(level);level.connect(pan);pan.connect(this.reflection);
      }
      this.reflection.connect(this.master);
      this.fallback=ctx.createOscillator();this.fallback.type='sawtooth';this.fallbackGain=ctx.createGain();this.fallbackGain.gain.value=0;
      const low=ctx.createBiquadFilter();low.frequency.value=1500;this.fallback.connect(low);low.connect(this.fallbackGain);this.fallbackGain.connect(this.engineBus);this.fallback.start();this.loops.push(this.fallback);
      // Subtle high-RPM turbo/supercharger induction whine for S-class supercars.
      this.turbo=ctx.createOscillator();this.turbo.type='sine';this.turboFilter=ctx.createBiquadFilter();this.turboFilter.type='bandpass';this.turboFilter.frequency.value=2800;this.turboFilter.Q.value=3.2;this.turboGain=ctx.createGain();this.turboGain.gain.value=0;
      this.turbo.connect(this.turboFilter);this.turboFilter.connect(this.turboGain);this.turboGain.connect(this.engineBus);this.turbo.start();this.loops.push(this.turbo);
      const noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),data=noise.getChannelData(0);let seed=714;
      for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=(seed/4294967296)*2-1;}
      this.buffers.set('noise',noise);
      const bed=(frequency:number,type:BiquadFilterType)=>{const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();source.buffer=noise;source.loop=true;filter.type=type;filter.frequency.value=frequency;filter.Q.value=.7;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(this.effectsBus!);source.start();this.loops.push(source);return {gain,filter};};
      const wind=bed(650,'lowpass');this.wind=wind.gain;this.windFilter=wind.filter;
      const tire=bed(1750,'bandpass');this.tires=tire.gain;this.tireFilter=tire.filter;
      const boost=bed(2400,'bandpass');this.boost=boost.gain;this.boostFilter=boost.filter;
      // Filtered dual-harmonic tire rubber scrub instead of a raw single sine wave.
      const squealBand=ctx.createBiquadFilter();squealBand.type='bandpass';squealBand.frequency.value=1380;squealBand.Q.value=2.1;
      this.squealGain=ctx.createGain();this.squealGain.gain.value=0;
      this.squeal=ctx.createOscillator();this.squeal.type='triangle';
      this.squealHarmonic=ctx.createOscillator();this.squealHarmonic.type='sine';
      const harmLevel=ctx.createGain();harmLevel.gain.value=.38;
      this.squeal.connect(squealBand);this.squealHarmonic.connect(harmLevel);harmLevel.connect(squealBand);
      squealBand.connect(this.squealGain);this.squealGain.connect(this.effectsBus);
      this.squeal.start();this.squealHarmonic.start();this.loops.push(this.squeal,this.squealHarmonic);
      await ctx.resume();this.context=ctx;this.ready=true;
      this.samplesLoading=this.loadSamples(ctx);
    }catch(error){this.ready=false;this.loops=[];await ctx.close().catch(()=>{});throw error;}
  }
  private async loadSamples(ctx:AudioContext){
    this.sampleStatus='loading';
    const names=[...Object.entries(ENGINE_BANKS).flatMap(([bank,rpms])=>rpms.map(rpm=>`${bank}-${rpm/1000}`)),'impact-light','impact-heavy','scrape'];
    try{
      const decoded=await Promise.all(names.map(async name=>[name,await decodeTrackAudio(ctx,name,'wav')] as const));
      if(this.context!==ctx||ctx.state==='closed')return;
      decoded.forEach(([name,buffer])=>this.buffers.set(name,buffer));
      this.playerVoice=new SampleVoice(ctx,this.engineBus!,this.buffers);this.rivals=Array.from({length:2},()=>new SampleVoice(ctx,this.engineBus!,this.buffers));
      const source=ctx.createBufferSource();source.buffer=this.buffers.get('scrape')!;source.loop=true;this.scrape=ctx.createGain();this.scrape.gain.value=0;source.connect(this.scrape);this.scrape.connect(this.effectsBus!);source.start();this.loops.push(source);
      this.sampleStatus='ready';
    }catch{if(this.context===ctx)this.sampleStatus='fallback';}
  }
  setUnderpass(value:boolean){this.underpass=value;}
  setWet(value:boolean){this.wet=value;}
  setCircuit(id:TrackId){
    const name=id==='coast'||id==='city'?'slipstream-signal':`circuit-${id}`;
    if(name===this.scoreName)return;
    this.score?.stop();this.score?.disconnect();this.score=undefined;
    this.buffers.delete(this.scoreName);
    this.scoreName=name;this.scoreRetryAfter=0;
  }
  preview(id:string){this.previewId=id;this.previewUntil=(this.context?.currentTime??0)+2.5;}
  cancelPreview(){this.previewUntil=0;}
  update(driver:Driver|null,playing:boolean,rivals:Driver[]=[],trackLength=1,camera=0,freeRev:number|null=null){
    const ctx=this.context;if(!ctx||!this.ready)return;
    const t=ctx.currentTime,dt=this.lastUpdate?clamp(t-this.lastUpdate,0,.1):1/60;this.lastUpdate=t;
    target(this.master!.gain,this.muted?0:.72,t,.015);target(this.engineBus!.gain,this.settings.engine,t);target(this.effectsBus!.gain,this.settings.effects,t);target(this.musicGain!.gain,this.settings.music*.40,t,.15);
    const enclosed=this.underpass&&playing&&!!driver;
    target(this.reflection!.gain,enclosed?.38:0,t,.12);
    const preview=!driver&&this.previewUntil>t&&!this.muted,active=playing||preview;
    const throttle=freeRev??(preview?Math.sin(clamp((this.previewUntil-t)/2.5)*Math.PI)*.9:driver?.speed&&driver.speed<0?driver.brakeInput:driver?.throttle??0);
    const activeId=preview?this.previewId:driver?.spec.id??'vanta';
    const engine=this.voice.update(activeId,Math.abs(driver?.speed??0),active?throttle:0,dt,driver?.gear,freeRev!==null||preview||(driver?.airborne??0)>.05);
    const gain=active?(engine.shift?.48:1)*(camera===2?.72:camera===4?.83:1):0;
    this.playerVoice?.update(activeId,engine.rpm,engine.load,gain);
    target(this.fallback!.frequency,engine.frequency,t,.05);target(this.fallbackGain!.gain,!this.playerVoice?gain*.08:0,t);
    const isSupercar=driver?driver.spec.class==='S':activeId==='veneno'||activeId==='cavallo-575'||activeId==='lf-gt'||activeId==='orion-r'||activeId==='spectre'||activeId==='stratos';
    const spool=active&&isSupercar?clamp((engine.rpm-3400)/5400)*(.35+engine.load*.65):0;
    const boostLevel=playing?(driver?.boost??0):0;
    if(this.turbo&&this.turboFilter&&this.turboGain){
      const whineFreq=1900+spool*2950+(boostLevel>0?450:0);
      target(this.turbo.frequency,whineFreq,t,.06);
      target(this.turboFilter.frequency,whineFreq,t,.06);
      target(this.turboGain.gain,spool*gain*(boostLevel>0?.020:.013),t,.06);
    }
    const speed=Math.abs(driver?.speed??0),tire=driver&&playing?tireIntensity(driver):0;
    const airflow=speedAudioMix(playing?speed:0,boostLevel,camera===4,enclosed);
    target(this.wind!.gain,airflow.wind,t,.11);
    target(this.windFilter!.frequency,airflow.cutoff,t,.09);
    // Wet tarmac shifts tire response from dry rubber screech into higher-frequency water hiss.
    const wetHiss=this.wet?clamp(speed/85)*.11:0;
    target(this.tires!.gain,tire*(this.wet?.34:.26)+wetHiss,t,.035);
    target(this.tireFilter!.frequency,(this.wet?1750:1000)+tire*(this.wet?2100:1700),t,.05);
    const baseSqueal=680+tire*370+Math.sin(t*21)*16;
    target(this.squeal!.frequency,baseSqueal,t,.03);
    if(this.squealHarmonic)target(this.squealHarmonic.frequency,baseSqueal*1.48,t,.03);
    target(this.squealGain!.gain,tire*tire*(this.wet?.020:.052),t,.035);
    target(this.boost!.gain,airflow.boost,t,.065);
    target(this.boostFilter!.frequency,boostLevel===2?1560:boostLevel===3?3200:2340,t,.08);
    if(this.scrape)target(this.scrape.gain,playing?(driver?.scrape??0)*.32:0,t,.035);
    // Two nearest rivals, distance attenuation, stereo passing and bounded Doppler.
    const nearby=playing&&driver?rivals.filter(d=>d!==driver&&!d.eliminated&&d.finishTime===null).map(d=>{const dz=((d.distance-driver.distance+trackLength/2)%trackLength+trackLength)%trackLength-trackLength/2,dx=d.lateral-driver.lateral;return {d,dz,dx,distance:Math.hypot(dx,dz)};}).filter(o=>o.distance<60).sort((a,b)=>a.distance-b.distance).slice(0,2):[];
    this.rivals.forEach((voice,i)=>{const other=nearby[i];if(!other){voice.silence();return;}const {d,dz,dx,distance}=other;const rpm=950+Math.abs(d.speed)*86*[3.1,2.13,1.58,1.23,1,.84,.72][d.gear-1];const radial=(d.speed-(driver?.speed??0))*dz/Math.max(1,distance),doppler=clamp(343/(343+radial),.88,1.12);const pan=(dx*Math.cos(driver!.heading)+dz*Math.sin(driver!.heading))/Math.max(4,distance);voice.update(d.spec.id,rpm,.3+d.throttle*.7,.24/(1+(distance/9)**2),pan,doppler);});
    if(driver!==this.lastDriver){this.lastDriver=driver;this.lastImpact=driver?.impactSerial??0;this.lastLanding=driver?.landingSerial??0;this.lastThrottle=0;this.lastBoost=0;}
    if(boostLevel&&boostLevel!==this.lastBoost&&this.settings.effects>0){
      if(boostLevel===2)this.oscTone(88,.26,.12,this.effectsBus!,0,1.62,'triangle');
      if(boostLevel===3)this.oscTone(540,.19,.11,this.effectsBus!,0,1.56,'sine');
      this.burst('noise',boostLevel===2?.19:.13,.095,this.effectsBus!,boostLevel===2?2000:2900);
    }
    if(playing||!driver)this.lastBoost=boostLevel;
    if(driver){
      if(playing&&driver.impactSerial!==this.lastImpact)this.impact(driver.impact,false);
      if(playing&&driver.landingSerial!==this.lastLanding)this.impact(driver.landingImpact,true);
      this.lastImpact=driver.impactSerial;this.lastLanding=driver.landingSerial;
    }
    if(active&&engine.changed)this.burst('noise',.055,.10,this.engineBus!,engine.downshift?185:115);
    if(active&&this.lastThrottle>.58&&throttle<.16&&engine.rpm>3400&&t-this.lastPop>.32){
      this.lastPop=t;
      // Staggered off-throttle exhaust crackle and overrun burble sequence.
      this.burst('noise',.065,.13,this.engineBus!,320,0);
      this.burst('noise',.085,.095,this.engineBus!,215,.065);
      if(engine.rpm>5400)this.burst('noise',.055,.075,this.engineBus!,410,.135);
    }
    this.lastThrottle=throttle;
    this.scoreWanted=playing&&!this.muted&&this.settings.music>0;
    if(this.scoreWanted&&!this.score&&!this.scoreRequest&&t>=this.scoreRetryAfter){
      this.scoreRequest=this.playScore(ctx).finally(()=>{this.scoreRequest=undefined;});
    }else if(!this.scoreWanted&&this.score){this.score.stop();this.score.disconnect();this.score=undefined;}
  }
  private async playScore(ctx:AudioContext){
    const name=this.scoreName;
    try{
      let buffer=this.buffers.get(name);
      if(!buffer){
        buffer=await decodeTrackAudio(ctx,name,'ogg');
        if(ctx!==this.context||name!==this.scoreName)return;
        this.buffers.set(name,buffer);
      }
      if(!this.scoreWanted||this.muted||ctx!==this.context||name!==this.scoreName)return;
      const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
      source.connect(this.musicGain!);source.start();this.score=source;
    }catch{if(name===this.scoreName)this.scoreRetryAfter=ctx.currentTime+60;}
  }
  private track(source:AudioScheduledSourceNode,nodes:AudioNode[]){this.transients.add(source);source.onended=()=>{this.transients.delete(source);source.disconnect();nodes.forEach(n=>n.disconnect());};}
  private burst(name:string,duration:number,gain:number,bus:AudioNode,frequency=18000,delay=0){
    const ctx=this.context;if(!ctx||this.muted||this.transients.size>=12)return;
    const buffer=this.buffers.get(name)??this.buffers.get('noise')!;const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),level=ctx.createGain();
    const t=ctx.currentTime+delay;source.buffer=buffer;filter.frequency.value=frequency;level.gain.setValueAtTime(0,t);level.gain.linearRampToValueAtTime(gain,t+.004);level.gain.exponentialRampToValueAtTime(.0001,t+duration);
    source.connect(filter);filter.connect(level);level.connect(bus);this.track(source,[filter,level]);source.start(t);source.stop(t+Math.min(duration,buffer.duration));
  }
  private impact(strength:number,landing:boolean){if(this.settings.effects<=0||strength<.04)return;this.burst(strength>.45?'impact-heavy':'impact-light',landing?.28:.42,clamp(strength)*.95,this.effectsBus!,landing?750:7500);this.oscTone(landing?52:76,.16,strength*.12,this.effectsBus!);}
  private oscTone(freq:number,duration:number,gain:number,bus:AudioNode,delay=0,tailRatio=.62,type:OscillatorType='sine'){
    const ctx=this.context;if(!ctx||this.muted||this.transients.size>=12)return;const osc=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+delay;
    osc.type=type;osc.frequency.setValueAtTime(freq,t);osc.frequency.exponentialRampToValueAtTime(freq*tailRatio,t+duration);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+.004);g.gain.exponentialRampToValueAtTime(.0001,t+duration);osc.connect(g);g.connect(bus);this.track(osc,[g]);osc.start(t);osc.stop(t+duration);
  }
  tone(freq=700,duration=.1,gain=.1){if(!this.ready||this.muted||this.settings.effects<=0||!this.effectsBus)return;this.oscTone(freq,duration,gain,this.effectsBus);}
  countdown(count:number){
    const bus=this.effectsBus;
    if(!this.ready||this.muted||this.settings.effects<=0||!bus)return;
    if(count===0){
      this.oscTone(100,.32,.27,bus,0,.48,'triangle');
      this.oscTone(660,.2,.17,bus,0,1.12);
      this.oscTone(990,.24,.12,bus,.055,1.04);
    }else if(count>=1&&count<=3){
      const pitch=440+(3-count)*68;
      this.oscTone(pitch,.115,.16,bus,0,.91,'triangle');
      this.oscTone(pitch*2,.058,.07,bus,0,.71);
    }
  }
  finish(won:boolean){
    const bus=this.effectsBus;
    if(!this.ready||this.muted||this.settings.effects<=0||!bus)return;
    this.oscTone(78,.35,.19,bus,0,.54,'triangle');
    const notes=won?[392,494,587,784]:[440,523,587];
    notes.forEach((pitch,index)=>this.oscTone(pitch,index===notes.length-1?.37:.22,.115,bus,index*.085,1,'triangle'));
  }
  diagnostics(){return {ready:this.ready,samples:this.sampleStatus,decoded:this.buffers.size,transients:this.transients.size,engineLayers:(this.playerVoice?.layers.length??0)+this.rivals.reduce((n,v)=>n+v.layers.length,0),rpm:this.voice.rpm,context:this.context?.state};}
  async dispose(){this.ready=false;this.scoreWanted=false;this.score?.stop();this.score?.disconnect();this.score=undefined;this.cancelPreview();this.playerVoice?.dispose();this.rivals.forEach(v=>v.dispose());this.loops.forEach(s=>{try{s.stop();s.disconnect();}catch{}});this.transients.forEach(s=>{try{s.stop();s.disconnect();}catch{}});const ctx=this.context;this.context=undefined;this.buffers.clear();await ctx?.close();}
}
