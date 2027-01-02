import type {SaveData} from './storage';
import type {Driver} from './simulation';
import type {TrackId} from './content';
import {EngineVoice,ENGINE_BANKS,engineBank,engineLayers,vehicleAcoustics,type EngineBank,type VehicleAcousticProfile} from './engine-voice';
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

function makeSaturationCurve(amount:number):Float32Array<ArrayBuffer>{
  const samples=256,curve=new Float32Array(new ArrayBuffer(samples*4));
  const k=1+amount*16;
  for(let i=0;i<samples;i++){
    const x=(i*2)/samples-1;
    curve[i]=Math.tanh(x*k)/Math.tanh(k);
  }
  return curve;
}

const driveCurves=[0,.15,.3,.45,.6].map(makeSaturationCurve);
const pickCurve=(drive:number)=>driveCurves[Math.min(driveCurves.length-1,Math.max(0,Math.round(drive*6.5)))];
const peakCeilingCurve=(()=>{
  const samples=1025,curve=new Float32Array(new ArrayBuffer(samples*4));
  const knee=.78,headroom=.16; // Linear up to 0.78, smooth tanh saturation asymptotically capped at 0.94 (< 0.99).
  for(let i=0;i<samples;i++){
    const x=(i*2)/(samples-1)-1,a=Math.abs(x);
    curve[i]=a<=knee?x:Math.sign(x)*(knee+headroom*Math.tanh((a-knee)/headroom));
  }
  return curve;
})();

type Layer={source:AudioBufferSourceNode;gain:GainNode};
/** Multi-layer engine voice with 3-band per-car formant EQ, WOT exhaust saturation, and cockpit muffler. */
class SampleVoice {
  bank?:EngineBank;layers:Layer[]=[];
  shaper:WaveShaperNode;filter:BiquadFilterNode;lowShelf:BiquadFilterNode;midPeak:BiquadFilterNode;hiShelf:BiquadFilterNode;gain:GainNode;pan:StereoPannerNode;
  private lastDrive=-1;
  constructor(private ctx:AudioContext,output:AudioNode,private buffers:Map<string,AudioBuffer>){
    this.shaper=ctx.createWaveShaper();this.shaper.oversample='none';this.shaper.curve=driveCurves[1];
    this.filter=ctx.createBiquadFilter();this.filter.type='lowpass';this.filter.Q.value=.5;
    this.lowShelf=ctx.createBiquadFilter();this.lowShelf.type='lowshelf';this.lowShelf.frequency.value=160;
    this.midPeak=ctx.createBiquadFilter();this.midPeak.type='peaking';this.midPeak.frequency.value=1800;this.midPeak.Q.value=1.2;
    this.hiShelf=ctx.createBiquadFilter();this.hiShelf.type='highshelf';this.hiShelf.frequency.value=4200;
    this.gain=ctx.createGain();this.gain.gain.value=0;this.pan=ctx.createStereoPanner();
    this.shaper.connect(this.filter);this.filter.connect(this.lowShelf);this.lowShelf.connect(this.midPeak);this.midPeak.connect(this.hiShelf);this.hiShelf.connect(this.gain);this.gain.connect(this.pan);this.pan.connect(output);
  }
  update(id:string,bankRpm:number,load:number,volume:number,pan=0,doppler=1,cockpit=false,bonnet=false,distanceAirLpf=18000){
    const profile=vehicleAcoustics(id),bank=profile.bank,t=this.ctx.currentTime;
    if(profile.sampleMix<=0.001){
      target(this.gain.gain,0,t,.025);
      return;
    }
    if(bank!==this.bank){
      this.layers.forEach(({source,gain})=>{target(gain.gain,0,t,.01);source.stop(t+.06);source.onended=()=>{source.disconnect();gain.disconnect();};});this.layers=[];this.bank=bank;
      for(const base of ENGINE_BANKS[bank]){
        const buf=this.buffers.get(`${bank}-${base/1000}`)!;
        const source=this.ctx.createBufferSource(),gain=this.ctx.createGain();
        source.buffer=buf;source.loop=true;gain.gain.value=0;
        source.connect(gain);gain.connect(this.shaper);
        // Randomize loop phase across layers to prevent cyclic beating at steady throttle.
        source.start(0,(Math.random()*buf.duration)%Math.max(.05,buf.duration));
        this.layers.push({source,gain});
      }
    }
    const driveLevel=profile.drive*(.35+load*.65);
    const curveIdx=Math.min(driveCurves.length-1,Math.max(0,Math.round(driveLevel*6.5)));
    if(curveIdx!==this.lastDrive){this.shaper.curve=pickCurve(driveLevel);this.lastDrive=curveIdx;}
    engineLayers(bank,bankRpm).forEach((layer,i)=>{
      target(this.layers[i].source.playbackRate,clamp(layer.rate*profile.samplePitchScale*doppler,.48,2.2),t,.04);
      target(this.layers[i].gain.gain,layer.gain,t,.04);
    });
    const baseCutoff=680+bankRpm*.64+load*2900+profile.eq.lpfBias;
    const perspectiveCutoff=cockpit?Math.min(baseCutoff,2450):bonnet?baseCutoff*1.12:baseCutoff;
    target(this.filter.frequency,clamp(Math.min(perspectiveCutoff,distanceAirLpf),320,16000),t,.05);
    target(this.lowShelf.frequency,profile.eq.lowFreq,t,.08);
    target(this.lowShelf.gain,profile.eq.lowGain+(cockpit?2.2:0),t,.08);
    target(this.midPeak.frequency,profile.eq.midFreq,t,.08);
    target(this.midPeak.Q,profile.eq.midQ,t,.08);
    target(this.midPeak.gain,profile.eq.midGain*(.55+load*.45)+(bonnet?1.8:0),t,.07);
    target(this.hiShelf.frequency,profile.eq.hiFreq,t,.08);
    target(this.hiShelf.gain,cockpit?profile.eq.hiGain-4.5:profile.eq.hiGain*(.5+load*.5),t,.07);
    target(this.gain.gain,volume*profile.sampleMix*(.34+load*.66),t);
    target(this.pan.pan,clamp(pan,-1,1),t,.055);
  }
  silence(){target(this.gain.gain,0,this.ctx.currentTime,.025);}
  dispose(){for(const {source,gain} of this.layers){source.stop();source.disconnect();gain.disconnect();}this.layers=[];this.shaper.disconnect();this.filter.disconnect();this.lowShelf.disconnect();this.midPeak.disconnect();this.hiShelf.disconnect();this.gain.disconnect();this.pan.disconnect();}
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
    buffet:energy>0.45?Math.pow((energy-0.45)/0.55,1.5)*(cockpit?.09:.135):0,
  };
}

export interface RaceAudioEnvironment {
  wetness?: number;
  shoulder?: boolean;
  finalLap?: boolean;
  trackId?: TrackId;
}

export class AudioSystem {
  context?:AudioContext;ready=false;starting?:Promise<void>;samplesLoading?:Promise<void>;sampleStatus:'idle'|'loading'|'ready'|'fallback'='idle';
  settings:SaveData['settings'];muted=false;voice=new EngineVoice();lastUpdate=0;
  master?:GainNode;engineBus?:GainNode;effectsBus?:GainNode;musicGain?:GainNode;musicFilter?:BiquadFilterNode;limiter?:DynamicsCompressorNode;
  private playerVoice?:SampleVoice;private rivals:SampleVoice[]=[];private buffers=new Map<string,AudioBuffer>();
  private fallback?:OscillatorNode;private fallbackGain?:GainNode;
  // Physically-modeled per-car synthesis layers
  private harmA?:OscillatorNode;private harmB?:OscillatorNode;private harmFilter?:BiquadFilterNode;private harmGain?:GainNode;
  private evSub?:OscillatorNode;private evWhine?:OscillatorNode;private evPwm?:OscillatorNode;private evFilter?:BiquadFilterNode;private evGain?:GainNode;
  private gbOsc?:OscillatorNode;private gbFilter?:BiquadFilterNode;private gbGain?:GainNode;
  private turbo?:OscillatorNode;private turboNoise?:GainNode;private turboFilter?:BiquadFilterNode;private turboGain?:GainNode;
  // Surface, tire, wind, boost, scrape beds
  private wind?:GainNode;private windFilter?:BiquadFilterNode;private aeroBuffet?:GainNode;
  private roadRoll?:GainNode;private roadRollFilter?:BiquadFilterNode;
  private shoulderRoll?:GainNode;private shoulderFilter?:BiquadFilterNode;
  private tires?:GainNode;private tireFilter?:BiquadFilterNode;
  private squeal?:OscillatorNode;private squealHarmonic?:OscillatorNode;private squealGain?:GainNode;
  private boost?:GainNode;private boostFilter?:BiquadFilterNode;
  private scrape?:GainNode;private scrapeSource?:AudioBufferSourceNode;
  // Runtime state
  private lastBoost=0;private turboPsi=0;private lastBov=-10;private lastJointBucket=-1;
  private rivalPrevDz=new Map<number,number>();private lastWhoosh=-10;
  private loops:AudioScheduledSourceNode[]=[];private transients=new Set<AudioScheduledSourceNode>();
  private lastDriver:Driver|null=null;private lastImpact=0;private lastLanding=0;private lastThrottle=0;private lastPop=-10;
  private score?:AudioBufferSourceNode;private scoreRequest?:Promise<void>;private scoreWanted=false;private scoreRetryAfter=0;
  private scoreName='slipstream-signal';private scoreStartedAt=0;private scoreOffset=0;
  private underpass=false;private wetness=0;private reflection?:GainNode;
  previewUntil=0;previewId='vanta';
  constructor(settings:SaveData['settings']){this.settings=settings;}
  start(){if(this.starting)return this.starting;this.starting=this.initialize().finally(()=>this.starting=undefined);return this.starting;}

  private async initialize(){
    if(this.context){if(this.context.state==='suspended')await this.context.resume();return;}
    const ctx=new AudioContext({latencyHint:'interactive'});
    try{
      this.master=ctx.createGain();this.master.gain.value=0;
      this.limiter=ctx.createDynamicsCompressor();this.limiter.threshold.value=-9;this.limiter.knee.value=8;this.limiter.ratio.value=12;this.limiter.attack.value=.001;this.limiter.release.value=.12;
      const safetyClip=ctx.createWaveShaper();safetyClip.oversample='none';safetyClip.curve=peakCeilingCurve;
      this.master.connect(this.limiter);this.limiter.connect(safetyClip);safetyClip.connect(ctx.destination);
      this.engineBus=ctx.createGain();this.effectsBus=ctx.createGain();this.musicGain=ctx.createGain();
      this.musicFilter=ctx.createBiquadFilter();this.musicFilter.type='lowpass';this.musicFilter.frequency.value=16000;this.musicFilter.Q.value=.6;
      this.engineBus.gain.value=0;this.engineBus.connect(this.master);
      this.effectsBus.gain.value=0;this.effectsBus.connect(this.master);
      this.musicGain.gain.value=0;this.musicGain.connect(this.musicFilter);this.musicFilter.connect(this.master);

      // Multi-tap stereo concrete/timber reflections for underpasses, alpine galleries, and covered bridges.
      const chamber=ctx.createBiquadFilter();chamber.type='lowpass';chamber.frequency.value=2100;
      this.reflection=ctx.createGain();this.reflection.gain.value=0;
      const fxSend=ctx.createGain();fxSend.gain.value=.45;
      this.engineBus.connect(chamber);
      this.effectsBus.connect(fxSend);fxSend.connect(chamber);
      for(const [seconds,amount,side] of [[.032,.52,-.75],[.061,.40,.70],[.104,.27,-.42],[.158,.17,.45]]){
        const tap=ctx.createDelay(.25),level=ctx.createGain(),pan=ctx.createStereoPanner();
        tap.delayTime.value=seconds;level.gain.value=amount;pan.pan.value=side;
        chamber.connect(tap);tap.connect(level);level.connect(pan);pan.connect(this.reflection);
      }
      this.reflection.connect(this.master);

      // Fallback oscillator before samples decode.
      this.fallback=ctx.createOscillator();this.fallback.type='sawtooth';this.fallbackGain=ctx.createGain();this.fallbackGain.gain.value=0;
      const low=ctx.createBiquadFilter();low.frequency.value=1500;this.fallback.connect(low);low.connect(this.fallbackGain);this.fallbackGain.connect(this.engineBus);this.fallback.start();this.loops.push(this.fallback);

      // 1. Firing-order harmonic combustion reinforcement layer (differentiates flat-6, cross-plane V8, flat-plane V8, V6, V12).
      this.harmA=ctx.createOscillator();this.harmA.type='sawtooth';
      this.harmB=ctx.createOscillator();this.harmB.type='triangle';
      const harmBMix=ctx.createGain();harmBMix.gain.value=.65;
      this.harmFilter=ctx.createBiquadFilter();this.harmFilter.type='bandpass';this.harmFilter.frequency.value=480;this.harmFilter.Q.value=1.4;
      this.harmGain=ctx.createGain();this.harmGain.gain.value=0;
      this.harmA.connect(this.harmFilter);this.harmB.connect(harmBMix);harmBMix.connect(this.harmFilter);
      this.harmFilter.connect(this.harmGain);this.harmGain.connect(this.engineBus);
      this.harmA.start();this.harmB.start();this.loops.push(this.harmA,this.harmB);

      // 2. Quad-motor EV & hybrid electric inverter whine (primary voice on Terzo Millennio; hybrid assist on LaFerrari & Revuelto).
      this.evSub=ctx.createOscillator();this.evSub.type='triangle';
      this.evWhine=ctx.createOscillator();this.evWhine.type='sine';
      this.evPwm=ctx.createOscillator();this.evPwm.type='sine';
      const evSubMix=ctx.createGain();evSubMix.gain.value=.75;
      const evPwmMix=ctx.createGain();evPwmMix.gain.value=.24;
      this.evFilter=ctx.createBiquadFilter();this.evFilter.type='lowpass';this.evFilter.frequency.value=6500;this.evFilter.Q.value=1.8;
      this.evGain=ctx.createGain();this.evGain.gain.value=0;
      this.evSub.connect(evSubMix);evSubMix.connect(this.evFilter);
      this.evWhine.connect(this.evFilter);
      this.evPwm.connect(evPwmMix);evPwmMix.connect(this.evFilter);
      this.evFilter.connect(this.evGain);this.evGain.connect(this.engineBus);
      this.evSub.start();this.evWhine.start();this.evPwm.start();this.loops.push(this.evSub,this.evWhine,this.evPwm);

      // 3. Straight-cut GT3 / GT1 sequential gearbox whine.
      this.gbOsc=ctx.createOscillator();this.gbOsc.type='sawtooth';
      this.gbFilter=ctx.createBiquadFilter();this.gbFilter.type='bandpass';this.gbFilter.frequency.value=1800;this.gbFilter.Q.value=5.2;
      this.gbGain=ctx.createGain();this.gbGain.gain.value=0;
      this.gbOsc.connect(this.gbFilter);this.gbFilter.connect(this.gbGain);this.gbGain.connect(this.engineBus);
      this.gbOsc.start();this.loops.push(this.gbOsc);

      // Shared white noise buffer for wind, turbo intake, tires, road roll, shoulders, and exhaust transients.
      const noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),data=noise.getChannelData(0);let seed=714;
      for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=(seed/4294967296)*2-1;}
      this.buffers.set('noise',noise);

      // 4. Stateful twin-turbo compressor whistle + intake air rush (only enabled on true turbocharged cars).
      this.turbo=ctx.createOscillator();this.turbo.type='sine';
      this.turboFilter=ctx.createBiquadFilter();this.turboFilter.type='bandpass';this.turboFilter.frequency.value=3200;this.turboFilter.Q.value=3.6;
      this.turboGain=ctx.createGain();this.turboGain.gain.value=0;
      const turboAir=ctx.createBufferSource();turboAir.buffer=noise;turboAir.loop=true;
      const turboAirFilter=ctx.createBiquadFilter();turboAirFilter.type='bandpass';turboAirFilter.frequency.value=3600;turboAirFilter.Q.value=1.8;
      this.turboNoise=ctx.createGain();this.turboNoise.gain.value=0;
      turboAir.connect(turboAirFilter);turboAirFilter.connect(this.turboNoise);this.turboNoise.connect(this.engineBus);
      this.turbo.connect(this.turboFilter);this.turboFilter.connect(this.turboGain);this.turboGain.connect(this.engineBus);
      this.turbo.start();turboAir.start();this.loops.push(this.turbo,turboAir);

      const bed=(frequency:number,type:BiquadFilterType,q=.7)=>{const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();source.buffer=noise;source.loop=true;filter.type=type;filter.frequency.value=frequency;filter.Q.value=q;gain.gain.value=0;source.connect(filter);filter.connect(gain);gain.connect(this.effectsBus!);source.start();this.loops.push(source);return {gain,filter};};
      const wind=bed(650,'lowpass');this.wind=wind.gain;this.windFilter=wind.filter;
      const buffet=bed(92,'bandpass',1.4);this.aeroBuffet=buffet.gain;
      const roll=bed(220,'bandpass',.95);this.roadRoll=roll.gain;this.roadRollFilter=roll.filter;
      const shld=bed(540,'bandpass',1.1);this.shoulderRoll=shld.gain;this.shoulderFilter=shld.filter;
      const tire=bed(1750,'bandpass');this.tires=tire.gain;this.tireFilter=tire.filter;
      const boost=bed(2400,'bandpass');this.boost=boost.gain;this.boostFilter=boost.filter;

      // Filtered dual-harmonic tire rubber scrub.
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
      this.playerVoice=new SampleVoice(ctx,this.engineBus!,this.buffers);
      this.rivals=Array.from({length:3},()=>new SampleVoice(ctx,this.engineBus!,this.buffers));
      const source=ctx.createBufferSource();source.buffer=this.buffers.get('scrape')!;source.loop=true;
      this.scrape=ctx.createGain();this.scrape.gain.value=0;
      source.connect(this.scrape);this.scrape.connect(this.effectsBus!);source.start();
      this.scrapeSource=source;this.loops.push(source);
      this.sampleStatus='ready';
    }catch{if(this.context===ctx)this.sampleStatus='fallback';}
  }

  setUnderpass(value:boolean){this.underpass=value;}
  setWet(value:boolean|number){this.wetness=typeof value==='number'?clamp(value):value?1:0;}
  setCircuit(id:TrackId){
    const name=id==='coast'?'slipstream-signal':`circuit-${id}`;
    if(name===this.scoreName)return;
    this.stopScore(false);
    this.buffers.delete(this.scoreName);
    this.scoreName=name;this.scoreOffset=0;this.scoreRetryAfter=0;
  }
  preview(id:string){this.previewId=id;this.previewUntil=(this.context?.currentTime??0)+2.9;}
  cancelPreview(){this.previewUntil=0;}

  private triggerBovFlutter(profile:VehicleAcousticProfile,psi:number){
    if(!profile.turbo.enabled||psi<0.38||this.settings.engine<=0)return;
    const t=this.context?.currentTime??0;
    if(t-this.lastBov<0.28)return;
    this.lastBov=t;
    const pulses=Math.max(1,profile.turbo.flutterPulses);
    for(let i=0;i<pulses;i++){
      const decay=Math.pow(0.68,i);
      this.burst('noise',.058,profile.turbo.bovGain*psi*decay,this.engineBus!,3400-i*420,i*.052,1.0);
    }
  }

  private triggerOverrun(profile:VehicleAcousticProfile,rpm:number){
    if(profile.overrunStyle==='none'||this.settings.engine<=0)return;
    const t=this.context?.currentTime??0;
    if(t-this.lastPop<.28)return;
    this.lastPop=t;
    const ratio=rpm/Math.max(1,profile.redline);
    if(profile.overrunStyle==='gt3-crack'){
      this.burst('noise',.048,.16,this.engineBus!,760,0);
      this.oscTone(135,.045,.07,this.engineBus!,0,.45,'triangle');
      this.burst('noise',.055,.12,this.engineBus!,520,.058);
      if(ratio>.58)this.burst('noise',.042,.11,this.engineBus!,920,.122);
    }else if(profile.overrunStyle==='gunshot'){
      this.burst('noise',.08,.19,this.engineBus!,280,0);
      this.oscTone(88,.09,.10,this.engineBus!,0,.42,'sawtooth');
      this.burst('noise',.075,.14,this.engineBus!,220,.082);
    }else if(profile.overrunStyle==='hyper-pop'){
      this.burst('noise',.052,.145,this.engineBus!,480,0);
      this.burst('noise',.06,.115,this.engineBus!,340,.052);
      if(ratio>.52)this.burst('noise',.048,.095,this.engineBus!,620,.11);
      if(ratio>.72)this.burst('noise',.044,.08,this.engineBus!,540,.165);
    }else{
      this.burst('noise',.075,.10,this.engineBus!,240,0);
      this.burst('noise',.09,.075,this.engineBus!,185,.075);
    }
  }

  private triggerShift(profile:VehicleAcousticProfile,downshift:boolean){
    if(profile.powertrain==='ev-quad'||this.settings.engine<=0)return;
    if(downshift){
      const freq=profile.overrunStyle==='gt3-crack'?480:profile.overrunStyle==='gunshot'?230:290;
      this.burst('noise',.055,.12,this.engineBus!,freq,0);
    }else{
      // Pneumatic sequential / DCT ignition-cut bark on upshift.
      const freq=profile.gearboxWhine>.5?360:145;
      this.burst('noise',.048,profile.gearboxWhine>.5?.13:.095,this.engineBus!,freq,0);
      if(profile.turbo.enabled&&this.turboPsi>.48)this.triggerBovFlutter(profile,this.turboPsi*.82);
    }
  }

  takedown(){
    const bus=this.effectsBus;
    if(!this.ready||this.muted||this.settings.effects<=0||!bus)return;
    this.burst('impact-heavy',.36,.78,bus,4200,0,.84);
    this.oscTone(98,.34,.22,bus,0,.36,'triangle');
    this.oscTone(210,.16,.09,bus,.03,.52,'sawtooth');
  }

  update(driver:Driver|null,playing:boolean,rivals:Driver[]=[],trackLength=1,camera=0,freeRev:number|null=null,env:RaceAudioEnvironment={}){
    const ctx=this.context;if(!ctx||!this.ready)return;
    const t=ctx.currentTime,dt=this.lastUpdate?clamp(t-this.lastUpdate,0,.1):1/60;this.lastUpdate=t;
    const wetness=env.wetness!==undefined?clamp(env.wetness):this.wetness;
    const cockpit=camera===4,bonnet=camera===3;

    target(this.master!.gain,this.muted?0:.74,t,.015);
    target(this.engineBus!.gain,this.settings.engine,t);
    target(this.effectsBus!.gain,this.settings.effects,t);
    const boostLevel=playing?(driver?.boost??0):0;
    const finalLap=!!env.finalLap&&playing;
    const musicActive=playing&&!this.muted&&this.settings.music>0;
    const musicLevel=musicActive?this.settings.music*(finalLap?.48:boostLevel>0?.45:.40):0;
    target(this.musicGain!.gain,musicLevel,t,.14);
    if(this.musicFilter)target(this.musicFilter.frequency,finalLap||boostLevel>0?18000:12500,t,.25);

    const enclosed=this.underpass&&playing&&!!driver;
    target(this.reflection!.gain,enclosed?.42:0,t,.10);

    // Garage showcase preview: blip -> full redline pull -> crisp lift-off overrun/BOV showcase!
    const preview=!driver&&this.previewUntil>t&&!this.muted,active=playing||preview;
    let previewThrottle=0;
    if(preview){
      const elapsed=2.9-(this.previewUntil-t);
      previewThrottle=elapsed<.42?Math.sin(elapsed/.42*Math.PI)*.72:elapsed<.62?0:elapsed<2.05?Math.min(1,(elapsed-.62)/.35):0;
    }
    const throttle=freeRev??(preview?previewThrottle:driver?.speed&&driver.speed<0?driver.brakeInput:driver?.throttle??0);
    const activeId=preview?this.previewId:driver?.spec.id??'vanta';
    const speed=Math.abs(driver?.speed??0);
    const airborne=(driver?.airborne??0)>.05;
    const engine=this.voice.update(activeId,speed,active?throttle:0,dt,driver?.gear,freeRev!==null||preview||airborne);
    const profile=engine.profile;

    const shiftDip=engine.shift?(profile.gearboxWhine>.5?.42:.56):engine.limiterCut?.52:1;
    const gain=active?shiftDip*(camera===2?.74:cockpit?.84:1):0;
    this.playerVoice?.update(activeId,engine.bankRpm,engine.load,gain,0,1,cockpit,bonnet,18000);
    target(this.fallback!.frequency,Math.max(40,engine.frequency),t,.05);
    target(this.fallbackGain!.gain,!this.playerVoice&&profile.sampleMix>0?gain*.08:0,t);

    // 1. Physically-modeled firing-order harmonic reinforcement layer
    if(this.harmA&&this.harmB&&this.harmFilter&&this.harmGain){
      if(active&&profile.harmonicMix>0.01){
        const f0=Math.max(35,(engine.rpm/60)*(profile.cylinders/2));
        const subMult=profile.powertrain==='na-v8'?0.75:profile.powertrain==='na-flat6'?1.5:profile.powertrain==='tt-v6'?1.33:2.0;
        target(this.harmA.frequency,f0,t,.03);
        target(this.harmB.frequency,f0*subMult,t,.03);
        target(this.harmFilter.frequency,clamp(profile.eq.midFreq*.42+engine.redlineRatio*1600,180,4800),t,.05);
        target(this.harmGain.gain,gain*profile.harmonicMix*.052*(.35+engine.load*.65)*(cockpit?.7:1),t,.04);
      }else{
        target(this.harmGain.gain,0,t,.03);
      }
    }

    // 2. Quad-motor EV (Terzo Millennio) & Hybrid electric inverter layer (LaFerrari, Revuelto)
    if(this.evSub&&this.evWhine&&this.evPwm&&this.evFilter&&this.evGain){
      if(active&&profile.electricDrive>0.01){
        const evRatio=preview?engine.redlineRatio:clamp(Math.max(speed/98,engine.redlineRatio*.75),0,1.15);
        const brakingRegen=playing&&driver?(driver.brakeInput*(speed>5?1:0)):0;
        const evLoad=profile.powertrain==='ev-quad'?(.14+engine.load*.86+brakingRegen*.55):(.22+engine.load*.78*(1-evRatio*.55)+brakingRegen*.65);
        const baseFreq=profile.powertrain==='ev-quad'?68+evRatio*340:95+evRatio*260;
        target(this.evSub.frequency,baseFreq,t,.035);
        target(this.evWhine.frequency,baseFreq*(brakingRegen>.2?3.2:4.6),t,.035);
        target(this.evPwm.frequency,clamp(3800+evRatio*5400+(boostLevel>0?900:0),2800,10800),t,.045);
        target(this.evFilter.frequency,cockpit?3200:7800,t,.06);
        const evLevel=profile.powertrain==='ev-quad'?.19:.042;
        target(this.evGain.gain,gain*profile.electricDrive*evLevel*evLoad*(evRatio>.02||throttle>.05||brakingRegen>.1?1:.12),t,.04);
      }else{
        target(this.evGain.gain,0,t,.03);
      }
    }

    // 3. Straight-cut GT3 / GT1 sequential gearbox whine
    if(this.gbOsc&&this.gbFilter&&this.gbGain){
      const gbSpeed=preview?engine.redlineRatio*62:speed;
      if(active&&profile.gearboxWhine>0.02&&gbSpeed>4){
        const meshFreq=clamp(420+gbSpeed*34*engine.gearRatio,380,4600);
        const decelLoad=playing&&driver&&driver.throttle<.15&&gbSpeed>18?.65:0;
        const gbEnergy=clamp(gbSpeed/52)*Math.max(.28+engine.load*.72,decelLoad);
        target(this.gbOsc.frequency,meshFreq,t,.03);
        target(this.gbFilter.frequency,meshFreq*(cockpit?.88:1.05),t,.04);
        target(this.gbGain.gain,gain*profile.gearboxWhine*gbEnergy*(cockpit?.038:.028),t,.04);
      }else{
        target(this.gbGain.gain,0,t,.03);
      }
    }

    // 4. Authentic stateful twin-turbo spool + compressor intake rush + BOV flutter
    if(this.turbo&&this.turboFilter&&this.turboGain&&this.turboNoise){
      if(active&&profile.turbo.enabled){
        const targetPsi=clamp((engine.redlineRatio-.26)/.68)*(.18+throttle*.82)+(boostLevel>0?.25:0);
        const rate=targetPsi>this.turboPsi?profile.turbo.spoolRate:profile.turbo.spoolRate*1.7;
        const prevPsi=this.turboPsi;
        this.turboPsi+=(clamp(targetPsi,0,1.15)-this.turboPsi)*(1-Math.exp(-dt*rate));
        if(this.lastThrottle>.52&&throttle<.16&&prevPsi>.42)this.triggerBovFlutter(profile,prevPsi);
        const whineFreq=profile.turbo.minFreq+this.turboPsi*(profile.turbo.maxFreq-profile.turbo.minFreq);
        target(this.turbo.frequency,whineFreq,t,.05);
        target(this.turboFilter.frequency,whineFreq,t,.05);
        target(this.turboGain.gain,this.turboPsi*gain*profile.turbo.whineGain,t,.05);
        target(this.turboNoise.gain,this.turboPsi*gain*profile.turbo.whineGain*1.45,t,.05);
      }else{
        this.turboPsi=Math.max(0,this.turboPsi-dt*4);
        target(this.turboGain.gain,0,t,.03);
        target(this.turboNoise.gain,0,t,.03);
      }
    }

    // 5. Wind, 300+ km/h sub-bass aero buffeting, dry asphalt rolling bed, wet spray (airborne-gated!), shoulder rumble
    const tire=driver&&playing?tireIntensity(driver):0;
    const airflow=speedAudioMix(playing?speed:0,boostLevel,cockpit,enclosed);
    target(this.wind!.gain,airflow.wind,t,.10);
    target(this.windFilter!.frequency,airflow.cutoff,t,.09);
    if(this.aeroBuffet)target(this.aeroBuffet.gain,airflow.buffet,t,.12);

    const onGround=playing&&!!driver&&!airborne;
    if(this.roadRoll&&this.roadRollFilter){
      const rollEnergy=onGround?clamp(speed/80):0;
      target(this.roadRoll.gain,rollEnergy*(cockpit?.042:.058)*(1-wetness*.35),t,.06);
      target(this.roadRollFilter.frequency,135+rollEnergy*320,t,.07);
    }
    if(this.shoulderRoll&&this.shoulderFilter){
      const onShoulder=onGround&&!!env.shoulder&&speed>6;
      const shEnergy=onShoulder?clamp(speed/55):0;
      target(this.shoulderRoll.gain,shEnergy*.16,t,.04);
      target(this.shoulderFilter.frequency,env.trackId==='alpine'?980:env.trackId==='desert'?1250:520+shEnergy*480,t,.05);
    }

    // Bridge/expansion joint subtle double-thump on grounded high-speed travel
    if(onGround&&driver&&speed>14){
      const bucket=Math.floor(driver.distance/127);
      if(this.lastJointBucket>=0&&bucket!==this.lastJointBucket){
        const thumpGain=clamp(speed/90)*.055;
        this.oscTone(64,.055,thumpGain,this.effectsBus!,0,.55,'triangle');
        this.oscTone(58,.055,thumpGain*.82,this.effectsBus!,.065,.55,'triangle');
      }
      this.lastJointBucket=bucket;
    }else if(!playing){
      this.lastJointBucket=-1;
    }

    const wetHiss=onGround?wetness*clamp(speed/85)*.115:0;
    target(this.tires!.gain,tire*(wetness>.3?.34:.26)+wetHiss,t,.035);
    target(this.tireFilter!.frequency,(wetness>.3?1750:1000)+tire*(wetness>.3?2100:1700),t,.05);
    const baseSqueal=680+tire*370+Math.sin(t*21)*16;
    target(this.squeal!.frequency,baseSqueal,t,.03);
    if(this.squealHarmonic)target(this.squealHarmonic.frequency,baseSqueal*1.48,t,.03);
    target(this.squealGain!.gain,tire*tire*(wetness>.3?.020:.052),t,.035);

    target(this.boost!.gain,airflow.boost,t,.065);
    target(this.boostFilter!.frequency,boostLevel===2?1560:boostLevel===3?3200:2340,t,.08);

    if(this.scrape&&this.scrapeSource){
      target(this.scrape.gain,playing?(driver?.scrape??0)*.34:0,t,.03);
      target(this.scrapeSource.playbackRate,clamp(.72+speed/58,.65,1.85),t,.05);
    }

    // 6. Three nearest rivals with distance air-absorption LPF, bounded Doppler, and aerodynamic pass-by WHOOSH
    const nearby=playing&&driver
      ? rivals.filter(d=>d!==driver&&!d.eliminated&&d.finishTime===null).map(d=>{
          const dz=((d.distance-driver.distance+trackLength/2)%trackLength+trackLength)%trackLength-trackLength/2;
          const dx=d.lateral-driver.lateral;
          return {d,dz,dx,distance:Math.hypot(dx,dz)};
        }).filter(o=>o.distance<68).sort((a,b)=>a.distance-b.distance).slice(0,this.rivals.length)
      : [];
    this.rivals.forEach((voice,i)=>{
      const other=nearby[i];
      if(!other){voice.silence();return;}
      const {d,dz,dx,distance}=other;
      const rp=vehicleAcoustics(d.spec.id);
      const gearIdx=clamp(d.gear-1,0,rp.gearRatios.length-1);
      const bankMax=ENGINE_BANKS[rp.bank].at(-1)!;
      const rawRpm=rp.idleRpm+Math.abs(d.speed)*rp.finalDrive*rp.gearRatios[gearIdx];
      const bankRpm=clamp((rawRpm/Math.max(1,rp.redline))*bankMax,ENGINE_BANKS[rp.bank][0],bankMax);
      const relSpeed=d.speed-(driver?.speed??0);
      const radial=relSpeed*dz/Math.max(1,distance);
      const doppler=clamp(343/(343+radial),.80,1.24);
      const pan=(dx*Math.cos(driver!.heading)+dz*Math.sin(driver!.heading))/Math.max(3.5,distance);
      const airLpf=clamp(12000-distance*145,1400,12000);
      voice.update(d.spec.id,bankRpm,.3+d.throttle*.7,.25/(1+(distance/10)**2),pan,doppler,false,false,airLpf);

      // Trigger crisp aerodynamic pass-by WHOOSH when crossing longitudinal plane within 9m at >16 m/s relative speed!
      const prevDz=this.rivalPrevDz.get(d.id);
      if(prevDz!==undefined&&Math.sign(prevDz)!==Math.sign(dz)&&Math.abs(prevDz)<12&&Math.abs(dx)<9&&Math.abs(relSpeed)>16&&t-this.lastWhoosh>.45){
        this.lastWhoosh=t;
        const wGain=clamp(Math.abs(relSpeed)/55)*.17;
        this.burst('noise',.24,wGain,this.effectsBus!,1450,0,clamp(.85+Math.abs(relSpeed)/80,.85,1.45));
      }
      this.rivalPrevDz.set(d.id,dz);
    });

    if(driver!==this.lastDriver){
      this.lastDriver=driver;this.lastImpact=driver?.impactSerial??0;this.lastLanding=driver?.landingSerial??0;
      this.lastThrottle=0;this.lastBoost=0;this.turboPsi=0;this.rivalPrevDz.clear();
    }

    if(boostLevel&&boostLevel!==this.lastBoost&&this.settings.effects>0){
      if(boostLevel===2)this.oscTone(88,.26,.14,this.effectsBus!,0,1.62,'triangle');
      if(boostLevel===3)this.oscTone(540,.19,.11,this.effectsBus!,0,1.56,'sine');
      this.burst('noise',boostLevel===2?.21:.14,.105,this.effectsBus!,boostLevel===2?2000:2900);
    }
    if(playing||!driver)this.lastBoost=boostLevel;

    if(driver){
      if(playing&&driver.impactSerial!==this.lastImpact)this.impact(driver.impact,false);
      if(playing&&driver.landingSerial!==this.lastLanding)this.impact(driver.landingImpact,true);
      this.lastImpact=driver.impactSerial;this.lastLanding=driver.landingSerial;
    }

    if(active&&engine.changed)this.triggerShift(profile,engine.downshift);
    if(active&&this.lastThrottle>.56&&throttle<.16&&engine.redlineRatio>.36)this.triggerOverrun(profile,engine.rpm);
    this.lastThrottle=throttle;

    // 7. Dynamic music with pause-position memory (resumes seamlessly instead of restarting bar 1)
    this.scoreWanted=musicActive;
    if(this.scoreWanted&&!this.score&&!this.scoreRequest&&t>=this.scoreRetryAfter){
      this.scoreRequest=this.playScore(ctx).finally(()=>{this.scoreRequest=undefined;});
    }else if(!this.scoreWanted&&this.score){
      this.stopScore(true);
    }
  }

  private stopScore(rememberOffset:boolean){
    if(!this.score)return;
    const ctx=this.context;
    if(rememberOffset&&ctx&&this.score.buffer){
      const elapsed=Math.max(0,ctx.currentTime-this.scoreStartedAt);
      this.scoreOffset=(this.scoreOffset+elapsed)%Math.max(.1,this.score.buffer.duration);
    }
    try{this.score.stop();}catch{/* already stopped */}
    this.score.disconnect();
    this.score=undefined;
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
      const offset=this.scoreOffset%Math.max(.1,buffer.duration);
      source.connect(this.musicGain!);
      this.scoreStartedAt=ctx.currentTime;
      source.start(0,offset);
      this.score=source;
    }catch{if(name===this.scoreName)this.scoreRetryAfter=ctx.currentTime+60;}
  }

  private track(source:AudioScheduledSourceNode,nodes:AudioNode[]){this.transients.add(source);source.onended=()=>{this.transients.delete(source);source.disconnect();nodes.forEach(n=>n.disconnect());};}

  private burst(name:string,duration:number,gain:number,bus:AudioNode,frequency=18000,delay=0,rate=1){
    const ctx=this.context;if(!ctx||this.muted||this.transients.size>=12)return;
    const buffer=this.buffers.get(name)??this.buffers.get('noise')!;
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),level=ctx.createGain();
    const t=ctx.currentTime+delay;source.buffer=buffer;source.playbackRate.value=rate;
    filter.frequency.value=frequency;
    level.gain.setValueAtTime(0,t);level.gain.linearRampToValueAtTime(gain,t+.004);level.gain.exponentialRampToValueAtTime(.0001,t+duration);
    source.connect(filter);filter.connect(level);level.connect(bus);this.track(source,[filter,level]);
    source.start(t);source.stop(t+Math.min(duration,buffer.duration/Math.max(.5,rate)));
  }

  private impact(strength:number,landing:boolean){
    if(this.settings.effects<=0||strength<.04)return;
    const pitch=.88+Math.random()*.26;
    this.burst(strength>.45?'impact-heavy':'impact-light',landing?.28:.42,clamp(strength)*.95,this.effectsBus!,landing?780:7800,0,pitch);
    this.oscTone((landing?52:76)*pitch,.16,strength*.13,this.effectsBus!);
  }

  private oscTone(freq:number,duration:number,gain:number,bus:AudioNode,delay=0,tailRatio=.62,type:OscillatorType='sine'){
    const ctx=this.context;if(!ctx||this.muted||this.transients.size>=12)return;
    const osc=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+delay;
    osc.type=type;osc.frequency.setValueAtTime(freq,t);osc.frequency.exponentialRampToValueAtTime(freq*tailRatio,t+duration);
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+.004);g.gain.exponentialRampToValueAtTime(.0001,t+duration);
    osc.connect(g);g.connect(bus);this.track(osc,[g]);osc.start(t);osc.stop(t+duration);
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

  async dispose(){this.ready=false;this.scoreWanted=false;this.stopScore(false);this.cancelPreview();this.playerVoice?.dispose();this.rivals.forEach(v=>v.dispose());this.loops.forEach(s=>{try{s.stop();s.disconnect();}catch{}});this.transients.forEach(s=>{try{s.stop();s.disconnect();}catch{}});const ctx=this.context;this.context=undefined;this.buffers.clear();await ctx?.close();}
}
