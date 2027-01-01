// Driver-eye positions are model-local and raycast-verified against each cabin mesh.
// The three Concept variants share a cabin with small roof/length changes.
const cabin:Readonly<Record<string,readonly [number,number,number]>>={
  'orion-r':[-.36,1.145,.05],
  'bmw-m3':[-.33,1.16,-.22],
  'solstice':[-.33,1.14,-.34],
  'lf-gt':[-.33,1.09,-.22],
  'cavallo-575':[-.32,1.02,-.48],
  veneno:[-.34,.94,.12],
  'porsche-992-gt3':[-.33,.88,.15],
  'ferrari-296-gt3':[-.33,.88,.60],
  'terzo-millennio':[-.33,.96,.15],
  'ford-mustang-gt3':[-.33,.88,.15],
  'ferrari-laferrari':[-.33,.96,.20],
  'lamborghini-revuelto':[-.34,1.02,.22],
  'spectre':[-.34,1.04,-.26],
  'stratos':[-.27,1.025,-.10],
  rill:[-.35,1.25,-.18],sirocco:[-.34,1.15,-.24],ember:[-.36,1.12,-.21],
  argent:[-.36,1.12,-.25],tempest:[-.35,1.065,-.19],peregrine:[-.34,1.025,.02],
};

export const cameraNames=['Chase','Close chase','Far chase','Bonnet','Cockpit','Bumper'] as const;

export function cockpitMount(carId:string){
  return cabin[carId]??[-.34,1.015,-.19] as const;
}

const bonnet:Readonly<Record<string,readonly [number,number,number]>>={
  veneno:[0,.77,1.48],
  'porsche-992-gt3':[0,.86,1.38],
  'ferrari-296-gt3':[0,.88,1.45],
  'terzo-millennio':[0,.86,1.50],
  'ford-mustang-gt3':[0,.96,1.45],
  'ferrari-laferrari':[0,.87,1.52],
  'lamborghini-revuelto':[0,.94,1.56],
  'cavallo-575':[0,.85,1.52],
  stratos:[0,.91,1.35],rill:[0,1.025,1.36],sirocco:[0,.89,1.27],ember:[0,.96,1.44],
  argent:[0,.98,1.51],tempest:[0,.96,1.38],peregrine:[0,.81,1.48],
};

export function bonnetMount(carId:string,dimensions:{y:number;z:number}):readonly [number,number,number]{
  // The tall Concept dashboard reaches farther past the hood on Stratos.
  return bonnet[carId]??[0,dimensions.y*.71+.13,dimensions.z*.23];
}

const bumper:Readonly<Record<string,readonly [number,number,number]>>={
  veneno:[0,.54,2.58],
  'porsche-992-gt3':[0,.54,2.36],
  'ferrari-296-gt3':[0,.52,2.48],
  'terzo-millennio':[0,.48,2.48],
  'ford-mustang-gt3':[0,.56,2.41],
  'ferrari-laferrari':[0,.50,2.60],
  'lamborghini-revuelto':[0,.52,2.65],
  'cavallo-575':[0,.54,2.48],
  'lf-gt':[0,.54,2.62],
};

export function bumperMount(carId:string,dimensions:{y:number;z:number}):readonly [number,number,number]{
  return bumper[carId]??[0,Math.max(.48,dimensions.y*.44),dimensions.z*.52+.08];
}
