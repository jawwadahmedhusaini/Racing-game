import {actionLabels,bindingCodes,canBind,codeLabel,driveActions,effectiveCodes,steeringPresets,type DriveAction} from '../game/drive-controls';
import {launchWindow,perfectNitroReady,perfectWindow,techniqueScore} from '../game/handling';
import {groundSpeed} from '../game/contact';
import {CARS,PUBLIC_PREVIEW,TRACKS,HARBOR_SPRINT,canRaceModeOnTrack,raceFormats,raceLapCount,raceWeather,type RaceMode,type TrackId,type RaceWeather} from '../game/content';
import {formatTime,type RaceSimulation} from '../game/simulation';
import type {SaveData} from '../game/storage';
import {Track} from '../game/track';
import {createTestDrive} from '../game/test-drive';
import {icon,logo} from './icons';
import {publicUrl} from '../game/urls';
import {formatRules} from '../game/race-rules';
import {rivalLineup,type Rival} from '../game/rivals';
import {careerEvents,careerStage,goalLabel,type CareerEvent} from '../game/career';
import {refreshChallenges,type ProgressAward} from '../game/progression';
import {careerBoard,nextRoundButton,type BoardOptions} from './career-board';
import {ghostChoices} from '../game/ghost';
import {garageConsole,garageStage,tuningSheet,updateGarageConsole,vehicleRoster,type TunePage} from './garage-studio';

const circuitPhotos:Record<TrackId,string>={coast:'coast-preview.jpg',city:'harbor-cover.webp',alpine:'circuits/alpine.webp',canyon:'circuits/canyon.webp',forest:'circuits/forest.webp',desert:'circuits/desert.webp'};
const weatherLabel:Record<RaceWeather,string>={default:'Circuit default',day:'Daylight',dusk:'Dusk',night:'Night',rain:'Rain'};
const trackMaps=new Map<string,ReturnType<Track['mapPath']>>();
function routeMap(id:TrackId,reverse:boolean){
  const key=`${id}:${reverse}`,map=trackMaps.get(key)??new Track(id,reverse).mapPath(180);
  trackMaps.set(key,map);return map;
}
const branchTrace=(path:string)=>path?`<path d="${path}" class="map-shortcut"/>`:'';
const ghostLabel={personal:'Personal best · developer fallback',developer:'Developer ghost',off:'Ghost off'} as const;
const rivalBadge=(r:Rival)=>`<span class="rival-avatar" style="--rival-color:${r.color}" aria-hidden="true">${r.avatar}</span>`;

export type Screen='garage'|'race-select'|'career'|'racing'|'results'|'preparing';
export interface Result {position:number;reward:number;careerBonus:number;stars:number;time:number;best:boolean;eliminated:boolean;careerRound:number|null;progress?:ProgressAward;}
export class UI {
  root:HTMLElement;save:SaveData;screen:Screen='garage';viewed=0;selectedTrack:TrackId='coast';reverse=false;weather:RaceWeather='default';mode:RaceMode='quick';
  readonly board:BoardOptions={view:'seasons',season:0,track:'coast',reverse:false,weather:'default',className:'all'};
  private careerRace?:CareerEvent;
  onAction:(action:string,value:string)=>void=()=>{};
  stage:HTMLElement|null=null;
  private modalReturnFocus:HTMLElement|null=null;
  private garageFilter='all';
  private garageCompare='';
  private turntable=false;
  private tunePage:TunePage='livery';
  constructor(root:HTMLElement,save:SaveData){
    this.root=root;this.save=save;this.board.season=careerStage(save.progression.eventStars);
    root.addEventListener('click',e=>{
      const target=(e.target as Element).closest<HTMLButtonElement>('[data-action]');
      if(!target||target.disabled)return;
      const {action,value=''}=target.dataset;
      if(action==='garage-filter'){
        this.garageFilter=value;
        this.vehicles();
      }else if(action==='garage-tune-page'){
        this.tunePage=value==='performance'?'performance':'livery';
        this.tune();
      }else if(action)this.onAction(action,value);
    });
    root.addEventListener('change',e=>{
      const el=e.target as HTMLInputElement;
      if(el.hasAttribute('data-garage-compare')){
        this.garageCompare=el.value;
        this.vehicles();
      }else if(el.dataset.setting)this.onAction('setting',`${el.dataset.setting}:${el.type==='checkbox'?el.checked:el.value}`);
    });
  }
  header(active:string){return `<header class="topbar"><a href="./" class="brand" aria-label="Apex Rush home">${logo}<span>APEX<span class="brand-small">RUSH</span></span></a><nav aria-label="Main navigation">${[['garage','GARAGE'],['race-select','RACE'],['career','CAREER']].map(([s,n])=>`<button data-action="${s}" class="nav-item ${active===s?'active':''}">${n}${active===s?'<i></i>':''}</button>`).join('')}</nav><div class="top-actions"><span class="credits"><span class="credit-icon">C</span><b data-credits>${this.save.credits.toLocaleString()}</b><span class="currency-label">CREDITS</span></span><button class="icon-button" data-action="settings" aria-label="Settings">${icon('gear')}</button></div></header>`;}
  footer(){return `<footer class="footer"><a href="./">APEX RUSH</a><button data-action="controls">${icon('key',15)} CONTROLS</button></footer>`;}
  garage(index=this.viewed){
    const wasGarage=this.screen==='garage';
    const pickerOpen=document.getElementById('modal')?.classList.contains('pit-vehicles');
    const focused=wasGarage&&document.activeElement instanceof HTMLButtonElement?document.activeElement.dataset.action:null;
    if(pickerOpen)this.closeModal();
    if(index!==this.viewed)this.tunePage='livery';
    this.screen='garage';this.viewed=index;
    this.root.innerHTML=`<div class="screen garage-screen pit-garage">${this.header('garage')}
      <main class="pit-workspace">${garageStage(this.turntable)}${garageConsole(this.save,CARS[index])}</main></div>`;
    this.stage=this.root.querySelector('.pit-stage');
    if(pickerOpen||focused==='vehicles'||focused==='tune'){
      this.root.querySelector<HTMLButtonElement>(`[data-action="${pickerOpen?'vehicles':focused}"]`)?.focus({preventScroll:true});
    }
  }
  setTurntable(active:boolean){
    this.turntable=active;
    this.stage?.querySelector('[data-action="turntable"]')?.setAttribute('aria-pressed',String(active));
  }
  vehicles(){
    this.garageSheet(vehicleRoster(this.save,this.viewed,this.garageFilter,this.garageCompare),'pit-vehicles');
  }
  tune(){
    const car=CARS[this.viewed];
    updateGarageConsole(this.root,this.save,car);
    this.garageSheet(tuningSheet(this.save,car,this.tunePage),'pit-tune');
  }
  private garageSheet(content:string,cls:string){
    const previous=this.root.querySelector<HTMLElement>(`#modal.${cls}`);
    const scroll=previous?.querySelector('.pit-sheet-content')?.scrollTop??0;
    const focused=document.activeElement instanceof HTMLElement&&previous?.contains(document.activeElement)?document.activeElement:null;
    this.modal(content,`pit-sheet ${cls}`);
    const next=this.root.querySelector<HTMLElement>(`#modal.${cls}`);
    if(!next)return;
    const scroller=next.querySelector<HTMLElement>('.pit-sheet-content');
    if(scroller)scroller.scrollTop=scroll;
    if(!focused)return;
    const replacement=focused.id?document.getElementById(focused.id):[...next.querySelectorAll<HTMLElement>('button:not(:disabled)')].find(item=>
      item.dataset.action===focused.dataset.action&&item.dataset.value===focused.dataset.value);
    replacement?.focus({preventScroll:true});
  }
  select(){
    const previous=this.root.querySelector('.select-content');
    const scroll=previous?.scrollTop??0;
    const focused=document.activeElement instanceof HTMLElement&&previous?.contains(document.activeElement)?document.activeElement:null;
    const car=CARS.find(item=>item.id===this.save.selected)!;
    const circuit=TRACKS.find(item=>item.id===this.selectedTrack)!;
    this.screen='race-select';
    this.root.innerHTML=`<div class="screen select-screen">${this.header('race-select')}
      <main class="select-content"><div class="section-heading"><h1>Choose a circuit</h1>
        <div class="selected-car-label"><span>YOUR MACHINE</span><b>${car.maker} ${car.name}</b></div></div>
        <div class="track-grid">${TRACKS.map(t=>{
          const map=routeMap(t.id,this.reverse),selected=this.selectedTrack===t.id;
          return `<button class="track-card ${selected?'active':''} ${t.id}" data-action="track" data-value="${t.id}" aria-pressed="${selected}">
            <div class="track-art"><img class="track-photo" src="${publicUrl('assets/'+circuitPhotos[t.id])}" alt="" decoding="async">
              <span class="track-region">${t.region}</span><svg viewBox="0 0 180 180" class="track-outline" aria-hidden="true"><path d="${map.path}"/>${branchTrace(map.shortcut)}</svg>
              <div class="track-art-name"><strong>${t.name}</strong></div></div>
            <div class="track-info"><span>${t.weather}</span><span class="radio-mark" aria-hidden="true">${selected?icon('check',17):''}</span></div></button>`;
        }).join('')}</div>
        <div class="race-options"><div class="mode-block"><span class="field-label">RACE FORMAT</span>
          <div class="segmented" role="group" aria-label="Race mode">${raceFormats.filter(mode=>canRaceModeOnTrack(mode,this.selectedTrack)).map(m=>
            `<button class="${this.mode===m?'active':''}" data-action="mode" data-value="${m}" aria-pressed="${this.mode===m}">${formatRules[m].label.toUpperCase()}</button>`).join('')}</div>
          <p>${formatRules[this.mode].description}</p>
          <div class="route-options">
            <label>Direction<select id="route-direction" data-setting="direction"><option value="forward">Forward</option><option value="reverse" ${this.reverse?'selected':''}>Reverse</option></select></label>
            <label>Conditions<select id="route-weather" data-setting="weather">${raceWeather.map(w=>`<option value="${w}" ${this.weather===w?'selected':''}>${weatherLabel[w]}</option>`).join('')}</select></label>
            ${this.mode==='time'?this.ghostPicker():''}
          </div></div>
          <div class="race-launch"><div class="difficulty-label">${icon('flag',16)} ${this.save.settings.difficulty.toUpperCase()} <span>·</span> ${raceLapCount(this.mode)} ${raceLapCount(this.mode)===1?'LAP':'LAPS'}</div>
          <button class="primary" data-action="start"><span>START YOUR ENGINE</span>${icon('arrow',24)}</button></div></div>
        <p class="route-description">${circuit.description}</p></main>${this.footer()}</div>`;
    const next=this.root.querySelector('.select-content');
    if(next)next.scrollTop=scroll;
    if(focused){
      const replacement=focused.id?document.getElementById(focused.id):[...this.root.querySelectorAll<HTMLElement>('[data-action]')].find(item=>
        item.dataset.action===focused.dataset.action&&item.dataset.value===focused.dataset.value);
      replacement?.focus({preventScroll:true});
    }
  }
  private ghostPicker(){
    return `<div class="ghost-picker"><label for="ghost-choice">Ghost</label><select id="ghost-choice" data-setting="ghost">
      ${ghostChoices.map(choice=>`<option value="${choice}" ${this.save.settings.ghost===choice?'selected':''}>${ghostLabel[choice]}</option>`).join('')}
      </select></div>`;
  }
  career(){
    const active=this.root.contains(document.activeElement)?document.activeElement as HTMLElement:null;
    const scroll=this.screen==='career'?(this.root.querySelector('.champ-layout')?.scrollTop??0):0;
    refreshChallenges(this.save.progression);
    this.screen='career';
    this.root.innerHTML=`<div class="screen career-screen champ-screen">${this.header('career')}
      ${careerBoard(this.save,this.board)}${this.footer()}</div>`;
    const screen=this.root.querySelector<HTMLElement>('.champ-screen')!;
    screen.querySelector<HTMLElement>('.champ-layout')!.scrollTop=scroll;
    if(active?.id)document.getElementById(active.id)?.focus({preventScroll:true});
    else if(active?.dataset.action){
      const target=[...screen.querySelectorAll<HTMLButtonElement>('button[data-action]')].find(button=>
        button.dataset.action===active.dataset.action&&button.dataset.value===active.dataset.value);
      target?.focus({preventScroll:true});
    }
  }
  preparing(track:TrackId,mode:RaceMode,career?:CareerEvent,reverse=false,weather:RaceWeather='default',practice=false){
    this.screen='preparing';
    const circuit=TRACKS.find(item=>item.id===track)!;
    const map=practice?createTestDrive().mapPath(180):routeMap(track,reverse);
    const objective=practice?'Test your current setup':career?goalLabel(career.goals[0]):formatRules[mode].objective;
    const lineup=mode==='duel'?rivalLineup(mode,track,this.save.races,career?.boss):[];
    const art=circuitPhotos[track];
    this.root.innerHTML=`<section class="race-loading race-briefing" aria-label="Preparing race" aria-busy="true">
      <div class="race-loading-art" style="background-image:url('${publicUrl('assets/'+art)}')"></div>
      <header class="briefing-header"><span class="brand">${logo} APEX RUSH</span>
        <button class="secondary" data-action="cancel-load">${icon('close',16)} Cancel</button></header>
      <div class="briefing-body"><div><p>${practice?'TEST DRIVE':circuit.region}</p><h1>${practice?'PIT LOOP':career?.name??(mode==='quick'||mode==='career'?circuit.name:formatRules[mode].name)}</h1><p>${(career?.laps??raceLapCount(mode))===1?'One lap':'Two laps'} · ${reverse?'Reverse':'Forward'}${weather==='default'?'':` · ${weatherLabel[weather]}`} · ${objective}</p>
        ${lineup.map(r=>`<div class="briefing-rival">${rivalBadge(r)} <strong>${r.name}</strong> <span>${r.style}</span></div>`).join('')}</div>
        <svg viewBox="0 0 180 180" aria-label="Circuit map" role="img"><path d="${map.path}"/>${branchTrace(map.shortcut)}</svg></div>
      <div class="briefing-status"><p id="race-load-stage" role="status">Preparing the circuit…</p>
        <progress id="race-load-progress" max="100" value="0" aria-label="Race preparation"></progress></div></section>`;
    this.root.querySelector('button')?.focus({preventScroll:true});
  }
  loadProgress(label:string,percent:number){const stage=document.getElementById('race-load-stage'),bar=document.getElementById('race-load-progress') as HTMLProgressElement|null;if(stage)stage.textContent=label;if(bar)bar.value=percent;}
  private bindingLabel(action:DriveAction){return effectiveCodes(this.save.settings.bindings,action).map(codeLabel).join(' / ');}
  hud(sim:RaceSimulation,career?:CareerEvent){this.screen='racing';this.careerRace=career;const map=sim.track.mapPath(180);this.root.innerHTML=`<div class="race-ui${sim.drivers.length===1?' race-solo':''}"><div class="race-top"><div class="position-box"><span>POSITION</span><div><strong id="position">1</strong><em>/ ${sim.drivers.length}</em></div></div><div class="race-progress"><div><span id="lap">LAP 1 / ${sim.laps}</span><span id="race-percent">0%</span></div><div class="progress-track"><i id="race-bar"></i></div><small>${sim.track.practice?'PIT LOOP':TRACKS.find(t=>t.id===sim.track.id)!.name}${sim.track.reverse?' · REVERSE':''}</small><div class="race-objective" id="race-objective" hidden></div><output class="race-ghost-gap" id="ghost-gap" hidden></output></div><div class="timer-box"><span>RACE TIME</span><b id="timer">0:00.00</b><button class="icon-button" data-action="pause" aria-label="Pause race">${icon('pause')}</button><button class="icon-button race-camera-button" data-action="camera" aria-label="Change camera">${icon('camera')}</button><output id="camera-view" class="camera-view" aria-live="polite"></output></div></div><div class="race-notice" id="race-notice" aria-live="polite"></div><div class="countdown" id="countdown"></div><div id="launch-hint" class="launch-hint" hidden></div><div class="minimap-wrap"><svg viewBox="0 0 180 180" id="minimap" aria-label="Race minimap"><path d="${map.path}" class="map-outline"/><path d="${map.path}" class="map-line"/>${branchTrace(map.shortcut)}${sim.drivers.map(d=>`<circle id="map-${d.id}" r="${d.id===0?4.5:3}" class="${d.id===0?'map-player':'map-ai'}"/>`).join('')}</svg><span id="elimination-timer">${sim.track.practice?'TEST DRIVE':formatRules[sim.mode].label.toUpperCase()}</span><small id="race-subtext">${this.save.settings.difficulty.toUpperCase()}</small></div><div class="speedometer"><div class="speed-numbers"><span id="gear">N</span><b id="speed">000</b><span>KM/H</span></div><div class="speed-ticks">${Array.from({length:22},(_,i)=>`<i style="--i:${i}"></i>`).join('')}</div><div class="nitro-label"><span>${icon('bolt',14)} NITRO</span><b id="nitro-label">65%</b></div><div class="nitro-track"><i id="nitro-bar"></i><span></span><b id="nitro-timing" aria-hidden="true" hidden></b></div><small id="boost-hint">DRIFT TO CHARGE</small><div id="drift-meter" class="drift-meter" hidden><b id="drift-score"></b><progress id="drift-quality" max="1" value="0" aria-label="Drift quality"></progress></div></div><div class="race-bottom-center"><span><kbd>${this.bindingLabel('brake')}</kbd> BRAKE / REVERSE</span><span><kbd>${this.bindingLabel('camera')}</kbd> CAMERA</span><span><kbd>${this.bindingLabel('recover')}</kbd> RECOVER</span></div><div class="touch-controls"><div class="touch-steer"><button class="touch-recover" data-action="recover" aria-label="Recover car">RECOVER</button><button data-hold="left" aria-label="Steer left">${icon('back',28)}</button><button data-hold="right" aria-label="Steer right">${icon('arrow',28)}</button></div><div class="touch-pedals"><button data-hold="brake" aria-label="Brake and reverse">BRAKE<br>REV</button><button data-hold="drift" aria-label="Drift">DRIFT</button><button data-hold="throttle" class="touch-go" aria-label="Accelerate">GO</button><button data-hold="nitro" class="touch-nitro" aria-label="Nitro">${icon('bolt',22)}</button></div></div></div>`;}
  updateHUD(sim:RaceSimulation){if(this.screen!=='racing')return;const p=sim.player;
    const set=(id:string,text:string)=>{const el=document.getElementById(id);if(el&&el.textContent!==text)el.textContent=text;};
    set('speed',String(Math.round(groundSpeed(p)*3.6)).padStart(3,'0'));set('gear',p.speed<-.1?'R':p.speed>1?String(p.gear):'N');set('position',String(sim.rank));set('timer',formatTime(sim.elapsed));set('lap',`LAP ${Math.min(p.lap,sim.laps)} / ${sim.laps}`);
    const progress=Math.max(0,Math.min(100,p.distance/(sim.track.length*sim.laps)*100));set('race-percent',`${Math.floor(progress)}%`);document.getElementById('race-bar')!.style.width=`${progress}%`;
    const ready=perfectNitroReady(p);
    set('nitro-label',p.boost===2?'SHOCKWAVE':p.boost===3?'PERFECT NITRO':ready?'TAP AGAIN':p.nitro>=95?'SHOCKWAVE READY':`${Math.round(p.nitro)}%`);
    const nitro=document.getElementById('nitro-bar')!;
    nitro.style.width=`${p.nitro}%`;
    nitro.classList.toggle('full',p.nitro>=95||p.boost===2);
    nitro.classList.toggle('boosting',p.boost>0);
    nitro.classList.toggle('perfect',p.boost===3||ready);
    const timing=document.getElementById('nitro-timing')!;
    timing.hidden=p.handling.boostAge<0;
    timing.style.left=`${Math.min(100,p.handling.boostAge/perfectWindow[1]*100)}%`;
    set('boost-hint',ready?'RELEASE AND TAP NITRO':p.boost===1&&p.handling.boostAge>=0?'WATCH FOR TAP AGAIN':'DRIFT TO CHARGE');
    const countdown=document.getElementById('countdown')!;
    set('countdown',sim.status==='countdown'?sim.countdown>3?'GET READY':String(Math.ceil(sim.countdown)):sim.elapsed<.75?'GO':'');
    countdown.classList.toggle('get-ready',sim.countdown>3);
    const launch=sim.status==='countdown'&&sim.countdown<=1.7;
    const launchReady=sim.countdown<=launchWindow[1]&&sim.countdown>=launchWindow[0];
    const launchHint=document.getElementById('launch-hint')!;
    launchHint.hidden=!launch;
    launchHint.classList.toggle('ready',launchReady);
    set('launch-hint',launchReady?'ACCELERATE NOW':sim.countdown>launchWindow[1]?'WAIT FOR THE LAUNCH CUE':'');
    const meter=document.getElementById('drift-meter')!;
    meter.hidden=p.handling.driftQuality===0;
    set('drift-score',`${Math.floor(p.handling.driftScore).toLocaleString()} PTS · ×${(1+(p.handling.driftChain-1)*.25).toFixed(2)}`);
    (document.getElementById('drift-quality') as HTMLProgressElement).value=p.handling.driftQuality;
    const notice=document.getElementById('race-notice')!;
    set('race-notice',p.speed<-.1?'REVERSE · ACCELERATE TO DRIVE FORWARD':Math.cos(p.heading)<-.2&&p.speed>3?'WRONG WAY · TURN AROUND OR RECOVER':sim.eventTimer>0?sim.lastEvent:p.airborne>1?'AIR TIME':'');
    notice.classList.toggle('visible',!!notice.textContent);
    const map=sim.track.mapPath(180);for(const d of sim.drivers){const point=map.point(d.distance,sim.track.shortcut?d.lateral:0),dot=document.getElementById(`map-${d.id}`);dot?.setAttribute('cx',point.x.toFixed(1));dot?.setAttribute('cy',point.y.toFixed(1));dot?.setAttribute('opacity',d.eliminated?'.15':'1');}
    const challenge=sim.challenge;
    const objective=document.getElementById('race-objective')!;
    if(this.careerRace&&!challenge){
      objective.hidden=false;
      set('race-objective',goalLabel(this.careerRace.goals[0]));
    }
    if(challenge){
      objective.hidden=false;
      const goals=this.careerRace?.goals.map(item=>item[1])??challenge.medals;
      const goal=goals.find(target=>challenge.score<target);
      const score=`${challenge.score.toLocaleString()} ${challenge.unit}`;
      set('race-objective',goal?`${score} / ${goal.toLocaleString()} · ${Math.ceil(challenge.timeLeft)}s`:`${score} · GOLD TARGET · ${Math.ceil(challenge.timeLeft)}s`);
    }
    const nearby=sim.drivers.find(d=>d.rival&&d.strategy&&d.strategy.intent!=='racing'&&
      Math.abs(d.distance-p.distance)<45&&!d.eliminated&&d.finishTime===null);
    if(sim.mode!=='elimination'){
      const rival=nearby??(sim.mode==='duel'?sim.drivers[1]:undefined);
      set('race-subtext',rival?.rival?`${rival.name} · ${rival.strategy?.intent==='racing'?rival.rival.style:rival.strategy?.intent.toUpperCase()}`:this.save.settings.difficulty.toUpperCase());
    }
    if(sim.mode==='elimination')set('race-subtext',`${Math.max(0,Math.ceil(sim.nextElimination-sim.elapsed))}s TO ELIMINATION`);
  }
  ghostGap(label:string,delta:number|null){
    const gap=this.root.querySelector<HTMLOutputElement>('#ghost-gap');
    if(!gap)return;
    gap.hidden=false;
    gap.textContent=delta===null?label:`${label} · ${delta<0?'−':'+'}${Math.abs(delta).toFixed(2)}s`;
    gap.classList.toggle('ahead',delta!==null&&delta<0);
  }
  private cameraNoticeTimer=0;
  cameraView(name:string,announce=false){
    const button=this.root.querySelector<HTMLButtonElement>('.race-camera-button');
    if(button)button.title=`Camera: ${name}`;
    const output=this.root.querySelector<HTMLOutputElement>('#camera-view');
    if(!output||!announce)return;
    output.textContent=name;
    clearTimeout(this.cameraNoticeTimer);
    this.cameraNoticeTimer=window.setTimeout(()=>{output.textContent='';},1700);
  }
  results(sim:RaceSimulation,result:Result,cinematic=false,replayAvailable=false){
    this.screen='results';
    const career=result.careerRound===null?undefined:careerEvents[result.careerRound];
    const challenge=sim.challenge;
    const won=challenge?challenge.stars>0:result.position===1&&!result.eliminated;
    const medal=challenge?['—','BRONZE','SILVER','GOLD'][challenge.stars]:null;
    const title=challenge?(challenge.completed?(won?'TARGET MET.':'KEEP PUSHING.'):'TIME EXPIRED.'):
      won?'VICTORY.':result.position<=3&&!result.eliminated&&sim.mode!=='duel'?'PODIUM.':'NEXT TIME.';
    const progress=result.progress;
    const progressCard=progress&&(progress.experience||career)?`<aside class="champ-result" aria-label="Driver progression">
      <h2>${career?.name??'Driver progression'}</h2>
      <p>${career?`${progress.earnedStars} / 3 stars this run · Best ${progress.bestStars} / 3 · `:''}+${progress.experience} XP
        ${progress.tokens?` · +${progress.tokens} tokens`:''}</p>
      ${progress.messages.length?`<ul>${progress.messages.map(message=>`<li>${message}</li>`).join('')}</ul>`:''}</aside>`:'';
    const best=result.best?'<small>NEW PERSONAL BEST</small>':'';
    const resultsRows=career?career.goals.map((goal,i)=>`<div class="leaderboard-row">
      <span>${i+1}</span><div><b>${goalLabel(goal)}</b></div>
      <strong>${result.stars>i?'EARNED':'—'}</strong></div>`).join(''):challenge?challenge.medals.map((target,i)=>`<div class="leaderboard-row">
      <span>${['I','II','III'][i]}</span><div><b>${['Bronze','Silver','Gold'][i]}</b>
      <small>${target.toLocaleString()} ${challenge.unit.toLowerCase()}</small></div>
      <strong>${challenge.stars>i?'EARNED':'—'}</strong></div>`).join(''):
      sim.ordered.map((d,i)=>`<div class="leaderboard-row ${d.id===0?'you':''}">
      <span>${String(i+1).padStart(2,'0')}</span><div class="result-driver">${d.rival?rivalBadge(d.rival):''}
      <div><b>${d.name}</b><small>${d.rival?d.rival.style+' · ':''}${d.spec.maker} ${d.spec.name}</small></div></div>
      <strong>${d.eliminated?'OUT':d.finishTime!==null?formatTime(d.finishTime):`${Math.max(0,Math.floor(d.distance/(sim.track.length*sim.laps)*100))}%`}</strong></div>`).join('');
    this.root.innerHTML=`<div class="screen results-screen${cinematic?' cinematic-finish':''}">
      <header class="results-header"><span class="brand">${logo}<span>APEX<span class="brand-small">RUSH</span></span></span>
      <span>${TRACKS.find(t=>t.id===sim.track.id)!.name}${sim.track.reverse?' · REVERSE':''} <em>/</em> ${career?'CAREER':formatRules[sim.mode].label.toUpperCase()}</span></header>
      <main class="results-content"><section class="result-hero"><span class="eyebrow">Race results</span>
      <div class="result-place ${challenge?'challenge-place':''}"><b>${medal??String(result.position).padStart(2,'0')}</b><span>${title}</span></div>
      <div class="result-stars">${[0,1,2].map(i=>`<span class="${i<result.stars?'earned':''}">${icon('star',25)}</span>`).join('')}</div>
      <div class="result-stats">
        <div><span>RACE TIME</span><b>${formatTime(result.time)}</b>${challenge?'':best}</div>
        ${challenge?`<div><span>EVENT SCORE</span><b>${challenge.score.toLocaleString()}<small> ${challenge.unit}</small></b>${best}</div>`:
        `<div><span>BEST LAP</span><b>${sim.bestLap===null?'—':formatTime(sim.bestLap)}</b></div>
        <div><span>TECHNIQUE SCORE</span><b>${techniqueScore(sim.player).toLocaleString()}<small> PTS</small></b></div>`}
      </div>
      <div class="reward-card"><span class="credit-icon">C</span><div><small>RACE REWARD${result.careerBonus?' + CAREER BONUS':''}</small>
      <b>+${(result.reward+result.careerBonus).toLocaleString()}</b></div><span>TOTAL BALANCE <strong>${this.save.credits.toLocaleString()}</strong></span></div>${progressCard}
      </section><section class="leaderboard"><div class="leaderboard-title"><h2>${career?'ROUND TARGETS':challenge?'MEDAL TARGETS':'FINAL STANDINGS'}</h2>${icon('flag',20)}</div>
      ${resultsRows}</section></main>
      <div class="results-actions"><button class="secondary" data-action="garage">${icon('back')} BACK TO GARAGE</button>
      ${result.careerRound===null?'':nextRoundButton(this.save,result.careerRound)}
      <button class="secondary" data-action="photo">${icon('camera',16)} PHOTO MODE</button>
      ${replayAvailable?'<button class="secondary" data-action="watch-replay">WATCH REPLAY</button>':''}
      <button class="primary" data-action="replay"><span>RACE AGAIN</span>${icon('reset',22)}</button></div></div>`;
  }
  practiceResults(time:number){
    this.screen='results';
    this.root.innerHTML=`<section class="screen practice-results">
      <header class="results-header"><span class="brand">${logo} APEX RUSH</span><span>PIT LOOP</span></header>
      <div class="practice-result"><p>TEST DRIVE</p><h1>Lap complete</h1><output aria-label="Lap time">${formatTime(time)}</output></div>
      <div class="results-actions"><button class="secondary" data-action="garage">BACK TO GARAGE</button>
      <button class="secondary" data-action="photo">PHOTO MODE</button><button class="primary" data-action="replay">DRIVE AGAIN</button></div>
    </section>`;
  }
  pause(){this.modal(`<span class="eyebrow"><i></i> TAKE A BREATH</span><h2>PAUSED.</h2><p>The road will still be here.</p><div class="modal-buttons"><button class="primary" data-action="resume">RESUME RACE ${icon('play')}</button><button class="secondary" data-action="photo">${icon('camera')} PHOTO MODE</button><button class="secondary" data-action="restart">RESTART RACE ${icon('reset')}</button><button class="secondary" data-action="settings">SETTINGS ${icon('gear')}</button><button class="text-button" data-action="garage">QUIT TO GARAGE</button></div>`,'pause-modal');}
  settings(fromPause=false){const s=this.save.settings;this.modal(`<div class="modal-title"><div><span class="eyebrow"><i></i> MAKE IT YOURS</span><h2>SETTINGS.</h2></div><button class="icon-button" data-action="${fromPause?'pause':'close-modal'}" aria-label="Close settings">${icon('close')}</button></div><div class="setting-row"><label for="quality">GRAPHICS QUALITY<small>Lower quality improves frame rate.</small></label><select id="quality" data-setting="quality">${['low','medium','high','ultra'].map(q=>`<option ${s.quality===q?'selected':''}>${q}</option>`).join('')}</select></div><div class="setting-row"><label for="difficulty">RIVAL DIFFICULTY<small>Changes rival pace, reactions and risk in your next race.</small></label><select id="difficulty" data-setting="difficulty">${['rookie','pro','expert'].map(q=>`<option ${s.difficulty===q?'selected':''}>${q}</option>`).join('')}</select></div>${[['music','MUSIC'],['engine','ENGINE'],['effects','SOUND EFFECTS']].map(([key,label])=>`<div class="setting-row"><label for="${key}">${label}</label><input id="${key}" type="range" min="0" max="1" step=".05" value="${s[key as 'music']}" data-setting="${key}"></div>`).join('')}<div class="setting-row"><label for="autoAccelerate">AUTO ACCELERATE<small>Focus on steering, braking and boost.</small></label><input id="autoAccelerate" type="checkbox" ${s.autoAccelerate?'checked':''} data-setting="autoAccelerate"></div><div class="setting-row"><label for="adaptiveResolution">ADAPTIVE RESOLUTION<small>Adjust image sharpness when rendering falls behind.</small></label><input id="adaptiveResolution" type="checkbox" ${s.adaptiveResolution?'checked':''} data-setting="adaptiveResolution"></div><div class="setting-row"><label for="showPerformance">PERFORMANCE DISPLAY<small>Live frame rate, frame time and render resolution.</small></label><input id="showPerformance" type="checkbox" ${s.showPerformance?'checked':''} data-setting="showPerformance"></div><div class="setting-row"><label for="reducedMotion">REDUCED CAMERA MOTION<small>Steadier camera with speed blur and streaks disabled.</small></label><input id="reducedMotion" type="checkbox" ${s.reducedMotion?'checked':''} data-setting="reducedMotion"></div><button class="secondary full-width" data-action="controls">${icon('key')} VIEW CONTROLS</button><button class="text-button full-width" data-action="credits">ASSET CREDITS & LICENSES</button><p class="settings-note">Progress saves automatically in this browser.</p>`);}
  credits(){this.modal(`<div class="modal-title"><div><span class="eyebrow"><i></i> THE PEOPLE BEHIND THE DETAILS</span><h2>ASSET CREDITS.</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close credits">${icon('close')}</button></div><p><b>Car Concept</b> — model and textures by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, based on a public-domain concept by Unity Fan. Used under <a href="${publicUrl('licenses/CC-BY-4.0.txt')}" target="_blank" rel="noopener">CC BY 4.0</a>. Adapted with mesh optimization, neutral wheel pivots, new paint, identification and aero packages. No endorsement implied.</p><p><a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noopener">View the original model and credits</a></p>${PUBLIC_PREVIEW?'':`<p><b>BMW M3 community model</b> — Neubi, adapted by CryHam and APEX RUSH. <a href="${publicUrl('licenses/bmw-m3.json')}" target="_blank" rel="noopener">CC0 provenance and modifications</a>. Unofficial; no manufacturer endorsement. Performance and audio are game tuning.</p>`}<p><b>Aurel Orion R</b> — original APEX RUSH vehicle, made available under CC0. <a href="${publicUrl('licenses/orion-r.json')}" target="_blank" rel="noopener">Model credits and source</a>.</p>${PUBLIC_PREVIEW?'':`<p><b>Cavallo 575 GTC</b> — Ferrari 575 GTC–derived Speed Dreams artwork, adapted for APEX RUSH. <a href="${publicUrl('licenses/cavallo-575.json')}" target="_blank" rel="noopener">Model credits and source</a>.</p>`}<p><b>LF GT</b> — LF model and textures by MasterLife, CC BY as stated by the source. Adapted with PBR materials, wheel rig, lamps and race LOD.</p><p><b>Harbor architecture</b> — four buildings by raytrace, CC BY; adapted Calinou surface textures remain CC BY-SA 3.0. <a href="${publicUrl('licenses/imported-art.json')}" target="_blank" rel="noopener">Original credits, sources and modifications</a>. No author or manufacturer endorsement implied.</p><p><b>Engine and impact samples</b> — CryHam / Stunt Rally (engines rendered in Engine Simulator); Halleck (metal impacts and scraping), CC BY 4.0. <a href="${publicUrl('licenses/audio.json')}" target="_blank" rel="noopener">Audio credits, sources and modifications</a>. These are not manufacturer recordings.</p><p><b>Solstice GT</b> — original body, cabin, wheel rig and two mesh detail levels created for APEX RUSH. <a href="${publicUrl('licenses/solstice.json')}" target="_blank" rel="noopener">CC0 model provenance</a>. No manufacturer affiliation.</p><p><b>Venice Sunset</b> — HDR lighting from <a href="https://polyhaven.com/a/venice_sunset" target="_blank" rel="noopener">Poly Haven</a>, CC0. Rajdhani and Inter typefaces use the SIL Open Font License.</p><p><b>Ground surfaces, water normal, bark and broadleaf trees</b> — <a href="https://github.com/BabylonJS/Assets" target="_blank" rel="noopener">Babylon.js contributors / BabylonJS Assets</a>, CC BY 4.0. Adapted with tree LOD extraction, coordinate conversion, material grouping and game-specific tints.</p><p><b>Phase 5 original cars</b> — Rill, Sirocco, Ember RS, Argent C, Tempest R and Peregrine RR are CC0 APEX RUSH models. <a href="${publicUrl('licenses/phase5-road-cars.json')}" target="_blank" rel="noopener">Road car credits</a> · <a href="${publicUrl('licenses/phase5-gt-cars.json')}" target="_blank" rel="noopener">GT car credits</a>.</p><p><b>Phase 4 circuit scores</b> — four original stereo compositions for APEX RUSH under CC0. <a href="${publicUrl('licenses/circuit-scores.json')}" target="_blank" rel="noopener">Score credits and files</a>.</p><p>Game design, code, circuits, interface, aero details and additional synthesized effects were created for APEX RUSH. No Asphalt game assets are used.</p>`);}
  controls(tiltStatus:string){
    const settings=this.save.settings;
    const bindingFields=driveActions.map(action=>{
      const selected=settings.bindings[action];
      const choices=bindingCodes.filter(code=>canBind({},action,code));
      return `<div class="binding-field"><label for="bind-${action}">${actionLabels[action]}</label>
        <select id="bind-${action}" data-setting="bind-${action}">
        <option value="">Default · ${effectiveCodes({},action).map(codeLabel).join(' / ')}</option>
        ${choices.map(code=>`<option value="${code}" ${selected===code?'selected':''}>${codeLabel(code)}</option>`).join('')}
        </select></div>`;
    }).join('');
    this.modal(`<div class="modal-title"><h2>Driving controls</h2><button class="icon-button" data-action="close-modal" aria-label="Close controls">${icon('close')}</button></div>
      <div class="setting-row"><label for="steeringAssist">STEERING ASSIST</label>
      <select id="steeringAssist" data-setting="steeringAssist">${steeringPresets.map(preset=>`<option ${settings.steeringAssist===preset?'selected':''}>${preset}</option>`).join('')}</select></div>
      <div class="setting-row"><label for="steeringSensitivity">STEERING SENSITIVITY</label>
      <input id="steeringSensitivity" data-setting="steeringSensitivity" type="range" min=".65" max="1.4" step=".05" value="${settings.steeringSensitivity}"></div>
      <div class="setting-row"><label for="haptics">CONTROLLER VIBRATION</label>
      <input id="haptics" data-setting="haptics" type="checkbox" ${settings.haptics?'checked':''}></div>
      <h3>Keyboard</h3><div class="bindings-grid">${bindingFields}</div>
      <div class="control-buttons"><button class="text-button" data-action="reset-bindings">Restore defaults</button><output id="binding-status" aria-live="polite"></output></div>
      <h3>Controller and tilt</h3>
      <p>Left stick steers. RT and LT accelerate and brake. A drifts, B boosts, X recovers, Y switches view, and Menu pauses.</p>
      <div class="control-buttons"><button class="secondary" data-action="tilt-calibrate">Calibrate tilt</button><button class="text-button" data-action="tilt-off">Turn off tilt</button></div>
      <output id="tilt-status" aria-live="polite">${tiltStatus}</output>
      <h3>Race techniques</h3>
      <p>Start accelerating at the launch cue. Tap or hold drift while turning, and press boost again when TAP AGAIN appears. On a ramp jump, tap drift with left or right steering to roll.</p>`,'driving-controls-modal');
  }
  bindingChoice(action:DriveAction,value:string,message:string){
    const select=this.root.querySelector<HTMLSelectElement>(`#bind-${action}`);
    if(select)select.value=value;
    const status=this.root.querySelector('#binding-status');
    if(status)status.textContent=message;
  }
  modal(content:string,cls=''){
    const previous=document.getElementById('modal');
    const currentFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    if(!previous||(previous.classList.contains('pit-sheet')&&currentFocus&&!previous.contains(currentFocus)))this.modalReturnFocus=currentFocus;
    previous?.remove();const el=document.createElement('div');el.id='modal';el.className=`modal-overlay ${cls}`;
    el.innerHTML=`<section class="modal" role="dialog" aria-modal="${!el.classList.contains('pit-sheet')}" aria-labelledby="dialog-title">${content}</section>`;
    const title=el.querySelector('h2');if(title)title.id='dialog-title';this.root.append(el);
    el.querySelector<HTMLElement>('button,select,input')?.focus();
  }
  closeModal(){document.getElementById('modal')?.remove();if(this.modalReturnFocus?.isConnected)this.modalReturnFocus.focus();this.modalReturnFocus=null;}
  toast(message:string){document.getElementById('toast')?.remove();const el=document.createElement('div');el.id='toast';el.className='toast';el.setAttribute('role','status');el.textContent=message;this.root.append(el);setTimeout(()=>el.remove(),3200);}
}
