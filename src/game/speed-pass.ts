import {ShaderMaterial,Vector2} from 'three';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import type {TrackId} from './content';
import type {SpeedLook} from './speed-look';

const fragmentShader=/* glsl */`
  uniform sampler2D tDiffuse;
  uniform vec2 texel;
  uniform float motion;
  uniform float boost;
  uniform float slip;
  uniform float grade;
  uniform float time;
  varying vec2 vUv;

  float luma(vec3 color){return dot(color,vec3(.2126,.7152,.0722));}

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
    float edge=smoothstep(.25,.72,length(ray*vec2(1.45,1.1)));
    vec3 color=edgeAA(uv,texture2D(tDiffuse,uv).rgb);
    if(motion>.001&&edge>.001){
      // The center and hood stay clean. Sideways drift gives the blur a direction.
      vec2 travel=(ray+vec2(slip*.075,0.0))*edge*(motion*.039+boost*.025);
      vec3 smoothed=color*.29+texture2D(tDiffuse,uv-travel*.18).rgb*.23
        +texture2D(tDiffuse,uv-travel*.36).rgb*.18+texture2D(tDiffuse,uv-travel*.55).rgb*.14
        +texture2D(tDiffuse,uv-travel*.76).rgb*.10+texture2D(tDiffuse,uv-travel).rgb*.06;
      float chroma=edge*boost*.0042;
      vec3 fringe=vec3(texture2D(tDiffuse,uv+ray*chroma).r,smoothed.g,texture2D(tDiffuse,uv-ray*chroma).b);
      float retainHighlights=1.0-.33*smoothstep(.66,1.5,max(luma(color),luma(smoothed)));
      color=mix(color,mix(smoothed,fringe,boost*.12),edge*min(1.0,motion+.16)*retainHighlights);
    }

    float level=luma(color);
    float shadows=1.0-smoothstep(.04,.43,level);
    float highlights=smoothstep(.24,1.08,level);
    vec3 tint=grade>0.0 ? mix(vec3(.92,1.015,1.12),vec3(1.04,1.025,1.015),highlights)
                        : mix(vec3(.97,1.01,1.045),vec3(1.085,1.025,.935),highlights);
    color=mix(color,color*tint,abs(grade));
    color=mix(vec3(luma(color)),color,1.0+abs(grade)*.085);
    color*=1.0-edge*abs(grade)*(.085+.055*motion);
    vec3 boostColor=mix(vec3(.025,.075,.11),vec3(.105,.04,.14),smoothstep(.45,1.0,boost));
    color+=boostColor*edge*edge*boost*(.32+shadows*.38);
    gl_FragColor=vec4(max(vec3(0.0),color),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+floor(time*20.0)*.97)*43758.5453)-.5;
    gl_FragColor.rgb=clamp(gl_FragColor.rgb+grain*(.0014+edge*motion*.0025)*abs(grade),0.0,1.0);
  }
`;

export class SpeedPass extends ShaderPass {
  constructor(){
    super(new ShaderMaterial({
      name:'APEX Speed and Circuit Grade',
      depthTest:false,depthWrite:false,toneMapped:true,
      uniforms:{
        tDiffuse:{value:null},texel:{value:new Vector2(1,1)},motion:{value:0},
        boost:{value:0},slip:{value:0},grade:{value:0},time:{value:0},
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
    this.uniforms.grade.value=track==='city'?.82:track==='coast'?-.68:0;
    this.uniforms.motion.value=state.motion;
    this.uniforms.boost.value=state.boost;
    this.uniforms.slip.value=state.slip;
    this.uniforms.time.value=state.motion>0?time:0;
  }
}
