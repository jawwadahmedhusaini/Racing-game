export const defaultBindings={
  throttle:['KeyW','ArrowUp'],brake:['KeyS','ArrowDown'],left:['KeyA','ArrowLeft'],right:['KeyD','ArrowRight'],
  drift:['Space'],nitro:['ShiftLeft','ShiftRight'],camera:['KeyC'],lookBack:['KeyB'],recover:['KeyR'],
} as const;
export type DriveAction=keyof typeof defaultBindings;
export type DriveBindings=Partial<Record<DriveAction,string>>;
export const driveActions=Object.keys(defaultBindings) as DriveAction[];
export const steeringPresets=['stable','balanced','direct'] as const;
export type SteeringAssist=typeof steeringPresets[number];

const fixedCodes=['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight'];
export const bindingCodes=[...fixedCodes,...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ',key=>'Key'+key),...Array.from('0123456789',key=>'Digit'+key)];
export const actionLabels:Record<DriveAction,string>={
  throttle:'Accelerate',brake:'Brake / reverse',left:'Steer left',right:'Steer right',drift:'Drift',nitro:'Nitro',
  camera:'Change camera',lookBack:'Look back',recover:'Recover',
};
export const codeLabel=(code:string)=>code.startsWith('Arrow')?code.slice(5)+' arrow':code.startsWith('Key')?code.slice(3):code.startsWith('Digit')?code.slice(5):code.startsWith('Shift')?code.slice(5)+' Shift':code;
export function effectiveCodes(bindings:DriveBindings,action:DriveAction):readonly string[]{
  const code=bindings[action];
  return code?[code]:defaultBindings[action];
}

export function canBind(bindings:DriveBindings,action:DriveAction,code:string){
  const codes=code?[code]:defaultBindings[action];
  return (!code||bindingCodes.includes(code))&&driveActions.every(other=>other===action||codes.every(item=>!effectiveCodes(bindings,other).includes(item)));
}

export function readBindings(value:unknown){
  const result:DriveBindings={};
  if(!value||typeof value!=='object')return result;
  for(const action of driveActions){
    const code=(value as Record<string,unknown>)[action];
    // Keep default keys reserved so a later reset always has a valid destination.
    if(typeof code==='string'&&canBind({},action,code)&&canBind(result,action,code))result[action]=code;
  }
  return result;
}

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

export function gamepadSteering(raw:number,assist:SteeringAssist='balanced'){
  const magnitude=clamp((Math.abs(Number.isFinite(raw)?raw:0)-.12)/.88,0,1);
  if(magnitude===0)return 0;
  const exponent=assist==='stable'?2:assist==='direct'?1.15:1.55;
  return Math.sign(raw)*Math.pow(magnitude,exponent);
}

export interface TiltSample {beta:number;gamma:number}
export function screenTilt(sample:TiltSample,angle:number){
  const radians=Math.PI/180,rotation=angle*radians;
  return Math.sin(sample.gamma*radians)*Math.cos(sample.beta*radians)*Math.cos(rotation)+Math.sin(sample.beta*radians)*Math.sin(rotation);
}
export function calibratedTilt(sample:TiltSample,angle:number,center:number){
  const offset=screenTilt(sample,angle)-center;
  return Math.abs(offset)<.035?0:Math.sign(offset)*clamp((Math.abs(offset)-.035)/.38,0,1);
}
