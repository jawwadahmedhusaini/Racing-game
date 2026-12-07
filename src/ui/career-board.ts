import {CARS,historicalCars,TRACKS,courseKey,type RaceWeather,type TrackId} from '../game/content';
import {bossOf,careerEvents,clearedEvents,eventAvailable,eventStars,goalLabel,nextCareerEvent,
  seasonAvailable,seasons,seasonStars,totalStars,trackName} from '../game/career';
import {achievements,achievementValue,careerCarUnlocked,challenges,driverColors,driverLevel,masteryLevel} from '../game/progression';
import {localRacingServices} from '../game/racing-services';
import {formatRules} from '../game/race-rules';
import {formatTime} from '../game/simulation';
import type {SaveData} from '../game/storage';
import {publicUrl} from '../game/urls';
import {icon} from './icons';

export const careerViews=['seasons','challenges','driver','records'] as const;
export type CareerView=typeof careerViews[number];
export interface BoardOptions {
  view:CareerView; season:number; track:TrackId; reverse:boolean; weather:RaceWeather; className:string;
}
const art:Record<TrackId,string>={coast:'coast-preview.jpg',city:'harbor-cover.webp',alpine:'circuits/alpine.webp',
  canyon:'circuits/canyon.webp',forest:'circuits/forest.webp',desert:'circuits/desert.webp'};
const friendly = (s:string)=>s[0].toUpperCase()+s.slice(1);
const coins=(n:number)=>n.toLocaleString();
const ribbon=(stars:number)=>`<span class="champ-stars" aria-label="${stars} of 3 stars">${[0,1,2].map(i=>
  `<span class="${i<stars?'earned':''}" aria-hidden="true">${icon('star',15)}</span>`).join('')}</span>`;

function championships(save:SaveData,options:BoardOptions){
  const {eventStars:stars}=save.progression;
  const season=seasons[options.season];
  const next=nextCareerEvent(stars);
  const accessible=seasonAvailable(options.season,stars);
  const previous=options.season-1;
  const nextSeason=seasons[options.season+1];
  const starsHere=seasonStars(options.season,stars);
  const starsShort=nextSeason&&season.events.every(event=>eventStars(event,stars))?
    Math.max(0,nextSeason.starsRequired-starsHere):0;
  return `<nav class="champ-seasons" aria-label="Seasons">${seasons.map((item,index)=>
    `<button data-action="career-season" data-value="${index}" aria-pressed="${options.season===index}">
      <span>${String(index+1).padStart(2,'0')}</span><strong>${item.name}</strong>
      <small>${seasonAvailable(index,stars)?`${seasonStars(index,stars)} / 24 stars`:'Locked'}</small></button>`).join('')}</nav>
  <section class="champ-season-head"><div><h2>${season.name}</h2><p>${season.heading}</p></div>
    ${accessible?`<span>${starsHere} / 24 stars${starsShort?` · ${starsShort} more to open ${nextSeason.name}`:''}</span>`:
      `<span>Requires all rounds and ${season.starsRequired} stars in ${seasons[previous].name}</span>`}</section>
  <div class="champ-grid">${season.events.map((event,offset)=>{
    const index=options.season*8+offset;
    const enabled=eventAvailable(index,stars);
    const boss=bossOf(event);
    const bestTime=save.progression.eventBestTimes[event.id];
    const bestStars=eventStars(event,stars);
    return `<article class="champ-event ${enabled?'':'is-locked'} ${index===next?'is-next':''}">
      <div class="champ-event-art"><img src="${publicUrl('assets/'+art[event.track])}" alt="" loading="lazy">
        <span>${trackName(event.track)}</span></div>
      <div class="champ-event-body">
        <div class="champ-event-meta"><span>${boss?'Rival showdown':formatRules[event.mode].label} · ${event.laps} ${event.laps===1?'lap':'laps'}</span>${ribbon(bestStars)}</div>
        <h3>${event.name}</h3>
        <p>${event.reverse?'Reverse':'Forward'}${event.weather==='default'?'':` · ${friendly(event.weather)}`}${boss?` · ${boss.name}`:''}</p>
        <ol class="champ-goals" aria-label="Star targets">${event.goals.map((goal,i)=>
          `<li><span aria-hidden="true">${i+1}</span>${goalLabel(goal)}</li>`).join('')}</ol>
        <button data-action="event" data-value="${index}" ${enabled?'':'disabled'}
          aria-label="${enabled?`Start ${event.name}`:`${event.name} locked`}">${!enabled?'Locked':index===next?'Start round':'Race round'}
          ${enabled?icon('arrow',16):icon('lock',15)}</button>
        <small>${bestTime?`Best time ${formatTime(bestTime)}`:bestStars?'First clear completed':`${coins(event.reward)} C first clear`}</small>
      </div>
    </article>`;
  }).join('')}</div>`;
}
function challengeCards(save:SaveData){
  const progress=save.progression;
  const nextDay=new Date((progress.day.key+1)*86_400_000).toISOString().slice(0,10);
  return `<section class="champ-season-head"><div><h2>Challenges</h2><p>Rewards apply when you finish a scored race.</p></div>
    <span>${progress.streak} day streak · Daily reset ${nextDay} 00:00 UTC</span></section>
  <div class="champ-two">${(['day','week'] as const).map(period=>`<section class="champ-panel"><h3>${period==='day'?'Daily':'Weekly'}</h3>
    ${challenges(progress,period).map(goal=>`<div class="champ-progress-row"><div><strong>${goal.name}</strong>
      <span>${goal.completed?'Reward earned':`+${goal.tokens} tokens`}</span></div>
      <progress max="${goal.target}" value="${goal.value}" aria-label="${goal.name}"></progress>
      <small>${coins(goal.value)} / ${coins(goal.target)}</small></div>`).join('')}</section>`).join('')}</div>`;
}
function driverPage(save:SaveData){
  const progress=save.progression;
  const level=driverLevel(progress.experience);
  const picked=CARS.find(car=>car.id===save.selected)!;
  return `<section class="champ-season-head"><div><h2>Driver profile</h2><p>Race finishes earn driver XP and vehicle mastery.</p></div>
    <button class="secondary champ-export" data-action="export-progress">Export progress</button></section>
    <dl class="champ-stats">
      <div><dt>Race entries</dt><dd>${coins(save.races)}</dd></div><div><dt>Scored finishes</dt><dd>${coins(progress.totals.finishes)}</dd></div>
      <div><dt>Podiums</dt><dd>${coins(progress.totals.podiums)}</dd></div><div><dt>Takedowns</dt><dd>${coins(progress.totals.takedowns)}</dd></div>
      <div><dt>Clean finishes</dt><dd>${coins(progress.totals.clean)}</dd></div><div><dt>Career clears</dt><dd>${clearedEvents(progress.eventStars)} / 40</dd></div>
    </dl>
    <div class="champ-two">
      <section class="champ-panel"><h3>Driver experience</h3><div class="champ-progress-row">
        <div><strong>${coins(progress.experience)} XP</strong><span>Next level ${coins(level.next)} XP</span></div>
        <progress max="${level.next-level.floor}" value="${progress.experience-level.floor}" aria-label="Driver level progress"></progress></div>
        <h3>Car mastery</h3><ul class="champ-mastery">${historicalCars.filter(car=>car.id===picked.id||progress.mastery[car.id])
          .sort((a,b)=>(progress.mastery[b.id]??0)-(progress.mastery[a.id]??0)).map(car=>
            `<li><span>${car.name}</span><strong>Level ${masteryLevel(progress.mastery[car.id]??0)}</strong></li>`).join('')}</ul>
      </section>
      <section class="champ-panel"><h3>Career cars</h3>${CARS.filter(car=>car.careerUnlock).map(car=>
        `<div class="champ-collect"><strong>${car.name}</strong><p>${careerCarUnlocked(car,progress)?'Available in Garage':
          `Clear ${car.careerUnlock!.events} rounds and earn ${car.careerUnlock!.stars} stars`}</p></div>`).join('')}
        <h3>Driver colors</h3><p>Tokens buy profile colors.</p><div class="champ-colors">${driverColors.map(color=>
          `<button data-action="driver-color" data-value="${color.id}" aria-pressed="${progress.color===color.id}"
            ${!progress.colors.includes(color.id)&&progress.tokens<color.cost?'disabled':''}>
            <i style="--swatch:${color.tone}" aria-hidden="true"></i><strong>${color.name}</strong>
            <small>${progress.color===color.id?'Equipped':progress.colors.includes(color.id)?'Owned':`${color.cost} tokens`}</small>
          </button>`).join('')}</div>
      </section>
    </div>
    <section class="champ-panel champ-achievements"><h3>Milestones</h3><div>${achievements.map(item=>{
      const value=Math.min(item.target,achievementValue(progress,item.metric));
      return `<article><strong>${item.name}</strong><p>${item.detail}</p><small>${progress.achievements.includes(item.id)?
        'Earned':`${coins(value)} / ${coins(item.target)} · ${item.tokens} tokens`}</small></article>`;
    }).join('')}</div></section>`;
}
function recordsPage(save:SaveData,options:BoardOptions){
  const course=courseKey(options.track,options.reverse,options.weather);
  const laps=localRacingServices(save).leaderboard({course,className:options.className});
  const archive=Object.entries(save.bestTimes).flatMap(([key,time])=>{
    const match=/^(.+?)(?:-v(\d+))?-(time|quick|career|elimination|sprint|duel)$/.exec(key);
    if(!match||match[1]!==course)return [];
    const mode=match[3] as keyof typeof formatRules;
    return [{label:formatRules[mode].label,version:match[2]??'1',time}];
  });
  return `<section class="champ-season-head"><div><h2>Local lap records</h2><p>Fastest laps by car from completed races in this browser.</p></div></section>
    <section class="champ-panel">
      <div class="champ-record-controls">
        <div><label for="champ-track">Circuit</label><select id="champ-track" data-setting="record-track">${TRACKS.map(track=>
          `<option value="${track.id}" ${options.track===track.id?'selected':''}>${track.name}</option>`).join('')}</select></div>
        <div><label for="champ-class">Class</label><select id="champ-class" data-setting="record-class">${['all','D','C','B','A','S'].map(value=>
          `<option value="${value}" ${options.className===value?'selected':''}>${value==='all'?'All classes':value}</option>`).join('')}</select></div>
        <div><label for="champ-direction">Direction</label><select id="champ-direction" data-setting="record-direction">
          <option value="forward">Forward</option><option value="reverse" ${options.reverse?'selected':''}>Reverse</option></select></div>
        <div><label for="champ-weather">Weather</label><select id="champ-weather" data-setting="record-weather">${['default','day','dusk','night','rain'].map(value=>
          `<option value="${value}" ${options.weather===value?'selected':''}>${friendly(value)}</option>`).join('')}</select></div>
      </div>
      ${laps.length?`<table class="champ-table"><caption>${trackName(options.track)} lap times</caption>
        <thead><tr><th scope="col">Rank</th><th scope="col">Car</th><th scope="col">Class</th><th scope="col">Time</th></tr></thead>
        <tbody>${laps.map((lap,index)=>{
          const car=historicalCars.find(entry=>entry.id===lap.car)!;
          return `<tr><td>${index+1}</td><th scope="row">${car.name}</th><td>${car.class}</td><td>${formatTime(lap.millis/1000)}</td></tr>`;
        }).join('')}</tbody></table>`:'<p>No recorded laps for these filters.</p>'}
    </section>
    ${archive.length&&options.className==='all'?`<section class="champ-panel champ-achievements"><h3>Race records</h3>
      <p>Times saved for this route by format and handling version.</p><ul class="champ-mastery">${archive.map(record=>
      `<li><span>${record.label} · v${record.version}</span><strong>${formatTime(record.time)}</strong></li>`).join('')}</ul></section>`:''}`;
}

export function careerBoard(save:SaveData,options:BoardOptions){
  const progress=save.progression;
  const color=driverColors.find(entry=>entry.id===progress.color)??driverColors[0];
  const content=options.view==='seasons'?championships(save,options):options.view==='challenges'?challengeCards(save):
    options.view==='driver'?driverPage(save):recordsPage(save,options);
  return `<main class="champ-layout" style="--champ-accent:${color.tone}">
    <header class="champ-header"><h1>Career</h1><dl>
      <div><dt>Driver level</dt><dd>${driverLevel(progress.experience).level}</dd></div>
      <div><dt>Career stars</dt><dd>${totalStars(progress.eventStars)}<small> / 120</small></dd></div>
      <div><dt>Tokens</dt><dd>${coins(progress.tokens)}</dd></div>
    </dl></header>
    <nav class="champ-tabs" aria-label="Career views">${careerViews.map(view=>
      `<button data-action="career-view" data-value="${view}" aria-pressed="${view===options.view}">${friendly(view)}</button>`).join('')}</nav>
    ${content}</main>`;
}

export function nextRoundButton(save:SaveData,current:number){
  const next=nextCareerEvent(save.progression.eventStars);
  if(next<0||current===next)return '<button class="secondary" data-action="career">BACK TO CAREER</button>';
  const event=careerEvents[next];
  return `<button class="secondary" data-action="event" data-value="${next}" title="${event.name}">NEXT ROUND ${icon('arrow',16)}</button>
    <button class="secondary" data-action="career">CAREER</button>`;
}
