import {actionLabels,bindingCodes,canBind,codeLabel,driveActions,effectiveCodes,steeringPresets,type DriveAction} from '../game/drive-controls';
import {launchWindow,perfectNitroReady,perfectWindow,techniqueScore} from '../game/handling';
import {groundSpeed} from '../game/contact';
import {CARS,PAINTS,TRACKS,EVENTS,OPEN_GARAGE,HARBOR_SPRINT,canRaceModeOnTrack,raceFormats,raceLapCount,raceWeather,type RaceMode,type TrackId,type RaceWeather} from '../game/content';
import {formatTime,type RaceSimulation} from '../game/simulation';
import {canDriveCar,type SaveData} from '../game/storage';
import {Track} from '../game/track';
import {icon,logo} from './icons';
import {publicUrl} from '../game/urls';
import {formatRules} from '../game/race-rules';
import {rivalLineup,type Rival} from '../game/rivals';
import {ghostChoices} from '../game/ghost';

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
export interface Result {position:number;reward:number;careerBonus:number;stars:number;time:number;best:boolean;eliminated:boolean;}
export class UI {
  root:HTMLElement;save:SaveData;screen:Screen='garage';viewed=0;selectedTrack:TrackId='coast';reverse=false;weather:RaceWeather='default';mode:RaceMode='quick';careerIndex=0;
  onAction:(action:string,value:string)=>void=()=>{};
  stage:HTMLElement|null=null;
  private modalReturnFocus:HTMLElement|null=null;
  constructor(root:HTMLElement,save:SaveData){this.root=root;this.save=save;root.addEventListener('click',e=>{const target=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');if(target&&!target.disabled)this.onAction(target.dataset.action!,target.dataset.value??'');});root.addEventListener('change',e=>{const el=e.target as HTMLInputElement;if(el.dataset.setting)this.onAction('setting',`${el.dataset.setting}:${el.type==='checkbox'?el.checked:el.value}`);});}
  header(active:string){return `<header class="topbar"><a href="./" class="brand" aria-label="Apex Rush home">${logo}<span>APEX<span class="brand-small">RUSH</span></span></a><nav aria-label="Main navigation">${[['garage','GARAGE'],['race-select','RACE'],['career','CAREER']].map(([s,n])=>`<button data-action="${s}" class="nav-item ${active===s?'active':''}">${n}${active===s?'<i></i>':''}</button>`).join('')}</nav><div class="top-actions"><span class="credits"><span class="credit-icon">C</span><b data-credits>${this.save.credits.toLocaleString()}</b><span class="currency-label">CREDITS</span></span><button class="icon-button" data-action="settings" aria-label="Settings">${icon('gear')}</button></div></header>`;}
  footer(){return `<footer class="footer"><a href="./">APEX RUSH</a><button data-action="controls">${icon('key',15)} CONTROLS</button></footer>`;}
  garage(index=this.viewed){
    const wasGarage=this.screen==='garage';
    const pickerOpen=document.getElementById('modal')?.classList.contains('pit-vehicles');
    const focused=wasGarage&&document.activeElement instanceof HTMLButtonElement
      ?document.activeElement.dataset.action:null;
    if(pickerOpen)this.closeModal();
    this.screen='garage';this.viewed=index;
    const car=CARS[index],available=canDriveCar(this.save,car.id,OPEN_GARAGE);
    this.root.innerHTML=`<div class="screen garage-screen pit-garage">${this.header('garage')}
      <main class="pit-stage" aria-label="3D vehicle preview">
        <div class="pit-orbit" role="group" aria-label="Rotate car">
          <button data-action="orbit" data-value="-1" aria-label="Rotate car left">${icon('back',18)}</button>
          <button data-action="orbit" data-value="1" aria-label="Rotate car right">${icon('arrow',18)}</button>
        </div>
        <div class="pit-console">
          <div class="pit-identity">
            <p>${car.maker}${car.id==='cavallo-575'?' · Ferrari-derived':''}</p>
            <h1 aria-label="${car.maker} ${car.name}">${car.name}</h1>
          </div>
          <div class="pit-actions">
            <button class="pit-primary" data-action="${available?'featured-race':'buy'}" data-value="${car.id}">
              <span>${available?'Race Neon Harbor sprint':`Unlock · ${car.price.toLocaleString()} C`}</span>${icon(available?'arrow':'lock',20)}
            </button>
            <button class="pit-secondary" data-action="vehicles" aria-haspopup="dialog">Vehicles</button>
            <button class="pit-secondary" data-action="tune" aria-haspopup="dialog">Tune</button>
          </div>
        </div>
      </main></div>`;
    this.stage=this.root.querySelector('.pit-stage');
    if(pickerOpen||focused==='vehicles'||focused==='tune'){
      this.root.querySelector<HTMLButtonElement>(`[data-action="${pickerOpen?'vehicles':focused}"]`)?.focus({preventScroll:true});
    }
  }
  vehicles(){
    this.modal(`<div class="pit-sheet-heading"><div><h2>Vehicles</h2>
        <p>${OPEN_GARAGE?'All cars available':`${this.save.owned.length} / ${CARS.length} owned`}</p></div>
        <button class="pit-sheet-close" data-action="close-modal" aria-label="Close vehicles">${icon('close',20)}</button></div>
      <div class="pit-roster">${CARS.map((car,index)=>`<button class="pit-car" data-action="car" data-value="${index}"
        aria-label="View ${car.id==='bmw-m3'?'BMW ':''}${car.name}" aria-pressed="${index===this.viewed}">
        <img src="${publicUrl('assets/garage/'+car.id+'.webp')}" alt="" width="150" height="64">
        <span><small>${car.maker}</small><strong>${car.name}</strong></span>
        ${canDriveCar(this.save,car.id,OPEN_GARAGE)?'':icon('lock',13)}
      </button>`).join('')}</div>`,'pit-sheet pit-vehicles');
  }
  tune(){
    const car=CARS[this.viewed],level=this.save.upgrades[car.id]??0;
    const paint=this.save.paints[car.id]??car.color;
    const finishes=['Solar orange','Glacier blue','Acid yellow','Arctic white','Ultraviolet','Midnight'];
    const finish=finishes[PAINTS.indexOf(paint)]??({'cavallo-575':'Rosso','orion-r':'Champagne metallic','bmw-m3':'Silver blue','lf-gt':'Corsa red',solstice:'Lagoon teal'}[car.id])??paint;
    const stats=[['Top speed',Math.round(car.topSpeed*(1+level*.024)),'km/h'],
      ['Acceleration',car.acceleration+level*2,'/ 100'],['Handling',car.handling,'/ 100'],['Nitro',car.nitro,'/ 100']];
    const old=document.getElementById('modal');
    const focused=old?.classList.contains('pit-tune')&&old.contains(document.activeElement)&&document.activeElement instanceof HTMLButtonElement
      ?{action:document.activeElement.dataset.action,value:document.activeElement.dataset.value}:null;
    this.modal(`<div class="pit-sheet-heading"><div><h2>Tune</h2><p>${car.maker} ${car.name}</p></div>
        <button class="pit-sheet-close" data-action="close-modal" aria-label="Close tuning">${icon('close',20)}</button></div>
      <dl class="pit-stats">${stats.map(([label,value,unit])=>`<div><dt>${label}</dt><dd>${value} <small>${unit}</small></dd></div>`).join('')}</dl>
      <div class="pit-finish"><span>Paint</span><span>${finish}</span></div>
      <div class="pit-paints" role="group" aria-label="Paint color">${PAINTS.map((color,i)=>`<button data-action="paint" data-value="${color}" aria-label="Paint ${['orange','blue','yellow','white','purple','black'][i]}" aria-pressed="${color===paint}" style="--paint:${color}"></button>`).join('')}</div>
      <div class="pit-tools">
        <button data-action="rev" aria-label="Rev selected car">${icon('sound',17)} Hear engine</button>
        <button data-action="upgrade" ${level>=3||!canDriveCar(this.save,car.id,OPEN_GARAGE)?'disabled':''}>
          ${level===3?'Maxed':`Upgrade · ${((level+1)*1800).toLocaleString()} C`}<small>STAGE ${level} / 3</small>
        </button>
      </div>`,'pit-sheet pit-tune');
    if(focused){
      const next=[...document.querySelectorAll<HTMLButtonElement>('#modal button')].find(button=>
        !button.disabled&&button.dataset.action===focused.action&&button.dataset.value===focused.value);
      next?.focus({preventScroll:true});
    }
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
  career(){this.screen='career';this.root.innerHTML=`<div class="screen career-screen">${this.header('career')}<main class="career-content"><div class="section-heading"><div><span class="eyebrow"><i></i> THE ROAD TO LEGEND</span><h1>MAKE YOUR <em>MARK.</em></h1><p>Four events. Two worlds. A reputation to build.</p></div><div class="career-summary">${icon('star',28)}<b>${this.save.stars}</b><span>CAREER STARS</span></div></div><div class="career-grid">${EVENTS.map((e,i)=>`<button data-action="event" data-value="${i}" class="event-card ${i<=this.save.career?'available':'locked'}" ${i>this.save.career?'disabled':''}><span class="event-number">0${i+1}</span><div class="event-status">${i<this.save.career?`${icon('check',18)} COMPLETED`:i===this.save.career?'UP NEXT':`${icon('lock',16)} LOCKED`}</div><small>${e.track==='coast'?'COSTA AURELIA':'NEON HARBOR'}</small><h2>${e.name}</h2><p>${e.text}</p><div class="event-reward"><span>+${e.reward.toLocaleString()} C</span>${icon(i>this.save.career?'lock':'arrow')}</div></button>`).join('')}</div><div class="career-note">${icon('trophy',22)}<div><b>${this.save.career>=4?'A LEGEND IN THE MAKING':'EVERY FINISH TAKES YOU FURTHER'}</b><p>${this.save.career>=4?'All chapters complete. Replay events, unlock your collection, and chase your best times.':'Complete an event’s goal to unlock the next chapter. Career bonuses are awarded once.'}</p></div><span>${this.save.races} RACES <em>/</em> ${this.save.wins} WINS</span></div></main>${this.footer()}</div>`;}
  preparing(track:TrackId,mode:RaceMode,target?:number,reverse=false,weather:RaceWeather='default'){
    this.screen='preparing';
    const circuit=TRACKS.find(item=>item.id===track)!;
    const map=routeMap(track,reverse);
    const objective=mode==='career'?`Finish in the top ${target}`:formatRules[mode].objective;
    const lineup=mode==='duel'?rivalLineup(mode,track,this.save.races):[];
    const art=circuitPhotos[track];
    this.root.innerHTML=`<section class="race-loading race-briefing" aria-label="Preparing race" aria-busy="true">
      <div class="race-loading-art" style="background-image:url('${publicUrl('assets/'+art)}')"></div>
      <header class="briefing-header"><span class="brand">${logo} APEX RUSH</span>
        <button class="secondary" data-action="cancel-load">${icon('close',16)} Cancel</button></header>
      <div class="briefing-body"><div><p>${circuit.region}</p><h1>${mode==='quick'||mode==='career'?circuit.name:formatRules[mode].name}</h1><p>${raceLapCount(mode)===1?'One lap':'Two laps'} · ${reverse?'Reverse':'Forward'}${weather==='default'?'':` · ${weatherLabel[weather]}`} · ${objective}</p>
        ${lineup.map(r=>`<div class="briefing-rival">${rivalBadge(r)} <strong>${r.name}</strong> <span>${r.style}</span></div>`).join('')}</div>
        <svg viewBox="0 0 180 180" aria-label="Circuit map" role="img"><path d="${map.path}"/>${branchTrace(map.shortcut)}</svg></div>
      <div class="briefing-status"><p id="race-load-stage" role="status">Preparing the circuit…</p>
        <progress id="race-load-progress" max="100" value="0" aria-label="Race preparation"></progress></div></section>`;
    this.root.querySelector('button')?.focus({preventScroll:true});
  }
  loadProgress(label:string,percent:number){const stage=document.getElementById('race-load-stage'),bar=document.getElementById('race-load-progress') as HTMLProgressElement|null;if(stage)stage.textContent=label;if(bar)bar.value=percent;}
  private bindingLabel(action:DriveAction){return effectiveCodes(this.save.settings.bindings,action).map(codeLabel).join(' / ');}
  hud(sim:RaceSimulation){this.screen='racing';const map=sim.track.mapPath(180);this.root.innerHTML=`<div class="race-ui${sim.drivers.length===1?' race-solo':''}"><div class="race-top"><div class="position-box"><span>POSITION</span><div><strong id="position">1</strong><em>/ ${sim.drivers.length}</em></div></div><div class="race-progress"><div><span id="lap">LAP 1 / ${sim.laps}</span><span id="race-percent">0%</span></div><div class="progress-track"><i id="race-bar"></i></div><small>${TRACKS.find(t=>t.id===sim.track.id)!.name}${sim.track.reverse?' · REVERSE':''}</small><div class="race-objective" id="race-objective" hidden></div><output class="race-ghost-gap" id="ghost-gap" hidden></output></div><div class="timer-box"><span>RACE TIME</span><b id="timer">0:00.00</b><button class="icon-button" data-action="pause" aria-label="Pause race">${icon('pause')}</button><button class="icon-button race-camera-button" data-action="camera" aria-label="Change camera">${icon('camera')}</button><output id="camera-view" class="camera-view" aria-live="polite"></output></div></div><div class="race-notice" id="race-notice" aria-live="polite"></div><div class="countdown" id="countdown"></div><div id="launch-hint" class="launch-hint" hidden></div><div class="minimap-wrap"><svg viewBox="0 0 180 180" id="minimap" aria-label="Race minimap"><path d="${map.path}" class="map-outline"/><path d="${map.path}" class="map-line"/>${branchTrace(map.shortcut)}${sim.drivers.map(d=>`<circle id="map-${d.id}" r="${d.id===0?4.5:3}" class="${d.id===0?'map-player':'map-ai'}"/>`).join('')}</svg><span id="elimination-timer">${formatRules[sim.mode].label.toUpperCase()}</span><small id="race-subtext">${this.save.settings.difficulty.toUpperCase()}</small></div><div class="speedometer"><div class="speed-numbers"><span id="gear">N</span><b id="speed">000</b><span>KM/H</span></div><div class="speed-ticks">${Array.from({length:22},(_,i)=>`<i style="--i:${i}"></i>`).join('')}</div><div class="nitro-label"><span>${icon('bolt',14)} NITRO</span><b id="nitro-label">65%</b></div><div class="nitro-track"><i id="nitro-bar"></i><span></span><b id="nitro-timing" aria-hidden="true" hidden></b></div><small id="boost-hint">DRIFT TO CHARGE</small><div id="drift-meter" class="drift-meter" hidden><b id="drift-score"></b><progress id="drift-quality" max="1" value="0" aria-label="Drift quality"></progress></div></div><div class="race-bottom-center"><span><kbd>${this.bindingLabel('brake')}</kbd> BRAKE / REVERSE</span><span><kbd>${this.bindingLabel('camera')}</kbd> CAMERA</span><span><kbd>${this.bindingLabel('recover')}</kbd> RECOVER</span></div><div class="touch-controls"><div class="touch-steer"><button class="touch-recover" data-action="recover" aria-label="Recover car">RECOVER</button><button data-hold="left" aria-label="Steer left">${icon('back',28)}</button><button data-hold="right" aria-label="Steer right">${icon('arrow',28)}</button></div><div class="touch-pedals"><button data-hold="brake" aria-label="Brake and reverse">BRAKE<br>REV</button><button data-hold="drift" aria-label="Drift">DRIFT</button><button data-hold="throttle" class="touch-go" aria-label="Accelerate">GO</button><button data-hold="nitro" class="touch-nitro" aria-label="Nitro">${icon('bolt',22)}</button></div></div></div>`;}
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
    if(challenge){
      objective.hidden=false;
      const goal=challenge.medals.find(target=>challenge.score<target);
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
  results(sim:RaceSimulation,result:Result,cinematic=false){
    this.screen='results';
    const challenge=sim.challenge;
    const won=challenge?challenge.stars>0:result.position===1&&!result.eliminated;
    const medal=challenge?['—','BRONZE','SILVER','GOLD'][challenge.stars]:null;
    const title=challenge?(challenge.completed?(won?'TARGET MET.':'KEEP PUSHING.'):'TIME EXPIRED.'):
      won?'VICTORY.':result.position<=3&&!result.eliminated&&sim.mode!=='duel'?'PODIUM.':'NEXT TIME.';
    const best=result.best?'<small>NEW PERSONAL BEST</small>':'';
    const resultsRows=challenge?challenge.medals.map((target,i)=>`<div class="leaderboard-row">
      <span>${['I','II','III'][i]}</span><div><b>${['Bronze','Silver','Gold'][i]}</b>
      <small>${target.toLocaleString()} ${challenge.unit.toLowerCase()}</small></div>
      <strong>${challenge.stars>i?'EARNED':'—'}</strong></div>`).join(''):
      sim.ordered.map((d,i)=>`<div class="leaderboard-row ${d.id===0?'you':''}">
      <span>${String(i+1).padStart(2,'0')}</span><div class="result-driver">${d.rival?rivalBadge(d.rival):''}
      <div><b>${d.name}</b><small>${d.rival?d.rival.style+' · ':''}${d.spec.maker} ${d.spec.name}</small></div></div>
      <strong>${d.eliminated?'OUT':d.finishTime!==null?formatTime(d.finishTime):`${Math.max(0,Math.floor(d.distance/(sim.track.length*sim.laps)*100))}%`}</strong></div>`).join('');
    this.root.innerHTML=`<div class="screen results-screen${cinematic?' cinematic-finish':''}">
      <header class="results-header"><span class="brand">${logo}<span>APEX<span class="brand-small">RUSH</span></span></span>
      <span>${TRACKS.find(t=>t.id===sim.track.id)!.name}${sim.track.reverse?' · REVERSE':''} <em>/</em> ${formatRules[sim.mode].label.toUpperCase()}</span></header>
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
      <b>+${(result.reward+result.careerBonus).toLocaleString()}</b></div><span>TOTAL BALANCE <strong>${this.save.credits.toLocaleString()}</strong></span></div>
      </section><section class="leaderboard"><div class="leaderboard-title"><h2>${challenge?'MEDAL TARGETS':'FINAL STANDINGS'}</h2>${icon('flag',20)}</div>
      ${resultsRows}</section></main>
      <div class="results-actions"><button class="secondary" data-action="garage">${icon('back')} BACK TO GARAGE</button>
      ${sim.mode==='career'&&this.save.career<EVENTS.length?`<button class="secondary" data-action="event" data-value="${this.save.career}">${this.save.career>0?'NEXT EVENT':'TRY CAREER AGAIN'} ${icon('arrow',16)}</button>`:''}
      <button class="primary" data-action="replay"><span>RACE AGAIN</span>${icon('reset',22)}</button></div></div>`;
  }
  pause(){this.modal(`<span class="eyebrow"><i></i> TAKE A BREATH</span><h2>PAUSED.</h2><p>The road will still be here.</p><div class="modal-buttons"><button class="primary" data-action="resume">RESUME RACE ${icon('play')}</button><button class="secondary" data-action="restart">RESTART RACE ${icon('reset')}</button><button class="secondary" data-action="settings">SETTINGS ${icon('gear')}</button><button class="text-button" data-action="garage">QUIT TO GARAGE</button></div>`,'pause-modal');}
  settings(fromPause=false){const s=this.save.settings;this.modal(`<div class="modal-title"><div><span class="eyebrow"><i></i> MAKE IT YOURS</span><h2>SETTINGS.</h2></div><button class="icon-button" data-action="${fromPause?'pause':'close-modal'}" aria-label="Close settings">${icon('close')}</button></div><div class="setting-row"><label for="quality">GRAPHICS QUALITY<small>Lower quality improves frame rate.</small></label><select id="quality" data-setting="quality">${['low','medium','high','ultra'].map(q=>`<option ${s.quality===q?'selected':''}>${q}</option>`).join('')}</select></div><div class="setting-row"><label for="difficulty">RIVAL DIFFICULTY<small>Changes rival pace, reactions and risk in your next race.</small></label><select id="difficulty" data-setting="difficulty">${['rookie','pro','expert'].map(q=>`<option ${s.difficulty===q?'selected':''}>${q}</option>`).join('')}</select></div>${[['music','MUSIC'],['engine','ENGINE'],['effects','SOUND EFFECTS']].map(([key,label])=>`<div class="setting-row"><label for="${key}">${label}</label><input id="${key}" type="range" min="0" max="1" step=".05" value="${s[key as 'music']}" data-setting="${key}"></div>`).join('')}<div class="setting-row"><label for="autoAccelerate">AUTO ACCELERATE<small>Focus on steering, braking and boost.</small></label><input id="autoAccelerate" type="checkbox" ${s.autoAccelerate?'checked':''} data-setting="autoAccelerate"></div><div class="setting-row"><label for="adaptiveResolution">ADAPTIVE RESOLUTION<small>Adjust image sharpness when rendering falls behind.</small></label><input id="adaptiveResolution" type="checkbox" ${s.adaptiveResolution?'checked':''} data-setting="adaptiveResolution"></div><div class="setting-row"><label for="showPerformance">PERFORMANCE DISPLAY<small>Live frame rate, frame time and render resolution.</small></label><input id="showPerformance" type="checkbox" ${s.showPerformance?'checked':''} data-setting="showPerformance"></div><div class="setting-row"><label for="reducedMotion">REDUCED CAMERA MOTION<small>Steadier camera with speed blur and streaks disabled.</small></label><input id="reducedMotion" type="checkbox" ${s.reducedMotion?'checked':''} data-setting="reducedMotion"></div><button class="secondary full-width" data-action="controls">${icon('key')} VIEW CONTROLS</button><button class="text-button full-width" data-action="credits">ASSET CREDITS & LICENSES</button><p class="settings-note">Progress saves automatically in this browser.</p>`);}
  credits(){this.modal(`<div class="modal-title"><div><span class="eyebrow"><i></i> THE PEOPLE BEHIND THE DETAILS</span><h2>ASSET CREDITS.</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close credits">${icon('close')}</button></div><p><b>Car Concept</b> — model and textures by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, based on a public-domain concept by Unity Fan. Used under <a href="${publicUrl('licenses/CC-BY-4.0.txt')}" target="_blank" rel="noopener">CC BY 4.0</a>. Adapted with mesh optimization, neutral wheel pivots, new paint, identification and aero packages. No endorsement implied.</p><p><a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noopener">View the original model and credits</a></p><p><b>BMW M3 community model</b> — Neubi, adapted by CryHam and APEX RUSH. <a href="${publicUrl('licenses/bmw-m3.json')}" target="_blank" rel="noopener">CC0 provenance and modifications</a>. Unofficial; no manufacturer endorsement. Performance and audio are game tuning.</p><p><b>Aurel Orion R</b> — original APEX RUSH vehicle, made available under CC0. <a href="${publicUrl('licenses/orion-r.json')}" target="_blank" rel="noopener">Model credits and source</a>.</p><p><b>Cavallo 575 GTC</b> — Ferrari 575 GTC–derived Speed Dreams artwork, adapted for APEX RUSH. <a href="${publicUrl('licenses/cavallo-575.json')}" target="_blank" rel="noopener">Model credits and source</a>.</p><p><b>LF GT</b> — LF model and textures by MasterLife, CC BY as stated by the source. Adapted with PBR materials, wheel rig, lamps and race LOD.</p><p><b>Harbor architecture</b> — four buildings by raytrace, CC BY; adapted Calinou surface textures remain CC BY-SA 3.0. <a href="${publicUrl('licenses/imported-art.json')}" target="_blank" rel="noopener">Original credits, sources and modifications</a>. No author or manufacturer endorsement implied.</p><p><b>Engine and impact samples</b> — CryHam / Stunt Rally (engines rendered in Engine Simulator); Halleck (metal impacts and scraping), CC BY 4.0. <a href="${publicUrl('licenses/audio.json')}" target="_blank" rel="noopener">Audio credits, sources and modifications</a>. These are not manufacturer recordings.</p><p><b>Solstice GT</b> — original body, cabin, wheel rig and two mesh detail levels created for APEX RUSH. <a href="${publicUrl('licenses/solstice.json')}" target="_blank" rel="noopener">CC0 model provenance</a>. No manufacturer affiliation.</p><p><b>Venice Sunset</b> — HDR lighting from <a href="https://polyhaven.com/a/venice_sunset" target="_blank" rel="noopener">Poly Haven</a>, CC0. Rajdhani and Inter typefaces use the SIL Open Font License.</p><p><b>Ground surfaces, water normal, bark and broadleaf trees</b> — <a href="https://github.com/BabylonJS/Assets" target="_blank" rel="noopener">Babylon.js contributors / BabylonJS Assets</a>, CC BY 4.0. Adapted with tree LOD extraction, coordinate conversion, material grouping and game-specific tints.</p><p><b>Phase 4 circuit scores</b> — four original stereo compositions for APEX RUSH under CC0. <a href="${publicUrl('licenses/circuit-scores.json')}" target="_blank" rel="noopener">Score credits and files</a>.</p><p>Game design, code, circuits, interface, aero details and additional synthesized effects were created for APEX RUSH. No Asphalt game assets are used.</p>`);}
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
    if(!previous)this.modalReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    previous?.remove();const el=document.createElement('div');el.id='modal';el.className=`modal-overlay ${cls}`;
    el.innerHTML=`<section class="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title">${content}</section>`;
    const title=el.querySelector('h2');if(title)title.id='dialog-title';this.root.append(el);
    if(el.classList.contains('pit-sheet')){const garage=this.root.querySelector<HTMLElement>('.pit-garage');if(garage)garage.inert=true;}el.querySelector<HTMLElement>('button,select,input')?.focus();
  }
  closeModal(){document.getElementById('modal')?.remove();const garage=this.root.querySelector<HTMLElement>('.pit-garage');if(garage)garage.inert=false;if(this.modalReturnFocus?.isConnected)this.modalReturnFocus.focus();this.modalReturnFocus=null;}
  toast(message:string){document.getElementById('toast')?.remove();const el=document.createElement('div');el.id='toast';el.className='toast';el.setAttribute('role','status');el.textContent=message;this.root.append(el);setTimeout(()=>el.remove(),3200);}
}
