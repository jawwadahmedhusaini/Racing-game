import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/barlow-condensed/latin-900-italic.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './style.css';
import './career.css';
import './garage.css';
import './mobile.css';
import {BatteryFramePacer} from './game/performance';
import {LocalDiagnostics,installDiagnosticCopy,type Fault} from './game/local-diagnostics';
import * as THREE from 'three';
import {RenderSystem,createShowroom} from './game/renderer';
import {createCar,loadVehicleAsset,trimVehicleCache,vehicleAssetKey,vehicleCacheStats,type CarModel} from './game/car';
import {CARS,TRACKS,OPEN_GARAGE,HARBOR_SPRINT,canRaceModeOnTrack,isTrackId,isRaceWeather,courseKey,type CarSpec,type RaceMode,type TrackId,type Quality,type Difficulty,type RaceWeather,type CourseKey} from './game/content';
import {Track,isHarborUnderpass} from './game/track';
import {createWorld,auditRoad,type World} from './game/world';
import {RaceSimulation,NO_INPUT,type Controls,type RaceOptions} from './game/simulation';
import {InputSystem} from './game/input';
import {canBind,driveActions,steeringPresets,type DriveAction} from './game/drive-controls';
import {AudioSystem} from './game/audio';
import {Effects} from './game/effects';
import {freshSave,loadSave,saveProgress,canDriveCar,buyCar,upgradeVehicleStat,SAVE_KEY} from './game/storage';
import {careerEvents,careerStage,eventAvailable,totalStars} from './game/career';
import {recordProgress,useDriverColor} from './game/progression';
import {localRacingServices} from './game/racing-services';
import {careerViews} from './ui/career-board';
import {raceCredits} from './game/race-rules';
import {UI,type Result} from './ui/ui';
import {logo} from './ui/icons';
import {loadSurfaceAssets} from './game/materials';
import {loadVegetation} from './game/vegetation';
import {claimPlaySession} from './game/session';
import {abortable} from './game/preparation';
import {rampSurface,surfaceTilt} from './game/ramp';
import {RaceCamera,type RaceCameraOptions} from './game/camera';
import {bonnetMount,bumperMount,cameraNames,cockpitMount} from './game/camera-mounts';
import {vehicleAcoustics} from './game/engine-voice';
import {footprint,groundSpeed} from './game/contact';
import {emptyStages,raceGrid,upgradeStats} from './game/garage-tuning';
import {applyLivery,defaultLivery,readLivery} from './game/livery';
import {RaceReplayPlayer,RaceReplayRecorder,REPLAY_RATE_HZ,type RaceReplay} from './game/replay';
import {createTestDrive,testDriveCourse} from './game/test-drive';
import {DrivingSchool,suggestedDifficulty} from './game/driving-school';
import {SchoolPanel,showDifficultyTip} from './ui/driving-school';
import './driving-school.css';
import {access} from './platform/access-preferences';
import {installMenuNavigation} from './platform/access-menu';
import {PhotoMode} from './ui/photo-mode';
import {GhostRecorder,ghostChoices,ghostDelta} from './game/ghost';
import {loadGhost,type RaceGhost} from './game/ghost-view';
import {featuredRace,readRaceChoice,rememberRaceChoice} from './game/race-choice';
import {createProfileProbe} from '../scripts/perf/probe';

declare const __APEX_BENCHMARK__:boolean;
const benchmark = __APEX_BENCHMARK__ ? readBenchmarkSettings() : null;
function readBenchmarkSettings(){
  const params=new URLSearchParams(location.search);
  const quality=params.get('profile');
  return quality==='low'||quality==='medium'||quality==='high'||quality==='ultra'
    ? {quality,adaptiveResolution:params.get('adaptive')==='1'} as const : null;
}
function sessionSave(){
  if(!benchmark)return loadSave(OPEN_GARAGE);
  const save=freshSave();
  Object.assign(save.settings,benchmark,{music:0,engine:0,effects:0});
  return save;
}

const app=document.getElementById('app')!;
const loading=app.querySelector<HTMLElement>('.loading')!;loading.innerHTML=`<span class="brand">${logo}<span>APEX<span class="brand-small">RUSH</span></span></span><div class="loading-bar"></div><p>Opening the garage…</p>`;app.append(loading);
let game:Game;
const diagnostics=new LocalDiagnostics();
diagnostics.setEnabled(sessionSave().settings.localDiagnostics);
installDiagnosticCopy(diagnostics);
const orientationHint=document.createElement('button');
orientationHint.className='orientation-hint';
orientationHint.textContent='Rotate for a wider view · Dismiss';
orientationHint.onclick=()=>{orientationHint.hidden=true;};
app.append(orientationHint);
type PracticeMode = boolean | 'school';
class Game {
  private school?:DrivingSchool;
  private schoolPanel?:SchoolPanel;
  private difficultyTip:Difficulty|null=null;
  private readonly pollMenu = installMenuNavigation();
  private warmed = new Set<string>();
  private revealedAt=-Infinity;
  private readonly photoMode=new PhotoMode(app);
  private turntable=false;
  private replayRecorder?:RaceReplayRecorder;
  private lastReplay?:RaceReplay;
  private playback?:RaceReplayPlayer;
  private replayPlaying=false;
  private replaySpeed=1;
  private replayClock=0;
  private restoreMedia?:()=>void;
  ghost?:RaceGhost;
  ghostRecorder?:GhostRecorder;
  private ghostLoad?:AbortController;
  private lastImpactSerial=0;
  private lastLandingSerial=0;
  private lastBoostState=0;
  private lastGear=1;
  private shiftKick=0;
  private lastRumbleAt=0;
  private lastWreckCount=0;
  private impactSlowUntil=0;
  private readonly systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
  vehicleRequest=0;vehicleLoading=false;vehicleStatus=document.createElement('output');
  preparation?:AbortController;pauseAfterLoad=false;loadMetrics:{totalMs:number;cancelled:boolean;stages:{label:string;elapsedSinceYieldMs:number}[]}={totalMs:0,cancelled:false,stages:[]};
  ready:Promise<void>;graphicsLost=false;performanceDisplay=document.createElement('output');storageNotice=document.createElement('div');render:RenderSystem;ui:UI;save=sessionSave();input=new InputSystem(this.save.settings);audio=new AudioSystem(this.save.settings);
  showroom=createShowroom();garageCar:CarModel;raceCars:CarModel[]=[];worlds=new Map<CourseKey|typeof testDriveCourse,{track:Track;world:World}>();
  simulation?:RaceSimulation;effects?:Effects;world?:World;paused=false;cameraMode=0;accumulator=0;lastTime=0;hudTime=0;
  manualClock=false;raceCamera=new RaceCamera();
  private finishStartedAt=0;
  private readonly mountedLook=new THREE.Vector3();
  private readonly mountedEye=new THREE.Vector3();
  private readonly raceForward=new THREE.Vector3();
  private readonly roadNormal=new THREE.Vector3();
  private readonly rivalForwards=Array.from({length:8},()=>new THREE.Vector3());
  private get reduceRaceMotion(){return this.save.settings.reducedMotion||this.systemMotion.matches;}
  rotation=.0;dragging=false;dragX=0;cameraInitialized=false;result?:Result;lastCountdown=4;
  fps=0;frames=0;fpsTimer=0;raceCompleted=false;settingsFromPause=false;lastRace={track:'coast' as TrackId,mode:'quick' as RaceMode,event:null as number|null,reverse:false,weather:'default' as RaceWeather,practice:false as PracticeMode};
  constructor(){
    this.render=new RenderSystem(app);const uiRoot=document.createElement('div');uiRoot.id='ui';app.append(uiRoot);this.ui=new UI(uiRoot,this.save);
    this.garageCar=this.makePlayerCar(CARS.find(c=>c.id===this.save.selected)!);this.showroom.group.add(this.garageCar.group);this.render.setScene(this.showroom.scene);this.render.setQuality(this.save.settings.quality);
    this.ui.onAction=(action,value)=>this.action(action,value);this.input.onPause=()=>{if(this.photoMode.active)return;if(this.preparation){this.preparation.abort();return;}if(this.simulation&&this.ui.screen==='racing')this.paused?(document.getElementById('modal')?.classList.contains('pause-modal')?this.resume():this.ui.pause()):this.pause();else this.ui.closeModal();};this.input.onCamera=()=>this.changeCamera();this.input.onRecover=()=>this.recover();
    this.render.setAdaptive(this.save.settings.adaptiveResolution);this.performanceDisplay.className='performance-display';this.performanceDisplay.setAttribute('aria-label','Rendering performance');app.append(this.performanceDisplay);this.storageNotice.className='storage-notice';this.storageNotice.hidden=true;this.storageNotice.setAttribute('role','status');this.storageNotice.textContent='Progress is not saving — browser storage is unavailable.';app.append(this.storageNotice);
    this.vehicleStatus.className='vehicle-status';this.vehicleStatus.hidden=true;this.vehicleStatus.setAttribute('role','status');app.append(this.vehicleStatus);
    this.ui.viewed=Math.max(0,CARS.findIndex(c=>c.id===this.save.selected));this.ui.garage();this.applyQuality();
    const entry=new URLSearchParams(location.search);
    const track=entry.get('track'), view=entry.get('view');
    if(isTrackId(track)||view==='race'||view==='continue'){
      const conditions=entry.get('weather');
      const choice=view==='continue'?(readRaceChoice()??featuredRace):{
        ...(isTrackId(track)&&track!=='city'?{track,mode:'quick' as const}:featuredRace),
        reverse:entry.get('direction')==='reverse',weather:isRaceWeather(conditions)?conditions:'default' as const,
      };
      this.ui.reverse=choice.reverse??false;this.ui.weather=choice.weather??'default';
      this.ui.selectedTrack=choice.track;this.ui.mode=choice.mode;this.ui.select();
    }else if(view==='career')this.ui.career();
    else if(view==='settings')this.ui.settings(false);
    uiRoot.addEventListener('pointerdown',e=>{
      const stage=e.target instanceof Element&&e.target.closest<HTMLElement>('.pit-stage');
      if(!stage||e.button!==0||!e.isPrimary||(e.target as Element).closest('button'))return;
      this.dragging=true;this.setTurntable(false);this.revealedAt=-Infinity;this.dragX=e.clientX;stage.setPointerCapture(e.pointerId);
    });
    uiRoot.addEventListener('pointermove',e=>{
      if(this.dragging&&e.isPrimary){this.rotation+=(e.clientX-this.dragX)*.008;this.dragX=e.clientX;}
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])uiRoot.addEventListener(type,()=>{this.dragging=false;});
    window.addEventListener('blur',()=>{this.dragging=false;});
    this.render.renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();this.graphicsLost=true;this.preparation?.abort();this.input.clear();this.audio.muted=true;if(this.simulation)this.pause();showFatal('context-lost','Graphics interrupted','The browser lost its graphics connection. Reload to restart the game. Your last saved garage and completed races will be restored.');});
    document.addEventListener('visibilitychange',()=>{this.audio.muted=document.hidden||this.graphicsLost;if(document.hidden){this.audio.cancelPreview();this.audio.update(null,false);}if(document.hidden&&this.preparation)this.pauseAfterLoad=true;if(document.hidden&&this.ui.screen==='racing'&&!this.paused)this.pause();});window.addEventListener('blur',()=>{if(this.preparation)this.pauseAfterLoad=true;this.audio.cancelPreview();if(this.ui.screen==='racing'&&!this.paused)this.pause();else this.audio.update(null,false);});
    if(!benchmark)window.addEventListener('storage',e=>{if(e.key===SAVE_KEY)this.saveConflict();});
    document.addEventListener('keydown',e=>{if(e.key!=='Tab'||this.photoMode.active)return;const modal=document.getElementById('modal');if(!modal||modal.getAttribute('aria-modal')==='false')return;const elements=[...modal.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]')];if(!elements.length)return;const first=elements[0],last=elements.at(-1)!;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
    this.ready=Promise.all([this.render.ready,document.fonts.ready]).then(()=>{this.render.captureEnvironment(this.showroom.scene,new THREE.Vector3(0,1.2,0),[this.showroom.group]);loading.style.opacity='0';setTimeout(()=>loading.remove(),600);});
    if(view==='school')void this.ready.then(()=>this.startRace('desert','time',null,false,'day','school'));
    requestAnimationFrame(t=>this.frame(t));
  }
  persist(){if(benchmark)return;const result=saveProgress(this.save);this.storageNotice.hidden=result!=='unavailable';if(result==='conflict')this.saveConflict();}
  saveConflict(){this.graphicsLost=true;this.input.clear();this.audio.muted=true;if(this.simulation)this.pause();showFatal('save-conflict','Progress changed in another tab','Reload to use the latest saved progress. This tab has stopped so it cannot overwrite your other session.');}
  cancelVehicleLoad(){this.vehicleRequest++;this.vehicleLoading=false;this.vehicleStatus.hidden=true;}
  setTurntable(active:boolean){this.turntable=active;this.ui.setTurntable(active);}
  private customizeCar(car:CarModel,spec:CarSpec){
    const stages=this.save.upgradeStages[spec.id]??emptyStages;
    applyLivery(car,this.save.liveries[spec.id]??null,Math.max(...Object.values(stages)));
  }
  private makePlayerCar(spec:CarSpec,low=false){
    const car=createCar(spec,this.save.paints[spec.id],low);
    this.customizeCar(car,spec);
    return car;
  }
  private changeLivery(field:string,value:string){
    const spec=CARS[this.ui.viewed];
    if(!spec||!['color','finish','stripe','stripeColor','wheelColor','decal'].includes(field))return;
    const current=this.save.liveries[spec.id]??defaultLivery(this.save.paints[spec.id]??spec.color);
    const next=readLivery({...current,[field]:value});
    if(!next)return;
    this.save.liveries[spec.id]=next;
    this.save.paints[spec.id]=next.color;
    this.customizeCar(this.garageCar,spec);
    this.persist();this.ui.tune();
  }
  async selectCar(index:number){
    const spec=CARS[index];if(!spec)return;const request=++this.vehicleRequest;
    if(this.garageCar.group.name===spec.name){this.vehicleLoading=false;this.vehicleStatus.hidden=true;this.ui.garage(index);return;}
    this.vehicleLoading=true;this.vehicleStatus.textContent=`Loading ${spec.maker} ${spec.name}…`;this.vehicleStatus.hidden=false;
    try{
      await loadVehicleAsset(spec);
      if(request!==this.vehicleRequest||this.graphicsLost)return;
      const next=this.makePlayerCar(spec);
      this.garageCar.group.removeFromParent();this.garageCar.dispose();this.garageCar=next;this.showroom.group.add(next.group);this.rotation=0;this.revealedAt=performance.now();
      if(canDriveCar(this.save,spec.id,OPEN_GARAGE)){this.save.selected=spec.id;this.persist();}this.ui.garage(index);
    }catch(error){if(request===this.vehicleRequest&&!this.graphicsLost)this.ui.toast('This car could not load. Select it again to retry.');}
    finally{if(request===this.vehicleRequest){this.vehicleLoading=false;this.vehicleStatus.hidden=true;}if(!this.preparation)trimVehicleCache();}
  }
  async action(action:string,value:string){
    if(this.graphicsLost||this.photoMode.active)return;
    if(this.vehicleLoading&&['paint','livery','buy','upgrade-stat','rev','race-select','featured-race','test-drive','school','photo','start','event','setting'].includes(action)){this.ui.toast('Your car is still loading. Please wait a moment.');return;}
    if(this.preparation){if(action==='cancel-load'){this.preparation.abort();this.ui.loadProgress('Returning to race selection…',0);}return;}
    if(!benchmark&&action!=='setting')void this.audio.start().catch(()=>{});if(!['paint','setting'].includes(action))this.audio.tone(680,.05,.07);
    switch(action){
      case 'orbit':this.setTurntable(false);this.revealedAt=-Infinity;this.rotation+=Number(value)*Math.PI/6;break;
      case 'turntable':this.setTurntable(!this.turntable);break;
      case 'school':void this.startRace('desert','time',null,false,'day','school');break;
      case 'school-next':case 'school-retry':case 'school-skip':
        if(!this.school||this.paused||this.school.phase==='summary')break;
        if(action==='school-next'&&this.school.phase!=='passed')break;
        if(action==='school-retry')this.school.reset();else this.school.next();
        this.simulation=this.school.race;
        this.cameraInitialized=false;this.input.clear();
        this.schoolPanel?.update(this.school,this.save.settings.bindings,true);
        break;
      case 'school-difficulty':case 'dismiss-difficulty':
        if(this.ui.screen==='results'&&this.difficultyTip){
          if(action==='school-difficulty'&&value===this.difficultyTip){this.save.settings.difficulty=this.difficultyTip;this.persist();}
          this.difficultyTip=null;this.ui.root.querySelector('.school-difficulty')?.remove();
        }
        break;
      case 'test-drive':this.startRace('desert','time',null,false,'day',true);break;
      case 'photo':this.openMedia('photo');break;
      case 'watch-replay':this.openMedia('replay');break;
      case 'vehicles':this.ui.vehicles();break;
      case 'tune':this.ui.tune();break;
      case 'featured-race':
        if(this.ui.customCircuitChosen){
          void this.startRace(this.ui.selectedTrack,this.ui.mode,null,this.ui.reverse,this.ui.weather);
        }else{
          this.ui.selectedTrack=HARBOR_SPRINT.track;this.ui.mode=HARBOR_SPRINT.mode;this.ui.reverse=false;this.ui.weather='default';
          void this.startRace(HARBOR_SPRINT.track,HARBOR_SPRINT.mode);
        }
        break;
      case 'garage':this.leaveRace();this.ui.garage();break;
      case 'rev':await this.audio.start().catch(()=>{});this.audio.preview(CARS[this.ui.viewed].id);break;
      case 'car':this.audio.cancelPreview();void this.selectCar(Number(value));break;
      case 'paint':this.changeLivery('color',value);break;
      case 'livery':{const [field,option]=value.split(':');this.changeLivery(field,option);break;}
      case 'buy':if(buyCar(this.save,value)){this.persist();this.ui.garage();this.ui.toast('Welcome to your garage. Your new car is ready.');}else this.ui.toast('Keep racing to earn more credits.');break;
      case 'upgrade-stat':{
        const stat=upgradeStats.find(item=>item===value),spec=CARS[this.ui.viewed];
        if(stat&&upgradeVehicleStat(this.save,spec.id,stat,OPEN_GARAGE)){
          this.customizeCar(this.garageCar,spec);this.persist();this.ui.tune();this.ui.toast('Upgrade installed.');
        }else this.ui.toast('This upgrade is unavailable.');
        break;
      }
      case 'race-select':this.leaveRace();this.ui.mode='quick';this.ui.select();break;
      case 'track':if(isTrackId(value)){this.ui.selectedTrack=value;this.ui.customCircuitChosen=true;if(this.ui.mode==='sprint'&&value!==HARBOR_SPRINT.track)this.ui.mode='quick';this.ui.select();}break;
      case 'mode':if(value!=='sprint'||this.ui.selectedTrack===HARBOR_SPRINT.track)this.ui.mode=value as RaceMode;this.ui.select();break;
      case 'career':
        this.leaveRace();this.ui.board.season=careerStage(this.save.progression.eventStars);this.ui.career();
        break;
      case 'career-view':{
        const view=careerViews.find(item=>item===value);
        if(view){this.ui.board.view=view;this.ui.career();}
        break;
      }
      case 'career-season':{
        const index=Number(value);
        if(Number.isInteger(index)&&index>=0&&index<5){this.ui.board.season=index;this.ui.career();}
        break;
      }
      case 'export-progress':{
        const url=URL.createObjectURL(new Blob([localRacingServices(this.save).exportProgress()],{type:'application/json'}));
        const download=document.createElement('a');
        download.href=url;download.download='apex-rush-progress.json';download.click();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
        break;
      }
      case 'driver-color':
        if(useDriverColor(this.save.progression,value)){this.persist();this.ui.career();}
        break;
      case 'event':{
        const index=Number(value);
        if(eventAvailable(index,this.save.progression.eventStars)){
          const event=careerEvents[index];
          void this.startRace(event.track,event.mode,index,event.reverse,event.weather);
        }
        break;
      }
      case 'start':this.startRace(this.ui.selectedTrack,this.ui.mode,null,this.ui.reverse,this.ui.weather);break;
      case 'camera':this.changeCamera();break;
      case 'replay':case 'restart':this.startRace(this.lastRace.track,this.lastRace.mode,this.lastRace.event,this.lastRace.reverse,this.lastRace.weather,this.lastRace.practice);break;
      case 'pause':this.pause();break;
      case 'resume':this.resume();break;
      case 'recover':this.recover();break;
      case 'settings':this.settingsFromPause=this.ui.screen==='racing';if(this.settingsFromPause&&!this.paused)this.pause();this.ui.settings(this.settingsFromPause);break;
      case 'controls':this.ui.controls(this.input.tiltStatus);break;
      case 'tilt-calibrate':{
        const status=document.getElementById('tilt-status');
        const button=document.querySelector<HTMLButtonElement>('[data-action="tilt-calibrate"]');
        if(button)button.disabled=true;
        if(status)status.textContent='HOLD DEVICE LEVEL';
        const result=await this.input.calibrateTilt();
        if(status)status.textContent=result;
        if(button)button.disabled=false;
        break;
      }
      case 'tilt-off':this.input.stopTilt();this.ui.controls(this.input.tiltStatus);break;
      case 'reset-bindings':this.save.settings.bindings={};this.input.clear();this.persist();this.ui.controls(this.input.tiltStatus);break;
      case 'credits':this.ui.credits();break;
      case 'close-modal':if(this.ui.screen==='racing'&&this.paused)this.ui.pause();else this.ui.closeModal();break;
      case 'setting':{
        const [key,val]=value.split(':'),settings=this.save.settings;
        if(key.startsWith('record-')){
          const board=this.ui.board;
          if(key==='record-track'&&isTrackId(val))board.track=val;
          if(key==='record-class'&&['all','D','C','B','A','S'].includes(val))board.className=val;
          if(key==='record-direction')board.reverse=val==='reverse';
          if(key==='record-weather'&&isRaceWeather(val))board.weather=val;
          this.ui.career();return;
        }
        if(key.startsWith('livery-')){this.changeLivery(key.slice(7),val);return;}
        if(key==='direction'){this.ui.reverse=val==='reverse';return;}
        if(key==='weather'&&isRaceWeather(val)){this.ui.weather=val;return;}
        if(key.startsWith('bind-')){
          const action=driveActions.find(item=>item===key.slice(5)) as DriveAction|undefined;
          if(!action)return;
          if(!canBind({},action,val)||!canBind(settings.bindings,action,val)){
            this.ui.bindingChoice(action,settings.bindings[action]??'','That key is already assigned.');
            return;
          }
          if(val)settings.bindings[action]=val;
          else delete settings.bindings[action];
          this.input.clear();
          this.ui.bindingChoice(action,val,'Key binding saved.');
        }else if(key==='quality'){settings.quality=val as Quality;this.render.setQuality(settings.quality);this.applyQuality();}
        else if(key==='adaptiveResolution'){settings.adaptiveResolution=val==='true';this.render.setAdaptive(settings.adaptiveResolution);}
        else if(key==='difficulty')settings.difficulty=val as Difficulty;
        else if(key==='ghost')settings.ghost=ghostChoices.find(choice=>choice===val)??'personal';
        else if(key==='steeringAssist')settings.steeringAssist=steeringPresets.find(item=>item===val)??'balanced';
        else if(key==='steeringSensitivity')settings.steeringSensitivity=THREE.MathUtils.clamp(Number(val)||1,.65,1.4);
        else if(key==='batterySaver'||key==='localDiagnostics'||key==='reducedMotion'||key==='showPerformance'||key==='autoAccelerate'||key==='haptics')settings[key]=val==='true';
        else if(key==='engine'||key==='music'||key==='effects')settings[key]=Number(val);
        this.persist();break;
      }
    }
  }
  async startRace(trackId:TrackId,mode:RaceMode,event:number|null=null,reverse=false,weather:RaceWeather='default',practice:PracticeMode=false){
    if(this.preparation||this.graphicsLost||!canRaceModeOnTrack(mode,trackId))return;
    const career=event===null?undefined:careerEvents[event];
    const fromGarage=this.ui.screen==='garage';
    this.cancelVehicleLoad();
    const controller=new AbortController();this.preparation=controller;this.pauseAfterLoad=false;
    const started=performance.now();let lastYield=started,progress=0;
    this.loadMetrics={totalMs:0,cancelled:false,stages:[]};
    const checkpoint=async(label:string,value?:number)=>{
      this.loadMetrics.stages.push({label,elapsedSinceYieldMs:performance.now()-lastYield});
      progress=value??Math.min(62,progress+2);this.ui.loadProgress(label,progress);
      // Let the loading card paint and input events run between construction stages.
      await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      if(controller.signal.aborted||this.graphicsLost)throw new DOMException('Race preparation cancelled','AbortError');
      lastYield=performance.now();
    };
    this.audio.cancelPreview();this.disposeRace();this.paused=false;this.raceCompleted=false;this.cameraInitialized=false;this.accumulator=0;this.lastCountdown=4;this.lastImpactSerial=0;this.lastLandingSerial=0;this.lastBoostState=0;this.lastGear=1;this.lastRumbleAt=0;this.lastWreckCount=0;this.impactSlowUntil=0;this.input.clear();this.ui.closeModal();this.ui.preparing(trackId,mode,career,reverse,weather,!!practice);this.audio.update(null,false);
    try{
      await checkpoint('Preparing the circuit…',2);
      const spec=CARS.find(car=>car.id===this.save.selected)!;
      const seed=benchmark?0:this.save.races;
      const upgrade=this.save.upgrades[spec.id]??0;
      const upgradeStages=this.save.upgradeStages[spec.id];
      const roster=raceGrid(spec,mode,trackId,seed,upgrade,upgradeStages,career?.boss);
      const downloadGrid = Promise.all([
        loadVehicleAsset(spec),
        loadVehicleAsset(spec,true),
        ...roster.map(({spec})=>loadVehicleAsset(spec,true)),
      ]);
      // Surface construction and grid requests proceed independently. Observe
      // failures now and report them when the corresponding stage is awaited.
      void downloadGrid.catch(()=>{});
      const course=courseKey(trackId,reverse,weather),worldKey=practice?testDriveCourse:course;
      let cached=this.worlds.get(worldKey);
      if(!cached){
        await checkpoint('Loading track surfaces…',5);
        const resources=[loadSurfaceAssets(trackId)];
        if(trackId==='coast'||trackId==='forest')resources.push(loadVegetation());
        await abortable(Promise.all(resources),controller.signal);
        const track=practice?createTestDrive():new Track(trackId,reverse,weather);
        const world=await createWorld(reverse?new Track(trackId):track,checkpoint,controller.signal,track);
        cached={track,world};
      }
      this.worlds.delete(worldKey);this.worlds.set(worldKey,cached);
      if(this.worlds.size>2){
        const oldest=this.worlds.keys().next().value!;
        const retired=this.worlds.get(oldest)!.world;
        this.render.releaseScene(retired.scene);retired.dispose();this.worlds.delete(oldest);
        for(const key of this.warmed)if(key.startsWith(`${oldest}:`))this.warmed.delete(key);
      }
      await checkpoint('Setting the light…',65);
      this.render.setRaceTrack(trackId);this.render.resetAdaptive();this.world=cached.world;this.render.setScene(this.world.scene);this.applyQuality();
      const grid=cached.track.sample(0);this.world.update(0,grid.position,grid.tangent);
      await abortable(this.render.prepareTrackEnvironment(trackId,this.world.scene),controller.signal);
      this.render.camera.clearViewOffset();
      const exposures:Record<TrackId,number>={city:.96,coast:.88,alpine:.84,canyon:.88,forest:.92,desert:.86};
      this.render.renderer.toneMappingExposure=exposures[trackId]??.92;
      const raceOptions:RaceOptions={car:spec,track:cached.track,mode,difficulty:this.save.settings.difficulty,upgrade,upgradeStages,seed,laps:career?.laps,boss:career?.boss};
      if(practice==='school')this.school=new DrivingSchool(raceOptions);
      this.simulation=this.school?.race??new RaceSimulation(raceOptions);
      if(!benchmark&&!practice)this.replayRecorder=new RaceReplayRecorder(this.simulation,raceOptions);
      if(mode==='time'&&!practice)this.ghostRecorder=new GhostRecorder(this.simulation);
      await checkpoint('Loading the race grid…',69);
      await abortable(downloadGrid,controller.signal);
      const rivalShadows=this.save.settings.quality!=='low';
      const darkRace=weather==='night'||weather==='rain'||(weather==='default'&&(trackId==='city'||cached.track.rainy));
      for(const [i,d] of this.simulation.drivers.entries()){
        await checkpoint(`Preparing car ${i+1} of ${this.simulation.drivers.length}…`,70+i*3);
        const car=i===0?this.makePlayerCar(d.spec,this.save.settings.quality==='low'):createCar(d.spec,d.rival?.color,true,true);
        car.setLighting(darkRace);
        car.group.userData.detailLevel=i===0&&this.save.settings.quality!=='low';car.group.traverse(o=>{if(o instanceof THREE.Mesh&&i!==0)o.castShadow=rivalShadows&&o.name!=='contact-shadow';});this.world.scene.add(car.group);this.raceCars.push(car);
      }
      trimVehicleCache([vehicleAssetKey(this.simulation.player.spec),vehicleAssetKey(this.simulation.player.spec,true)]);
      this.effects=new Effects(this.world.scene,this.save.settings.quality);this.updateRaceView(1/60,performance.now()/1000);
      await checkpoint('Warming up the graphics…',90);
      const warmKey=`${worldKey}:${spec.id}:${this.save.settings.quality}:${roster.map(({spec})=>spec.id).sort().join(',')}`;
      if(!this.warmed.has(warmKey)){
        await abortable(this.render.renderer.compileAsync(this.world.scene,this.render.camera),controller.signal);
        this.warmed.add(warmKey);
      }
      await checkpoint('Ready at the starting line…',94);
      this.render.render(); // Upload textures and warm the first frame before starting the countdown.
      await checkpoint('Ready to race',100);
      if(!benchmark&&!practice&&!career&&mode!=='career')rememberRaceChoice({track:trackId,mode,reverse,weather});
      this.audio.setCircuit(trackId);this.lastRace={track:trackId,mode,event,reverse,weather,practice};this.ui.hud(this.simulation,career);this.ui.cameraView(cameraNames[this.cameraMode]);this.ui.updateHUD(this.simulation);
      if(this.school){this.schoolPanel=new SchoolPanel(this.ui.root);this.schoolPanel.update(this.school,this.save.settings.bindings,true);}
      if(mode==='time'&&!practice)this.prepareGhost(course,this.simulation);
      // Keep keys deliberately pressed during loading; focus loss and pause still clear them.
      this.accumulator=0;this.lastTime=performance.now();this.render.resetAdaptive();
      if(benchmark)this.manualClock=true;
      if(this.pauseAfterLoad||document.hidden)this.pause();
    }catch(error){
      this.loadMetrics.cancelled=controller.signal.aborted;
      this.leaveRace(controller.signal.aborted);
      if(practice||fromGarage&&controller.signal.aborted)this.ui.garage();else if(career)this.ui.career();else this.ui.select();
      if(!controller.signal.aborted&&!this.graphicsLost){console.error(error);this.ui.toast('The race could not prepare. Try again or choose a lower graphics setting.');}
    }finally{
      this.loadMetrics.totalMs=performance.now()-started;this.preparation=undefined;
    }
  }
  applyQuality(){
    const quality=this.save.settings.quality;this.effects?.setQuality(quality);this.showroom.setQuality(quality);
    const size={low:256,medium:1024,high:2048,ultra:2048}[quality];
    for(const scene of [this.showroom.scene,...[...this.worlds.values()].map(w=>w.world.scene)]){
      scene.userData.quality=quality;
      scene.traverse(o=>{
        if(o instanceof THREE.DirectionalLight&&o.castShadow&&o.shadow.mapSize.x!==size){o.shadow.mapSize.set(size,size);o.shadow.map?.dispose();o.shadow.map=null;}
        if(o instanceof THREE.LOD&&o.userData.treeLOD)o.levels[1].distance={low:0,medium:75,high:115,ultra:170}[quality];
      });
    }
    const player=this.raceCars[0],detailed=quality!=='low';
    if(player&&player.group.userData.detailLevel!==detailed){
      const spec=this.simulation!.player.spec,car=this.makePlayerCar(spec,!detailed);
      const t=this.simulation!.track;
      const darkRace=t.weather==='night'||t.weather==='rain'||(t.weather==='default'&&(t.id==='city'||t.rainy));
      car.setLighting(darkRace);
      car.group.userData.detailLevel=detailed;player.group.removeFromParent();player.dispose();this.raceCars[0]=car;this.world!.scene.add(car.group);
    }
  }
  changeCamera(){
    if(this.ui.screen!=='racing'||this.paused||this.photoMode.active)return;
    this.cameraMode=(this.cameraMode+1)%cameraNames.length;
    this.cameraInitialized=false;
    this.ui.cameraView(cameraNames[this.cameraMode],true);
  }
  recover(){
    if(this.ui.screen!=='racing'||this.paused||this.raceCompleted||this.photoMode.active)return;
    if(this.replayRecorder)this.replayRecorder.recover();else this.simulation?.recover();
    this.cameraInitialized=false;
  }
  invalidateReplay(){this.replayRecorder?.invalidate();}
  stepRace(controls:Controls){
    if(this.school){
      const {phase,hint,firstTarget}=this.school;
      this.school.step(1/60,controls);
      if(this.school.phase!==phase||this.school.hint!==hint||this.school.firstTarget!==firstTarget){
        this.schoolPanel?.update(this.school,this.save.settings.bindings);
      }
      return;
    }
    if(this.replayRecorder)this.replayRecorder.step(controls);else this.simulation?.step(1/60,controls);
    if(this.simulation)this.ghostRecorder?.observe(this.simulation);
  }
  pause(){if(this.ui.screen!=='racing'||this.photoMode.active)return;this.paused=true;this.input.clear();this.ui.pause();this.audio.update(null,false);}
  resume(){this.paused=false;this.input.clear();this.ui.closeModal();this.accumulator=0;if(this.school)this.schoolPanel?.update(this.school,this.save.settings.bindings,true);}
  private openMedia(mode:'photo'|'replay'){
    const race=this.simulation,result=this.result,recording=this.lastReplay;
    if(mode==='replay'&&(!race||!result||!recording||!this.raceCompleted))return;
    if(mode==='photo'&&!race&&this.ui.screen!=='garage')return;
    const cameraMode=this.cameraMode,paused=this.paused,focused=document.activeElement;
    this.paused=true;this.input.clear();this.setTurntable(false);this.audio.update(null,false);
    if(mode==='replay'){
      this.playback=new RaceReplayPlayer(recording!,race!.track);
      this.simulation=this.playback.race;
      this.replayPlaying=true;this.replayClock=0;this.replaySpeed=1;
      this.effects?.dispose();this.effects=new Effects(this.world!.scene,this.save.settings.quality);
    }
    if(race){
      this.cameraMode=mode==='replay'?2:0;this.cameraInitialized=false;
      this.updateRaceView(1/60,performance.now()/1000);
    }
    this.render.updateSpeed(0,0,0,0,true,false);
    this.ui.root.inert=true;this.ui.root.style.visibility='hidden';
    this.restoreMedia=()=>{
      this.audio.update(null,false);this.simulation=race;this.paused=paused;
      this.cameraMode=cameraMode;this.playback=undefined;this.cameraInitialized=false;
      this.ui.root.inert=false;this.ui.root.style.removeProperty('visibility');this.input.clear();
      if(focused instanceof HTMLElement&&focused.isConnected)focused.focus({preventScroll:true});
    };
    const spec=race?.player.spec??CARS[this.ui.viewed];
    const title=race?.track.practice?'Pit Loop':race?TRACKS.find(track=>track.id===race.track.id)!.name:
      `${spec.maker} ${spec.name}`;
    this.photoMode.open({mode,title,camera:this.render.camera,
      target:()=>{
        const model=race?this.raceCars[0]:this.garageCar;
        return model.group.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,model.dimensions.y*.56,0));
      },
      onExit:()=>this.closeMedia(),
      onLens:lens=>this.render.setPhotoLens(lens),
      capture:()=>{this.photoMode.update(0);this.render.render();return this.render.renderer.domElement;},
      replay:this.playback?{
        state:()=>({time:this.playback!.tick/REPLAY_RATE_HZ,duration:this.playback!.duration,playing:this.replayPlaying,speed:this.replaySpeed}),
        toggle:()=>{
          if(this.playback!.tick>=recording!.tickCount)this.seekReplay(0);
          this.replayPlaying=!this.replayPlaying;
        },
        seek:seconds=>this.seekReplay(seconds),
        speed:rate=>{this.replaySpeed=rate;},
      }:undefined,
    });
  }
  private seekReplay(seconds:number){
    this.playback!.seek(seconds);this.replayClock=0;this.cameraInitialized=false;
    this.effects?.dispose();this.effects=new Effects(this.world!.scene,this.save.settings.quality);
    this.updateRaceView(1/60,performance.now()/1000);
  }
  private closeMedia(){
    const restore=this.restoreMedia;this.restoreMedia=undefined;
    this.photoMode.close();restore?.();
  }
  private renderMedia(dt:number,time:number){
    if(this.playback){
      if(this.replayPlaying){
        this.replayClock+=dt*this.replaySpeed*REPLAY_RATE_HZ;
        const ticks=Math.floor(this.replayClock);
        this.replayClock-=ticks;
        this.playback.advance(ticks);
        if(this.playback.tick>=this.playback.replay.tickCount)this.replayPlaying=false;
      }
      this.updateRaceView(dt,time);
      const race=this.playback.race;
      this.audio.update(race.player,this.replayPlaying&&race.status==='racing',race.drivers,race.track.length,this.cameraMode);
    }
    this.photoMode.update(dt);this.render.render();
  }
  prepareGhost(trackId:CourseKey,race:RaceSimulation){
    if(this.save.settings.ghost==='off')return;
    const personal=this.save.settings.ghost==='personal'?localRacingServices(this.save).personalGhost(trackId):undefined;
    if(!personal&&race.track.weather!=='default'){
      this.ui.ghostGap(this.save.settings.ghost==='personal'?'SET A LAP TO SAVE A GHOST':'DEVELOPER GHOST · CIRCUIT DEFAULT ONLY',null);
      return;
    }
    const controller=new AbortController();
    this.ghostLoad=controller;
    void loadGhost(trackId,personal,controller.signal).then(ghost=>{
      if(!ghost){
        if(!controller.signal.aborted&&this.simulation===race&&!this.raceCompleted)this.ui.ghostGap('GHOST UNAVAILABLE',null);
        return;
      }
      if(controller.signal.aborted||this.simulation!==race||this.raceCompleted||!this.world){ghost.dispose();return;}
      this.ghost=ghost;
      this.world.scene.add(ghost.mesh);
    });
  }
  disposeRace(){
    this.school=undefined;this.schoolPanel=undefined;this.difficultyTip=null;
    this.closeMedia();this.replayRecorder=undefined;this.lastReplay=undefined;
    this.ghostLoad?.abort();this.ghostLoad=undefined;
    this.ghost?.dispose();this.ghost=undefined;this.ghostRecorder=undefined;
    this.raceCars.forEach(c=>{c.group.removeFromParent();c.dispose();});this.raceCars=[];this.effects?.dispose();this.effects=undefined;this.simulation=undefined;}
  leaveRace(retryGrid=false){this.cancelVehicleLoad();this.disposeRace();this.paused=false;this.ui.closeModal();this.render.setScene(this.showroom.scene);this.render.setRaceTrack(null);this.render.renderer.toneMappingExposure=.85;void this.selectCar(this.ui.viewed);trimVehicleCache(retryGrid?CARS.map(spec=>vehicleAssetKey(spec,true)):[]);this.input.clear();}
  completeRace(){
    if(!this.simulation||this.raceCompleted||this.school)return;this.raceCompleted=true;this.finishStartedAt=performance.now()/1000;const sim=this.simulation,pos=sim.resultPosition;
    this.lastReplay=this.replayRecorder?.finish()??undefined;
    this.replayRecorder=undefined;
    if(sim.track.practice){this.ui.practiceResults(sim.player.finishTime??sim.elapsed);this.input.clear();return;}
    const challenge=sim.challenge;
    const successful=challenge?challenge.stars>0:pos===1&&!sim.player.eliminated;
    const genericStars=challenge?challenge.stars:sim.player.eliminated?0:pos===1?3:pos<=3?2:1;
    const reward=raceCredits(sim.mode,pos,sim.player.eliminated,challenge?.stars);
    const time=sim.player.finishTime??sim.elapsed;
    const careerRound=this.lastRace.event;
    const progress=benchmark?undefined:recordProgress(this.save.progression,{
      course:sim.track.course,track:sim.track.id,car:sim.player.spec.id,mode:sim.mode,rivals:sim.drivers.length-1,
      finished:sim.player.finishTime!==null&&!sim.player.eliminated,position:pos,time,
      drift:sim.player.handling.driftScore,takedowns:sim.mode==='takedown'?(challenge?.score??0):sim.player.handling.takedowns,
      jumps:sim.player.jumpTotal,clean:sim.player.impactSerial+sim.recoveries,bestLap:sim.bestLap,recoveries:sim.recoveries,
    },careerRound);
    const careerBonus=progress?.careerCredits??0;
    const stars=careerRound===null?genericStars:progress?.earnedStars??0;
    if(careerRound!==null){
      while(this.save.career<4&&this.save.progression.eventStars[careerEvents[this.save.career].id])this.save.career++;
      this.save.stars=totalStars(this.save.progression.eventStars);
    }
    this.save.credits+=reward+careerBonus;this.save.races++;if(successful)this.save.wins++;
    let best=false;
    if(careerRound!==null)best=progress?.newBest??false;
    else if(challenge){
      const key=`${sim.track.course}-${sim.mode}`;
      best=challenge.completed&&challenge.score>(this.save.bestScores[key]??0);
      if(best)this.save.bestScores[key]=challenge.score;
    }else{
      const legacy=sim.track.course==='coast'||sim.track.course==='city';
      const version=sim.upgradeStages||sim.player.spec.dynamics?12:legacy?10:11;
      const key=`${sim.track.course}-v${version}-${sim.mode}`;
      best=!sim.player.eliminated&&(sim.mode!=='time'||sim.recoveries===0)&&(!this.save.bestTimes[key]||time<this.save.bestTimes[key]);
      if(best)this.save.bestTimes[key]=time;
    }
    const lap=this.ghostRecorder?.finish(sim);
    if(lap&&(!this.save.ghosts[sim.track.course]||lap.duration<this.save.ghosts[sim.track.course]!.duration))this.save.ghosts[sim.track.course]=lap;
    this.ghost?.dispose();this.ghost=undefined;
    this.persist();this.result={position:pos,reward,careerBonus,stars,time,best,eliminated:sim.player.eliminated,careerRound,progress};
    this.audio.finish(successful);this.ui.results(sim,this.result,!this.reduceRaceMotion&&!sim.player.eliminated,!!this.lastReplay);
    this.difficultyTip=suggestedDifficulty(this.save.races,this.save.progression.totals.podiums,pos,sim.drivers.length,this.save.settings.difficulty);
    if(this.difficultyTip)showDifficultyTip(this.ui.root,this.difficultyTip);
    this.input.clear();
  }
  updateRaceView(dt:number,time:number){
    const sim=this.simulation!;
    const moving=this.playback?this.replayPlaying:!this.preparation&&!this.paused&&!this.raceCompleted&&(!this.school||this.school.phase==='driving');
    for(const d of sim.drivers){const car=this.raceCars[d.id],s=sim.track.sample(d.distance),ramp=d.rampLift>0?rampSurface(sim.track,d,footprint(d))?.ramp:false,tilt=surfaceTilt(s.tangent.y,d.heading,ramp??false);car.group.position.copy(s.position).addScaledVector(s.right,d.lateral);car.group.position.y+=d.airborne+d.rampLift+.025;car.group.rotation.set(d.airborne>0?-Math.atan2(d.verticalSpeed,Math.max(12,Math.abs(d.speed)))*.65:tilt.pitch,s.yaw+d.heading,d.airborne>0?d.handling.rollDirection*THREE.MathUtils.smoothstep(d.handling.roll,0,1)*Math.PI*2:tilt.roll,'YXZ');car.group.visible=!d.eliminated;car.update(moving?d.speed:0,d.steer,d.drift,access.reducedFlashing?0:d.boost,d.id===0?d.brakeInput>0:d.acceleration<-5,time,moving?d.acceleration:0,moving?d.landingImpact:0,moving?d.slipAngle:0,moving?d.pitchLoad:0,moving?d.rollLoad:0,moving?d.wheelSpin:0,moving?d.curbRumble:0);}
    const player=sim.player,car=this.raceCars[0],s=sim.track.sample(player.distance);
    this.ghost?.update(sim.track,sim.elapsed,player.distance);
    const forward=this.raceForward.set(Math.sin(s.yaw+player.heading),s.tangent.y,Math.cos(s.yaw+player.heading)).normalize();
    const reduced=this.reduceRaceMotion;
    const options:RaceCameraOptions={};
    const rolling=player.handling.roll>0&&!player.handling.rollCompleted;
    const viewMode=rolling&&this.cameraMode>=3?0:this.cameraMode;
    if(!reduced)options.contact=THREE.MathUtils.clamp(this.impactSlowUntil-time,0,.28)/.28;
    if(!reduced&&sim.status==='countdown'&&sim.countdown>=1.9)options.intro=THREE.MathUtils.clamp((3.5-sim.countdown)/1.6,0,1);
    if(!reduced&&!this.playback&&this.raceCompleted&&!player.eliminated)options.finish=THREE.MathUtils.clamp((time-this.finishStartedAt)/1.25,0,1);
    const interior=(options.intro??1)>.79&&(options.finish??0)<.14;
    car.setView(viewMode===4&&interior,viewMode>=3&&interior);
    if(viewMode>=3){
      car.body.updateWorldMatrix(true,false);
      options.bodyForward=this.mountedLook.set(0,0,1).transformDirection(car.body.matrixWorld);
      const mountKey=player.spec.asset??player.spec.id;
      if(viewMode===3)options.bonnet=car.body.localToWorld(this.mountedEye.set(...bonnetMount(mountKey,car.dimensions)));
      else if(viewMode===4)options.cockpit=car.body.localToWorld(this.mountedEye.set(...cockpitMount(mountKey)));
      else options.bumper=car.body.localToWorld(this.mountedEye.set(...bumperMount(mountKey,car.dimensions)));
    }
    options.lookBack=moving&&!this.playback&&this.input.lookBack();
    options.shiftKick=this.shiftKick;
    this.shiftKick=Math.max(0,this.shiftKick-dt*6.5);
    if(!this.cameraInitialized){this.raceCamera.reset();this.cameraInitialized=true;}
    this.raceCamera.update(this.render.camera,sim.track,player,car.group.position,dt,time,viewMode,moving,reduced,options);
    const active=moving&&sim.status==='racing';
    const speed=player.speed<0?player.speed:groundSpeed(player);
    this.render.updateSpeed(speed,player.boost,player.drift,time,reduced||access.reducedFlashing,active);
    const nearbyRivals:{dist2:number;driver:typeof player;yaw:number;position:THREE.Vector3;forward:THREE.Vector3;brake:number;dimensions:THREE.Vector3;roadPosition:THREE.Vector3}[]=[];
    for(const d of sim.drivers){
      if(d.id===0||d.eliminated)continue;
      const rCar=this.raceCars[d.id];
      const dist2=rCar.group.position.distanceToSquared(car.group.position);
      if(dist2>9025)continue;
      const rs=sim.track.sample(d.distance);
      const rForward=(this.rivalForwards[d.id]??new THREE.Vector3()).set(Math.sin(rs.yaw+d.heading),rs.tangent.y,Math.cos(rs.yaw+d.heading)).normalize();
      nearbyRivals.push({
        dist2,
        driver:d,
        yaw:rs.yaw+d.heading,
        position:rCar.group.position,
        forward:rForward,
        brake:d.acceleration<-5?1:0,
        dimensions:rCar.dimensions,
        roadPosition:rs.position,
      });
    }
    nearbyRivals.sort((a,b)=>a.dist2-b.dist2);
    const closestRivals=nearbyRivals.slice(0,3);
    this.world!.update(time,car.group.position,forward,{
      brake:player.speed>=0?player.brakeInput:0,dimensions:car.dimensions,
      roadPosition:s.position,progress:sim.track.canonicalDistance(player.distance),active:!player.eliminated,
    },{camera:this.render.camera,speed,active:moving,mounted:viewMode>=3,reducedMotion:reduced,intensity:sim.track.wetness(sim.elapsed)},closestRivals);
    this.effects?.setReducedMotion(reduced||access.reducedFlashing);
    const playerRoadBounds=sim.track.roadBounds(player.distance);
    const onDustShoulder=player.lateral<=playerRoadBounds.left+2.1||player.lateral>=playerRoadBounds.right-2.1;
    const wetTrack=sim.track.id==='city'||sim.track.rainy;
    if(this.raceCompleted&&!this.playback)this.effects?.settle(dt);
    else if(moving){
      this.effects?.update(dt,player,car.group.position,s.yaw+player.heading,-Math.asin(s.tangent.y),
        this.roadNormal.crossVectors(s.right,s.tangent).normalize(),{
          surface:wetTrack?'wet':onDustShoulder?'dust':'dry',
          reducedMotion:reduced||access.reducedFlashing,showSpeedStreaks:active&&player.speed>0,
        });
      for(const r of closestRivals){
        const rBounds=sim.track.roadBounds(r.driver.distance);
        const rDust=r.driver.lateral<=rBounds.left+2.1||r.driver.lateral>=rBounds.right-2.1;
        this.effects?.emitRival(dt,r.driver,r.position,r.yaw,wetTrack?'wet':rDust?'dust':'dry');
      }
    }
  }
  private readonly pacer=new BatteryFramePacer();
  frame(now:number){
    if(this.graphicsLost)return;
    const {batterySaver,localDiagnostics}=this.save.settings;
    if(diagnostics.enabled!==localDiagnostics)diagnostics.setEnabled(localDiagnostics);
    this.render.setBatterySaver(batterySaver);
    if(!this.pacer.due(now,batterySaver)){requestAnimationFrame(t=>this.frame(t));return;}
    const usedMenu=!benchmark&&this.pollMenu(now);
    if(!benchmark&&!this.photoMode.active)this.input.pollGamepad(!usedMenu&&!document.hidden&&!this.graphicsLost&&this.ui.screen==='racing'&&!this.paused&&!this.preparation);
    if(this.graphicsLost||this.preparation){this.lastTime=now;requestAnimationFrame(t=>this.frame(t));return;}
    if(this.ui.screen==='career'){this.lastTime=now;this.performanceDisplay.hidden=true;requestAnimationFrame(t=>this.frame(t));return;}
    const rawDelta=(now-this.lastTime)/1000||1/60,dt=Math.min(.1,rawDelta);this.lastTime=now;this.fpsTimer+=rawDelta;this.frames++;if(this.fpsTimer>=1){this.fps=Math.round(this.frames/this.fpsTimer);this.frames=0;this.fpsTimer=0;}
    if(this.photoMode.active){this.renderMedia(dt,now/1000);requestAnimationFrame(t=>this.frame(t));return;}
    if(this.simulation){
      if(!this.paused&&!this.raceCompleted&&!this.manualClock){this.accumulator+=dt*(now/1000<this.impactSlowUntil&&!this.reduceRaceMotion?.58:1);let count=0;while(this.accumulator>=1/60&&count++<8){this.stepRace(this.input.read(true));this.accumulator-=1/60;}
        const cd=Math.ceil(this.simulation.countdown);if(cd!==this.lastCountdown&&cd>=0){this.lastCountdown=cd;this.audio.countdown(cd);if(cd===0&&this.simulation.lastEvent==='PERFECT START')this.audio.tone(990,.18,.13);}if(this.simulation.status==='finished'&&!this.school)this.completeRace();}
      const player=this.simulation.player;
      const wreckCount=player.handling.wreckSerial+player.handling.takedowns;
      if(wreckCount!==this.lastWreckCount){
        this.lastWreckCount=wreckCount;
        if(!this.reduceRaceMotion)this.impactSlowUntil=now/1000+.28;
        this.audio.takedown();
      }
      if(player.impactSerial!==this.lastImpactSerial){
        this.lastImpactSerial=player.impactSerial;
        this.input.vibrate(.15+player.impact*.75,90);
      }else if(player.landingSerial!==this.lastLandingSerial){
        this.lastLandingSerial=player.landingSerial;
        if(player.landingImpact>.22)this.input.vibrate(.14+player.landingImpact*.48,75);
      }else if(player.boost>0&&this.lastBoostState===0){
        this.input.vibrate(player.boost===2?.52:.28,player.boost===2?95:60);
      }else if(player.gear>this.lastGear&&player.throttle>.5&&player.speed>18){
        this.shiftKick=1;
        this.input.vibrate(.12,32);
      }else if((player.scrape>.28||player.curbRumble>.38)&&now-this.lastRumbleAt>95&&!this.paused&&this.simulation.status==='racing'){
        this.lastRumbleAt=now;
        this.input.vibrate(Math.max(player.scrape*.34,player.curbRumble*.22),55);
      }
      this.lastBoostState=player.boost;
      this.lastGear=player.gear;
      this.updateRaceView(dt,now/1000);
      const simTrack=this.simulation.track;
      const canonDist=simTrack.canonicalDistance(player.distance);
      const frac=canonDist/Math.max(1,simTrack.length);
      const shedFrac=simTrack.setPieces[1]??.454;
      const enclosed=(simTrack.id==='city'&&isHarborUnderpass(canonDist,simTrack.length))
        ||((simTrack.id==='alpine'||simTrack.id==='forest')&&Math.abs(frac-shedFrac)<.022);
      this.audio.setUnderpass(enclosed);
      const trackWetness=simTrack.id==='city'?1:simTrack.wetness(this.simulation.elapsed);
      this.audio.setWet(trackWetness);
      const roadEdges=simTrack.roadBounds(player.distance);
      const onShoulder=player.lateral<roadEdges.left+2.1||player.lateral>roadEdges.right-2.1;
      const raceInput=this.input.read();
      this.audio.update(
        player,
        !this.paused&&this.simulation.status!=='finished'&&(!this.school||this.school.phase==='driving'),
        this.simulation.drivers,
        simTrack.length,
        this.cameraMode,
        this.simulation.status==='countdown'?(raceInput.manualThrottle??raceInput.throttle):null,
        {wetness:trackWetness,shoulder:onShoulder,finalLap:player.lap>=this.simulation.laps,trackId:simTrack.id},
      );
      const acoustic=vehicleAcoustics(player.spec.id);
      const ev=acoustic.powertrain==='ev-quad';
      const voiceRpm=this.audio.voice.rpm;
      const rpmRatio=Math.abs(player.speed)<=.5&&this.simulation.status!=='countdown'
        ?0
        :THREE.MathUtils.clamp((voiceRpm-acoustic.idleRpm*.5)/Math.max(1,acoustic.redline-acoustic.idleRpm*.5),0,1.02);
      const redline=!ev&&Math.abs(player.speed)>10&&rpmRatio>=.89&&player.gear<acoustic.gearRatios.length;
      this.ui.updateHUD(this.simulation,{rpmRatio,redline,ev});
      if(this.ghost)this.ui.ghostGap(this.ghost.label,ghostDelta(this.ghost.lap,this.simulation.player.distance,this.simulation.elapsed));
    }else {
      const camera=this.render.camera;
      const stage=this.ui.screen==='garage'?this.ui.stage?.getBoundingClientRect():undefined;
      const {width,height}=this.render;
      const bounds=this.garageCar.dimensions;
      const mobile=width<660;
      const short=height<500;
      const sheet=this.ui.screen==='garage'?document.querySelector('#modal.pit-sheet .modal')?.getBoundingClientRect():undefined;
      if(this.turntable&&this.ui.screen==='garage')this.rotation+=dt*.38;
      this.garageCar.group.rotation.y=this.rotation-.17;
      const stageWidth=stage?.width??width,stageHeight=stage?.height??height;
      const left=stage?.left??0,top=stage?.top??0;
      const frameWidth=sheet&&!mobile?Math.max(260,sheet.left-left):stageWidth;
      const frameHeight=sheet&&mobile?Math.max(155,sheet.top-top):stageHeight;
      const displayWidth=frameWidth*(mobile ? .96 : short ? .71 : .79);
      const heightFraction=sheet ? .46 : mobile ? .43 : .50;
      const fitWidth=Math.hypot(bounds.x,bounds.z)*height/(2*displayWidth);
      const fitHeight=(bounds.y+bounds.z*.28)*height/(2*frameHeight*(mobile ? .76 : .63));
      const fit=Math.max(fitWidth,fitHeight);
      const tanHalfFov=Math.max(Math.tan(THREE.MathUtils.degToRad(18)),fit/8.1);
      camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(tanHalfFov));
      const reveal=this.save.settings.reducedMotion||this.systemMotion.matches?0:Math.pow(Math.max(0,1-(now-this.revealedAt)/680),3);
      const distance=(Math.max(6.9,fit/tanHalfFov)+bounds.z*.15)*(1+reveal*.1);
      const azimuth=.68+reveal*.13;
      camera.position.set(distance*Math.sin(azimuth),distance*.20+bounds.y*.48,distance*Math.cos(azimuth));
      camera.lookAt(0,bounds.y*.39,0);
      if(stage)camera.setViewOffset(width,height,width/2-left-frameWidth*.5,height/2-top-frameHeight*heightFraction,width,height);
      else camera.clearViewOffset();
      this.showroom.shadow.scale.set(bounds.x*2.05,bounds.z*1.45,1);
      this.render.camera.updateProjectionMatrix();this.audio.update(null,false);
    }
    this.render.sampleFrame(rawDelta,!document.hidden&&!this.paused);
    this.effects?.setQuality(this.render.effectsQuality);
    if(!document.hidden&&diagnostics.due(now)){
      const info=this.render.renderer.info;
      diagnostics.sample(now,{fps:this.fps,quality:this.render.quality,renderScale:this.render.governor.scale,
        batterySaver,drawCalls:info.render.calls,geometries:info.memory.geometries,textures:info.memory.textures});
    }
    this.performanceDisplay.hidden=!this.save.settings.showPerformance;
    if(this.save.settings.showPerformance){const ratio=this.render.renderer.getPixelRatio();this.performanceDisplay.textContent=`${this.fps} FPS · ${this.fps?Math.round(1000/this.fps):'—'} ms · ${Math.round(this.render.width*ratio)} × ${Math.round(this.render.height*ratio)} · ${this.render.quality.toUpperCase()}${this.save.settings.adaptiveResolution?' · AUTO':''}`;}
    this.render.render();requestAnimationFrame(t=>this.frame(t));
  }
}
function showFatal(code:Fault,title:string,message:string){
  diagnostics.fault(code);
  if(document.querySelector('.fatal'))return;
  loading.remove();const fatal=document.createElement('section');fatal.className='fatal';fatal.setAttribute('role','alert');
  const heading=document.createElement('h1');heading.textContent=title;const description=document.createElement('p');description.textContent=message;
  const retry=document.createElement('button');retry.className='primary';retry.textContent='RELOAD GAME';retry.onclick=()=>location.reload();fatal.append(heading,description,retry);
  if(diagnostics.enabled){
    const copy=document.createElement('button');copy.textContent='Copy local diagnostics';copy.dataset.action='copy-diagnostics';fatal.append(copy);
  }
  app.append(fatal);retry.focus();
}
function runtimeFailure(code:'runtime'|'promise'){
  if(!game||game.graphicsLost)return;
  game.graphicsLost=true;
  game.preparation?.abort();
  game.input.clear();
  game.audio.muted=true;
  game.audio.update(null,false);
  showFatal(code,'Driving session interrupted','Reload the game to return to your last saved progress.');
}
window.addEventListener('error',event=>{if(event instanceof ErrorEvent)runtimeFailure('runtime');});
window.addEventListener('unhandledrejection',()=>runtimeFailure('promise'));
let startupStage='assets';
try {if(!benchmark&&!await claimPlaySession()){showFatal('session-busy','The game is open in another tab','Close the other APEX RUSH tab, then reload here. One active session protects your credits and race progress.');}else{await loadVehicleAsset(CARS.find(c=>c.id===sessionSave().selected)!);startupStage='graphics';game=new Game();await game.ready;
  if(benchmark)Object.defineProperty(window,'__apexPerf',{value:createProfileProbe(game)});
}}
catch(error){console.error(error);showFatal(startupStage==='assets'?'startup-assets':'startup-graphics',startupStage==='assets'?'Game files could not load':'Graphics could not start',startupStage==='assets'?'Check your connection, then reload to retry the download. If you are playing the ZIP, keep the web folder intact and run the included launcher.':'Use a current Chrome, Edge, Firefox or Safari browser with WebGL 2 and hardware acceleration enabled, then reload.');}

if(import.meta.env.DEV&&new URLSearchParams(location.search).has('track-editor')){
  void import('./ui/route-editor').then(({openRouteEditor})=>openRouteEditor());
}

// Development-only observability. Production builds do not expose test controls or progression cheats.
if(import.meta.env.DEV)Object.defineProperty(window,'__apex',{get:()=>({
  useManualClock:()=>{game.manualClock=true;},
  auditRoad:()=>auditRoad(game.world!,game.simulation!.track),
  viewAt:(distance:number)=>{game.invalidateReplay();const sim=game.simulation!;sim.recover();sim.lastEvent='';sim.eventTimer=0;sim.player.distance=distance;sim.player.speed=0;game.cameraInitialized=false;game.updateRaceView(1/60,performance.now()/1000);game.render.render();},
  coverFrame:(distance:number,offset:number)=>{
    game.invalidateReplay();
    const sim=game.simulation!;
    if(sim.track.id!=='city')throw new Error('Neon Harbor footage requires the city circuit.');
    game.manualClock=true;game.paused=true;sim.recover();
    sim.drivers.forEach((driver,index)=>{
      driver.distance=distance+index*5;
      driver.lateral=index===0?3:index%2===1?-3:0;
    });
    game.updateRaceView(1/60,performance.now()/1000);
    const car=game.raceCars[0].group.position,road=sim.track.sample(distance);
    const camera=game.render.camera;
    camera.fov=49;
    camera.position.copy(car).addScaledVector(road.tangent,-7.8).addScaledVector(road.right,offset);
    camera.position.y+=2.35;
    camera.lookAt(car.clone().addScaledVector(road.tangent,8).addScaledVector(road.right,-3.2));
    camera.updateProjectionMatrix();
    game.render.render();
    return game.render.renderer.domElement.toDataURL();
  },
  wallScenario:(side:number,kind:'glance'|'head-on'|'slide')=>{game.invalidateReplay();const sim=game.simulation!;if(sim.mode!=='time')throw new Error('Wall diagnostics require time attack');sim.recover();const d=sim.player;Object.assign(d,{distance:120,heading:kind==='slide'?0:-Math.sign(side)*(kind==='head-on'?Math.PI/2:.55),speed:kind==='slide'?0:kind==='head-on'?20:35,sideSpeed:kind==='slide'?10:0,impactYaw:0,impactSerial:0});d.lateral=kind==='slide'?0:Math.sign(side)*(sim.roadClearance(d)-.12);game.cameraInitialized=false;game.updateRaceView(1/60,performance.now()/1000);game.ui.updateHUD(sim);},
  rampScenario:(scenario:'edge'|'side'|'back')=>{game.invalidateReplay();const sim=game.simulation!;if(sim.mode!=='time')throw new Error('Ramp diagnostics require time attack');sim.recover();const ramp=sim.track.ramps[0],start=sim.track.length*ramp.fraction;Object.assign(sim.player,{distance:start+(scenario==='edge'?-7:scenario==='side'?7:ramp.length+3),lateral:scenario==='back'?(ramp.left+ramp.right)/2:ramp.left-.2,speed:scenario==='edge'?30:scenario==='back'?-10:0});game.cameraInitialized=false;game.updateRaceView(1/60,performance.now()/1000);game.ui.updateHUD(sim);return {start,lip:start+ramp.length};},
  pose:()=>{const sim=game.simulation!,s=sim.track.sample(sim.player.distance);game.render.camera.updateMatrixWorld();return {position:s.position.addScaledVector(s.right,sim.player.lateral).toArray(),worldYaw:s.yaw+sim.player.heading,roadYaw:s.yaw,cameraRight:new THREE.Vector3(1,0,0).applyQuaternion(game.render.camera.quaternion).toArray(),cameraFov:game.render.camera.fov,cameraPosition:game.render.camera.position.toArray(),cameraDistance:game.render.camera.position.distanceTo(game.raceCars[0].group.position),frontWheelYaw:game.raceCars[0].wheels[2].rotation.y};},
  state:()=>({practice:game.simulation?.track.practice,grid:game.simulation?.drivers.map(driver=>driver.spec.id),course:game.simulation?.track.course,weather:game.simulation?.track.weather,reverse:game.simulation?.track.reverse,worldCount:game.worlds.size,vehicleCache:vehicleCacheStats(),vehicleLoading:game.vehicleLoading,viewedCar:game.garageCar.group.name,audio:game.audio.diagnostics(),preparing:!!game.preparation,loadMetrics:game.loadMetrics,sceneryCount:game.world?.roadSpace.placements.length,importedBuildings:game.world?.scene.userData.importedBuildings??0,screen:game.ui.screen,status:game.simulation?.status,paused:game.paused,input:game.input.read(),player:game.simulation?{...game.simulation.player,spec:game.simulation.player.spec.id}:null,elapsed:game.simulation?.elapsed,countdown:game.simulation?.countdown,rank:game.simulation?.rank,credits:game.save.credits,selected:game.save.selected,quality:game.save.settings.quality,reducedMotion:game.save.settings.reducedMotion,opponents:game.simulation?.drivers.length?game.simulation.drivers.length-1:0,ghost:game.ghost?.label,challenge:game.simulation?.challenge,cameraMode:game.cameraMode,adaptiveScale:game.render.governor.scale,pixelRatio:game.render.renderer.getPixelRatio(),textures:game.render.renderer.info.memory.textures,skidMarks:game.effects?.skidCursor,vfx:game.effects?.diagnostics(),speedLook:{motion:game.render.speedPass.uniforms.motion.value,boost:game.render.speedPass.uniforms.boost.value,post:game.render.usePost},carBounds:game.garageCar.dimensions.toArray(),invalidCarShadows:game.raceCars[0]?game.raceCars[0].flames.filter(f=>f.castShadow).length:0,fps:game.fps,drawCalls:game.render.renderer.info.render.calls,triangles:game.render.renderer.info.render.triangles,geometries:game.render.renderer.info.memory.geometries}),
  advance:(seconds:number,input:Partial<Controls>|null={},center:boolean|'race'|number=false)=>{const sim=game.simulation;if(!sim||game.paused||game.preparation)return;for(let t=0;t<seconds;t+=1/60){const controls=input===null?game.input.read(true):{...NO_INPUT,...input};if(center==='race'){const planned=sim.aiInput(sim.player);controls.steer=planned.steer;controls.brake=planned.brake;controls.throttle=planned.throttle;}else if(typeof center==='number'||center)controls.steer=sim.steeringFor(sim.player,typeof center==='number'?center:0);game.stepRace(controls);if(sim.status==='finished')break;}game.cameraInitialized=false;game.updateRaceView(1/60,performance.now()/1000);game.ui.updateHUD(sim);if(sim.status==='finished')game.completeRace();},
  snapshot:()=>{game.render.render();return game.render.renderer.domElement.toDataURL();},
})});
