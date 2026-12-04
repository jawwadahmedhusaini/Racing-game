import {authoredLayouts,Track,type AuthoredLayout} from '../game/track';
import {TRACKS,type TrackId} from '../game/content';

function readLayout(text:string):AuthoredLayout {
  const value=JSON.parse(text) as Partial<AuthoredLayout>|null;
  const number=(input:unknown,min:number,max:number)=>typeof input==='number'&&Number.isFinite(input)&&input>=min&&input<=max;
  if(!value||!Array.isArray(value.points)||value.points.length<6||value.points.length>64||
    !value.points.every(p=>Array.isArray(p)&&p.length===3&&p.every(v=>number(v,-2000,2000)))||!number(value.tension,.25,.8)){
    throw new Error('Enter 6–64 control points. Each point needs three coordinates between −2000 and 2000 m. Tension must be 0.25–0.8.');
  }
  if(value.points.some((point,i)=>{
    const next=value.points![(i+1)%value.points!.length];
    return Math.hypot(point[0]-next[0],point[2]-next[2])<20;
  }))throw new Error('Separate consecutive control points by at least 20 m.');
  if(!Array.isArray(value.setPieces)||value.setPieces.length!==3||value.setPieces.some(f=>!number(f,.05,.95))||new Set(value.setPieces).size!==3){
    throw new Error('Enter three different landmark positions between 0.05 and 0.95 of the lap.');
  }
  const fractionValid=(f:unknown)=>number(f,.02,.98);
  const featureValid=(item:AuthoredLayout['ramps'][number]|AuthoredLayout['boostPads'][number])=>
    item&&fractionValid(item.fraction)&&number(item.length,5,35)&&number(item.left,-8,8)&&number(item.right,-8,8)&&item.right-item.left>=2;
  if(!Array.isArray(value.ramps)||value.ramps.length>6||value.ramps.some(ramp=>!featureValid(ramp)||!number(ramp.rise,.6,2.3))||
     !Array.isArray(value.boostPads)||value.boostPads.length>6||value.boostPads.some(pad=>!featureValid(pad)||!number(pad.charge,5,35))){
    throw new Error('Enter up to six ramps and six pads, with valid positions, widths, lengths and rewards.');
  }
  const fork=value.shortcut;
  if(!fork||!fractionValid(fork.start)||!fractionValid(fork.end)||fork.end-fork.start<.04||Math.abs(fork.side)!==1){
    throw new Error('Give the shortcut an entry, a later exit at least 0.04 lap farther, and side −1 or 1.');
  }
  return value as AuthoredLayout;
}

export function openRouteEditor(){
  const panel=document.createElement('dialog');
  panel.className='route-editor';panel.setAttribute('aria-labelledby','route-editor-title');
  panel.innerHTML=`<header><h2 id="route-editor-title">Circuit editor</h2><button class="secondary" id="editor-close">Close</button></header>
    <div class="editor-controls"><label>Template<select id="editor-template">${TRACKS.filter(t=>authoredLayouts[t.id]).map(t=>`<option value="${t.id}">${t.name}</option>`).join('')}</select></label>
    <label>Direction<select id="editor-direction"><option value="forward">Forward</option><option value="reverse">Reverse</option></select></label></div>
    <div class="editor-fields"><textarea id="editor-json" aria-label="Circuit layout JSON" spellcheck="false"></textarea>
    <svg id="editor-map" viewBox="0 0 280 280" aria-label="Circuit preview" role="img"></svg></div>
    <p id="editor-report" role="status"></p><footer><button class="secondary" id="editor-apply">Update preview</button><button class="primary" id="editor-export">Download JSON</button></footer>`;
  document.body.append(panel);
  const field=panel.querySelector<HTMLTextAreaElement>('textarea')!;
  const template=panel.querySelector<HTMLSelectElement>('#editor-template')!;
  const direction=panel.querySelector<HTMLSelectElement>('#editor-direction')!;
  const report=panel.querySelector('#editor-report')!;
  const map=panel.querySelector('#editor-map')!;
  const download=panel.querySelector<HTMLButtonElement>('#editor-export')!;
  function preview(){
    try{
      const id=template.value as TrackId;
      const track=new Track(id,direction.value==='reverse','default',readLayout(field.value));
      const line=track.mapPath(280,16);
      const marker=(fraction:number,color:string)=>{
        const p=line.point(fraction*track.length);
        return `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${color}"/>`;
      };
      map.innerHTML=`<path d="${line.path}" fill="none" stroke="#cad6df" stroke-width="2"/><path d="${line.shortcut}" fill="none" stroke="#e8ae60" stroke-dasharray="2 2"/>
        ${marker(0,'#fff')}${track.setPieces.map(f=>marker(f,'#e8ae60')).join('')}${track.ramps.map(r=>marker(r.fraction,'#f99172')).join('')}${track.boostPads.map(p=>marker(p.fraction,'#84eab7')).join('')}`;
      const max=Math.max(...track.samples.map(s=>Math.abs(s.curvature)));
      report.textContent=`${(track.length/1000).toFixed(2)} km · maximum curvature ${max.toFixed(3)} m⁻¹ · landmarks amber, ramps coral, boost pads green`;
      download.disabled=false;
      return true;
    }catch(error){report.textContent=error instanceof Error?error.message:'Invalid circuit layout';download.disabled=true;return false;}
  }
  function loadTemplate(){field.value=JSON.stringify(authoredLayouts[template.value as TrackId],null,2);preview();}
  template.addEventListener('change',loadTemplate);
  direction.addEventListener('change',preview);
  field.addEventListener('input',()=>{download.disabled=true;});
  panel.querySelector('#editor-apply')!.addEventListener('click',preview);
  panel.querySelector('#editor-close')!.addEventListener('click',()=>panel.close());
  download.addEventListener('click',()=>{
    if(!preview())return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(readLayout(field.value),null,2)+'\n'],{type:'application/json'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`${template.value}-layout.json`;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  panel.addEventListener('close',()=>panel.remove(),{once:true});
  loadTemplate();panel.showModal();
}
