export interface TrackFeature {
  readonly fraction:number;
  readonly length:number;
  readonly left:number;
  readonly right:number;
}

export interface RampSpec extends TrackFeature { readonly rise:number; }
export interface BoostPadSpec extends TrackFeature { readonly charge:number; }

export const RAMP:RampSpec={fraction:.18,length:13,rise:1.4,left:3.1,right:7.9};

/** The signed distance from the nearest lap's feature entry. */
export function trackFeatureOffset(track:{length:number},feature:Pick<TrackFeature,'fraction'>,distance:number){
  const {length}=track;
  const offset=((distance%length)+length)%length-length*feature.fraction;
  if(offset>length/2)return offset-length;
  if(offset<-length/2)return offset+length;
  return offset;
}

/** First forward crossing of a feature edge during a fixed simulation step. */
export function forwardFeatureCrossing(track:{length:number},offset:number,previousDistance:number,distance:number){
  if(distance<=previousDistance)return null;
  let lap=Math.floor((previousDistance-offset)/track.length);
  let edge=offset+lap*track.length;
  if(edge<=previousDistance){lap++;edge=offset+lap*track.length;}
  return edge<=distance?{distance:edge,lap}:null;
}

type PadPose={distance:number;lateral:number};

/** Triggers at the leading edge, with a lap and index for the driver's award history. */
export function boostPadCrossings(track:{length:number;boostPads:readonly BoostPadSpec[]},previous:PadPose,pose:PadPose){
  const crossings:{pad:BoostPadSpec;index:number;lap:number}[]=[];
  if(pose.distance<=previous.distance)return crossings;
  const travel=pose.distance-previous.distance;
  for(let index=0;index<track.boostPads.length;index++){
    const pad=track.boostPads[index];
    const crossing=forwardFeatureCrossing(track,track.length*pad.fraction,previous.distance,pose.distance);
    if(!crossing)continue;
    const fraction=(crossing.distance-previous.distance)/travel;
    const lateral=previous.lateral+(pose.lateral-previous.lateral)*fraction;
    if(lateral>=pad.left&&lateral<=pad.right)crossings.push({pad,index,lap:crossing.lap});
  }
  return crossings;
}
