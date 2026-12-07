import type { Quality } from './content';

export type Fault='startup-assets'|'startup-graphics'|'runtime'|'promise'|'context-lost'|'save-conflict'|'session-busy';
export interface DiagnosticFrame {
  fps:number;
  quality:Quality;
  renderScale:number;
  batterySaver:boolean;
  drawCalls:number;
  geometries:number;
  textures:number;
}

export class LocalDiagnostics {
  enabled=false;
  private nextSample=0;
  private frames:DiagnosticFrame[]=[];
  private faults:Fault[]=[];

  setEnabled(enabled:boolean){
    this.enabled=enabled;
    if(!enabled){this.frames.length=0;this.faults.length=0;this.nextSample=0;}
  }
  due(now:number){return this.enabled&&now>=this.nextSample;}
  sample(now:number,frame:DiagnosticFrame){
    if(!this.due(now))return;
    this.nextSample=now+10_000;
    this.frames.push({...frame});
    if(this.frames.length>180)this.frames.shift();
  }
  fault(fault:Fault){
    if(!this.enabled)return;
    this.faults.push(fault);
    if(this.faults.length>12)this.faults.shift();
  }
  report(){
    return JSON.stringify({format:1,game:'APEX RUSH',intervalSeconds:10,frames:this.frames,faults:this.faults},null,2);
  }
}

export function installDiagnosticCopy(diagnostics:LocalDiagnostics){
  document.addEventListener('click',async event=>{
    const button=event.target instanceof Element?event.target.closest<HTMLButtonElement>('[data-action="copy-diagnostics"]'):null;
    if(!button)return;
    event.stopPropagation();
    if(!diagnostics.enabled){button.textContent='Enable local diagnostics first';return;}
    const report=diagnostics.report();
    try {
      await navigator.clipboard.writeText(report);
      button.textContent='Diagnostics copied';
    }catch{
      const existing=button.parentElement?.querySelector<HTMLTextAreaElement>('.diagnostics-text');
      const field=existing??document.createElement('textarea');
      field.className='diagnostics-text';
      field.readOnly=true;
      field.setAttribute('aria-label','Local diagnostics. Select and copy the report.');
      field.value=report;
      if(!existing)button.after(field);
      field.focus();field.select();
      button.textContent='Select and copy the report below';
    }
  },true);
}
