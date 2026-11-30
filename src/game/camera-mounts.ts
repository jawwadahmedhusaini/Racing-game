// Driver-eye positions are model-local and derived from each cabin mesh.
// The three Concept variants share a cabin with small roof/length changes.
const cabin:Readonly<Record<string,readonly [number,number,number]>>={
  'orion-r':[-.36,1.145,.05],
  'bmw-m3':[-.33,1.16,-.22],
  'solstice':[-.33,1.14,-.34],
  'lf-gt':[-.33,1.09,-.22],
  'cavallo-575':[-.32,1.02,-.48],
  'spectre':[-.34,1.04,-.26],
  'stratos':[-.27,1.025,-.10],
};

export const cameraNames=['Chase','Close chase','Far chase','Bonnet','Cockpit'] as const;

export function cockpitMount(carId:string){
  return cabin[carId]??[-.34,1.015,-.19] as const;
}

export function bonnetMount(carId:string,dimensions:{y:number;z:number}):readonly [number,number,number]{
  // The tall Concept dashboard reaches farther past the hood on Stratos.
  return carId==='stratos'?[0,.91,1.35]:[0,dimensions.y*.71+.13,dimensions.z*.23];
}
