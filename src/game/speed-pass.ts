import {ShaderMaterial,Vector2,Vector3} from 'three';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import type {TrackId} from './content';
import type {SpeedLook} from './speed-look';

type TrackGrade = {
  shadow: [number, number, number];
  highlight: [number, number, number];
  strength: number;
  anamorphic: [number, number, number];
  streakGain: number;
};

const trackGrades: Record<TrackId, TrackGrade> = {
  city:   {shadow: [.89, 1.00, 1.14], highlight: [1.07, 1.02, .96], strength: .84, anamorphic: [.45, .88, 1.18], streakGain: .24},
  coast:  {shadow: [.95, 1.01, 1.06], highlight: [1.10, 1.03, .91], strength: .68, anamorphic: [1.12, .90, .58], streakGain: .16},
  alpine: {shadow: [.91, 1.01, 1.11], highlight: [1.05, 1.04, 1.02], strength: .62, anamorphic: [.68, .92, 1.15], streakGain: .15},
  canyon: {shadow: [.94, .96, 1.06],  highlight: [1.12, .98, .88],  strength: .72, anamorphic: [1.16, .76, .45], streakGain: .18},
  forest: {shadow: [.93, 1.03, .98],  highlight: [1.07, 1.03, .93], strength: .64, anamorphic: [1.04, .92, .64], streakGain: .14},
  desert: {shadow: [.95, 1.00, 1.07], highlight: [1.09, 1.03, .94], strength: .66, anamorphic: [1.14, .88, .54], streakGain: .16},
};

const fragmentShader=/* glsl */`
  uniform sampler2D tDiffuse;
  uniform vec2 texel;
  uniform float motion;
  uniform float boost;
  uniform float slip;
  uniform float shockPulse;
  uniform float grade;
  uniform vec3 gradeShadow;
  uniform vec3 gradeHighlight;
  uniform vec3 anamorphicTint;
  uniform float streakGain;
  uniform float time;
  varying vec2 vUv;

  float luma(vec3 color){return dot(color,vec3(.2126,.7152,.0722));}

  vec3 brightPass(vec3 c){
    float l=luma(c);
    return c*smoothstep(1.38,2.65,l);
  }

  vec3 edgeAA(vec2 uv,vec3 center){
    float north=luma(texture2D(tDiffuse,uv+vec2(0.0,texel.y)).rgb);
    float south=luma(texture2D(tDiffuse,uv-vec2(0.0,texel.y)).rgb);
    float west=luma(texture2D(tDiffuse,uv-vec2(texel.x,0.0)).rgb);
    float east=luma(texture2D(tDiffuse,uv+vec2(texel.x,0.0)).rgb);
    float middle=luma(center);
    float bright=max(middle,max(max(north,south),max(west,east)));
    float dark=min(middle,min(min(north,south),min(west,east)));
    if(bright-dark<max(.034,bright*.20))return center;
    vec2 along=abs(north-south)>abs(east-west)?vec2(texel.x,0):vec2(0,texel.y);
    return center*.48+.26*(texture2D(tDiffuse,uv+along*.75).rgb+texture2D(tDiffuse,uv-along*.75).rgb);
  }

  void main(){
    vec2 uv=vUv;
    vec2 ray=uv-vec2(.5,.54);
    float distCenter=length(ray*vec2(1.45,1.1));
    float edge=smoothstep(.24,.72,distCenter);

    // Nitro activation radial shockwave distortion ring (suppressed when Reduced Motion zeroes motion).
    float ringHighlight=0.0;
    if(shockPulse>.005&&motion>.001){
      float ringRadius=mix(.12,1.08,1.0-shockPulse);
      float ringDelta=distCenter-ringRadius;
      float ringMask=exp(-ringDelta*ringDelta*52.0)*shockPulse;
      vec2 dir=ray/max(length(ray),.001);
      uv-=dir*ringMask*.016;
      ringHighlight=ringMask;
    }

    vec3 color=edgeAA(uv,texture2D(tDiffuse,uv).rgb);
    if(motion>.001&&edge>.001){
      // The center and hood stay clean. Sideways drift gives the blur a direction.
      vec2 travel=(ray+vec2(slip*.078,0.0))*edge*(motion*.044+boost*.028);
      vec3 smoothed=color*.28+texture2D(tDiffuse,uv-travel*.18).rgb*.23
        +texture2D(tDiffuse,uv-travel*.36).rgb*.18+texture2D(tDiffuse,uv-travel*.55).rgb*.14
        +texture2D(tDiffuse,uv-travel*.76).rgb*.10+texture2D(tDiffuse,uv-travel).rgb*.07;
      float chroma=edge*(boost*.0048+ringHighlight*.0065);
      vec3 fringe=vec3(texture2D(tDiffuse,uv+ray*chroma).r,smoothed.g,texture2D(tDiffuse,uv-ray*chroma).b);
      float retainHighlights=1.0-.33*smoothstep(.66,1.5,max(luma(color),luma(smoothed)));
      color=mix(color,mix(smoothed,fringe,clamp(boost*.15+ringHighlight*.45,0.0,.6)),edge*min(1.0,motion+.16)*retainHighlights);
    }

    // Smooth continuous anamorphic horizontal flare off true HDR lights (streetlamps, neon, boost plasma).
    if(streakGain>.001){
      float tx=texel.x;
      vec3 streak=
        (brightPass(texture2D(tDiffuse,uv+vec2(tx*3.5,0.0)).rgb)+brightPass(texture2D(tDiffuse,uv-vec2(tx*3.5,0.0)).rgb))*.25+
        (brightPass(texture2D(tDiffuse,uv+vec2(tx*7.5,0.0)).rgb)+brightPass(texture2D(tDiffuse,uv-vec2(tx*7.5,0.0)).rgb))*.20+
        (brightPass(texture2D(tDiffuse,uv+vec2(tx*12.5,0.0)).rgb)+brightPass(texture2D(tDiffuse,uv-vec2(tx*12.5,0.0)).rgb))*.14+
        (brightPass(texture2D(tDiffuse,uv+vec2(tx*19.0,0.0)).rgb)+brightPass(texture2D(tDiffuse,uv-vec2(tx*19.0,0.0)).rgb))*.08+
        (brightPass(texture2D(tDiffuse,uv+vec2(tx*27.0,0.0)).rgb)+brightPass(texture2D(tDiffuse,uv-vec2(tx*27.0,0.0)).rgb))*.04;
      color+=streak*anamorphicTint*streakGain*(1.0+boost*.48);
    }

    float level=luma(color);
    float shadows=1.0-smoothstep(.04,.43,level);
    float highlights=smoothstep(.24,1.08,level);
    vec3 tint=mix(gradeShadow,gradeHighlight,highlights);
    color=mix(color,color*tint,grade);
    color=mix(vec3(luma(color)),color,1.0+grade*.095);
    color*=1.0-edge*grade*(.085+.06*motion);
    vec3 boostColor=mix(vec3(.028,.082,.12),vec3(.115,.042,.155),smoothstep(.45,1.0,boost));
    color+=boostColor*edge*edge*boost*(.34+shadows*.40);
    color+=vec3(.18,.42,.62)*ringHighlight*.14;
    gl_FragColor=vec4(max(vec3(0.0),color),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+floor(time*20.0)*.97)*43758.5453)-.5;
    gl_FragColor.rgb=clamp(gl_FragColor.rgb+grain*(.0014+edge*motion*.0025)*grade,0.0,1.0);
  }
`;

export class SpeedPass extends ShaderPass {
  private lastBoost = 0;
  private shockPulse = 0;
  private lastTime = 0;

  constructor(){
    super(new ShaderMaterial({
      name:'APEX Speed and Circuit Grade',
      depthTest:false,depthWrite:false,toneMapped:true,
      uniforms:{
        tDiffuse:{value:null},texel:{value:new Vector2(1,1)},motion:{value:0},
        boost:{value:0},slip:{value:0},shockPulse:{value:0},grade:{value:0},
        gradeShadow:{value:new Vector3(1,1,1)},gradeHighlight:{value:new Vector3(1,1,1)},
        anamorphicTint:{value:new Vector3(.6,.88,1.1)},streakGain:{value:0},time:{value:0},
      },
      vertexShader:/* glsl */`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,
      fragmentShader,
    }));
    // All preceding passes write to readBuffer, and this final pass draws to
    // screen. Avoid alternating between two GPU-allocated full-size targets.
    this.needsSwap=false;
  }

  override setSize(width:number,height:number){
    this.uniforms.texel.value.set(1/Math.max(1,width),1/Math.max(1,height));
  }

  update(track:TrackId|null,state:SpeedLook,time:number){
    const dt = this.lastTime > 0 && time >= this.lastTime ? Math.min(time - this.lastTime, .1) : 1 / 60;
    this.lastTime = time;
    if (state.motion <= 0) {
      this.shockPulse = 0;
    } else {
      if ((state.boost > 0 && this.lastBoost === 0) || (state.boost >= .95 && this.lastBoost < .95)) {
        this.shockPulse = state.boost >= .95 ? 1 : .68;
      } else {
        this.shockPulse = Math.max(0, this.shockPulse - dt * 2.4);
      }
    }
    this.lastBoost = state.boost;
    const preset = track ? trackGrades[track] : null;
    if (preset) {
      this.uniforms.grade.value = preset.strength;
      this.uniforms.gradeShadow.value.set(...preset.shadow);
      this.uniforms.gradeHighlight.value.set(...preset.highlight);
      this.uniforms.anamorphicTint.value.set(...preset.anamorphic);
      this.uniforms.streakGain.value = preset.streakGain;
    } else {
      this.uniforms.grade.value = 0;
      this.uniforms.gradeShadow.value.set(1, 1, 1);
      this.uniforms.gradeHighlight.value.set(1, 1, 1);
      this.uniforms.streakGain.value = .10;
      this.uniforms.anamorphicTint.value.set(.75, .90, 1.12);
    }
    this.uniforms.motion.value=state.motion;
    this.uniforms.boost.value=state.boost;
    this.uniforms.slip.value=state.slip;
    this.uniforms.shockPulse.value=this.shockPulse;
    this.uniforms.time.value=state.motion>0?time:0;
  }
}
