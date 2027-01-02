import type {Controls} from './simulation';
import {calibratedTilt,driveActions,effectiveCodes,gamepadSteering,screenTilt,type DriveAction,type TiltSample} from './drive-controls';
import type {SaveData} from './storage';

const range=(value:number)=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
const driveButtons={drift:0,nitro:1,recover:2,camera:3,pause:9} as const;
const screenAngle=()=>screen.orientation?.angle??window.orientation??0;

export class InputSystem {
  private keys=new Set<string>();
  private touch=new Set<string>();
  private pointers=new Map<number,{action:string;element:HTMLElement}>();
  private keyboardActions=new Map<string,{action:string;element:HTMLElement}>();
  private buffered=new Map<string,number>();
  private pad:Gamepad|null=null;
  private padButtons=new Set<number>();
  private padSuppressed=false;
  private tiltCenter=0;
  private tiltAngle=0;
  private tiltValue=0;
  private tiltAt=0;
  private enterTilt?: (status:string)=>void;
  private tiltRequest=0;
  private digitalSteer=0;
  private lastReadAt=0;
  tiltStatus='TILT OFF';

  onPause=()=>{};onCamera=()=>{};onRecover=()=>{};

  constructor(private readonly settings:SaveData['settings']){
    window.addEventListener('keydown',e=>{
      if(e.code==='Escape'){e.preventDefault();if(!e.repeat)this.onPause();return;}
      const target=e.target instanceof HTMLElement?e.target:null;
      if(e.ctrlKey||e.metaKey||e.altKey||target?.closest('input,select,textarea,[contenteditable="true"]'))return;
      const modal=document.getElementById('modal');
      const hold=target?.closest<HTMLElement>('[data-hold]');
      if(hold&&['Space','Enter'].includes(e.code)&&!modal){
        e.preventDefault();
        if(!e.repeat){this.keyboardActions.set(e.code,{action:hold.dataset.hold!,element:hold});this.syncTouch();}
        return;
      }
      if(modal||(e.code==='Space'&&target?.closest('button,a[href],[role="button"]')))return;
      const action=driveActions.find(item=>effectiveCodes(this.settings.bindings,item).includes(e.code));
      if(!action)return;
      e.preventDefault();
      if(e.repeat)return;
      if(action==='camera'){this.onCamera();return;}
      if(action==='recover'){this.onRecover();return;}
      this.keys.add(e.code);
      this.buffer(action);
    });
    window.addEventListener('keyup',e=>{
      this.keys.delete(e.code);
      const held=this.keyboardActions.get(e.code);
      if(held){held.element.classList.remove('pressed');this.keyboardActions.delete(e.code);this.syncTouch();}
    });
    window.addEventListener('blur',()=>this.clear());
    document.addEventListener('pointerdown',e=>{
      const el=e.target instanceof Element?e.target.closest<HTMLElement>('[data-hold]'):null;
      if(!el||document.getElementById('modal'))return;
      e.preventDefault();el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,{action:el.dataset.hold!,element:el});this.syncTouch();
    });
    const release=(e:PointerEvent)=>{
      const pointer=this.pointers.get(e.pointerId);
      if(!pointer)return;
      this.pointers.delete(e.pointerId);pointer.element.classList.remove('pressed');this.syncTouch();
    };
    document.addEventListener('pointerup',release);
    document.addEventListener('pointercancel',release);
    document.addEventListener('lostpointercapture',release);
  }

  private buffer(action:string){
    if(action==='nitro'||action==='drift'||action==='throttle')this.buffered.set(action,performance.now()+160);
  }

  private syncTouch(){
    const held=new Set<string>();
    for(const {action,element} of [...this.pointers.values(),...this.keyboardActions.values()]){
      held.add(action);element.classList.add('pressed');
      if(!this.touch.has(action))this.buffer(action);
    }
    this.touch=held;
  }

  clear(){
    this.keys.clear();this.keyboardActions.clear();this.touch.clear();this.buffered.clear();
    this.digitalSteer=0;this.lastReadAt=0;
    this.padSuppressed=!!this.pad;
    const pointers=[...this.pointers];this.pointers.clear();
    for(const [id,{element}] of pointers)if(element.hasPointerCapture(id))element.releasePointerCapture(id);
    document.querySelectorAll('.pressed').forEach(el=>el.classList.remove('pressed'));
  }

  pollGamepad(active:boolean){
    try{
      this.pad=Array.from(navigator.getGamepads?.()??[]).find(pad=>pad?.connected&&pad.mapping==='standard')??null;
    }catch{this.pad=null;}
    if(!this.pad){this.padButtons.clear();this.padSuppressed=false;return;}
    const previous=this.padButtons;
    this.padButtons=new Set(Object.values(driveButtons).filter(index=>this.pad?.buttons[index]?.pressed));
    const rising=(button:number)=>this.padButtons.has(button)&&!previous.has(button);
    if(!active){this.padSuppressed=true;return;}
    if(rising(driveButtons.pause)){this.onPause();return;}
    if(this.padSuppressed){
      const moving=Math.abs(this.pad.axes[0]??0)>.12||this.pad.buttons.slice(6,8).some(button=>button.value>.05);
      if(!moving&&!this.padButtons.has(driveButtons.drift)&&!this.padButtons.has(driveButtons.nitro))this.padSuppressed=false;
      return;
    }
    if(rising(driveButtons.camera))this.onCamera();
    if(rising(driveButtons.recover))this.onRecover();
    if(rising(driveButtons.nitro))this.buffer('nitro');
    if(rising(driveButtons.drift))this.buffer('drift');
  }

  vibrate(strength:number,duration:number){
    if(!this.settings.haptics||this.padSuppressed)return;
    const actuator=this.pad?.vibrationActuator;
    if(actuator?.playEffect){
      const magnitude=range(strength);
      void actuator.playEffect('dual-rumble',{duration,strongMagnitude:magnitude,weakMagnitude:magnitude*.65,startDelay:0}).catch(()=>{});
    }else if(navigator.maxTouchPoints>0&&navigator.userActivation?.hasBeenActive&&typeof navigator.vibrate==='function'){
      navigator.vibrate(Math.min(100,Math.round(duration*range(strength))));
    }
  }

  private orientation=(event:DeviceOrientationEvent)=>{
    if(event.beta===null||event.gamma===null)return;
    const sample:TiltSample={beta:event.beta,gamma:event.gamma};
    if(!Number.isFinite(sample.beta)||!Number.isFinite(sample.gamma))return;
    const angle=screenAngle();
    if(this.enterTilt){
      this.tiltCenter=screenTilt(sample,angle);this.tiltAngle=angle;this.tiltValue=0;
      this.enterTilt('TILT CALIBRATED');this.enterTilt=undefined;
    }
    if(angle!==this.tiltAngle){
      this.tiltAt=0;this.tiltStatus='RECALIBRATE TILT';
      return;
    }
    this.tiltValue=calibratedTilt(sample,angle,this.tiltCenter);
    this.tiltAt=performance.now();
  };

  stopTilt(){
    ++this.tiltRequest;
    window.removeEventListener('deviceorientation',this.orientation);
    this.enterTilt?.('TILT OFF');this.enterTilt=undefined;this.tiltAt=0;this.tiltStatus='TILT OFF';
  }

  async calibrateTilt(){
    this.stopTilt();
    const request=this.tiltRequest;
    const sensor=window.DeviceOrientationEvent as (typeof DeviceOrientationEvent&{
      requestPermission?:()=>Promise<'granted'|'denied'>;
    })|undefined;
    if(!sensor)return this.tiltStatus='TILT UNAVAILABLE';
    try{
      const permission=sensor.requestPermission?await sensor.requestPermission():'granted';
      if(request!==this.tiltRequest)return this.tiltStatus;
      if(permission!=='granted')return this.tiltStatus='TILT PERMISSION DENIED';
    }catch{if(request===this.tiltRequest)this.tiltStatus='TILT PERMISSION DENIED';return this.tiltStatus;}
    this.tiltStatus='HOLD DEVICE LEVEL';
    window.addEventListener('deviceorientation',this.orientation);
    const status=await new Promise<string>(resolve=>{
      this.enterTilt=resolve;
      const pending=this.enterTilt;
      window.setTimeout(()=>{
        if(this.enterTilt!==pending)return;
        this.enterTilt=undefined;
        window.removeEventListener('deviceorientation',this.orientation);
        resolve('TILT SENSOR UNAVAILABLE');
      },2000);
    });
    if(request===this.tiltRequest)this.tiltStatus=status;
    return this.tiltStatus;
  }

  read(consume=false):Controls {
    const settings=this.settings;
    const pad=this.padSuppressed?null:this.pad;
    const now=performance.now();
    const dt=this.lastReadAt?Math.min(.05,Math.max(0,(now-this.lastReadAt)/1000)):1/60;
    if(consume)this.lastReadAt=now;
    const yes=(action:DriveAction)=>{
      const pending=consume&&(this.buffered.get(action)??-Infinity)>=now;
      if(consume)this.buffered.delete(action);
      return pending||this.touch.has(action)||effectiveCodes(settings.bindings,action).some(key=>this.keys.has(key));
    };
    const brake=yes('brake')?1:range(pad?.buttons[6]?.value??0);
    const manualThrottle=yes('throttle')?1:range(pad?.buttons[7]?.value??0);
    const digital=Number(yes('right'))-Number(yes('left'));
    const analog=gamepadSteering(pad?.axes[0]??0,settings.steeringAssist);
    const tilt=this.tiltAt>0&&now-this.tiltAt<650&&screenAngle()===this.tiltAngle?this.tiltValue:0;
    let steer=0;
    if(digital!==0){
      const sens=Math.max(.65,Math.min(1.4,settings.steeringSensitivity));
      const reversing=this.digitalSteer*digital<0;
      const base=Math.abs(this.digitalSteer)<.08||reversing?digital*.38:this.digitalSteer;
      const rate=(reversing?22:13.5)*sens;
      const next=base+Math.sign(digital-base)*Math.min(Math.abs(digital-base),rate*dt);
      if(consume)this.digitalSteer=next;
      steer=Math.max(-1,Math.min(1,next));
    }else{
      const decayed=Math.abs(this.digitalSteer)<.02?0:this.digitalSteer*Math.exp(-dt*20);
      if(consume)this.digitalSteer=decayed;
      const rawAnalog=analog||tilt;
      steer=rawAnalog?Math.sign(rawAnalog)*range(Math.abs(rawAnalog)*settings.steeringSensitivity):decayed;
    }
    return {throttle:brake?0:settings.autoAccelerate?1:manualThrottle,manualThrottle,brake,
      steer,
      drift:yes('drift')||!!pad?.buttons[driveButtons.drift]?.pressed,
      nitro:!brake&&(yes('nitro')||!!pad?.buttons[driveButtons.nitro]?.pressed),steeringAssist:settings.steeringAssist};
  }

  lookBack():boolean {
    const pad=this.padSuppressed?null:this.pad;
    return this.touch.has('lookBack')
      ||effectiveCodes(this.settings.bindings,'lookBack').some(key=>this.keys.has(key))
      ||!!pad?.buttons[4]?.pressed
      ||!!pad?.buttons[11]?.pressed;
  }
}
