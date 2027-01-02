// All timings use visible wall-clock frames. A pause or a multi-second suspension
// starts a fresh observation window. No hardware temperature sensor is required.
export class ResolutionGovernor {
  scale=1;
  enabled=true;
  effectLevel=0;
  maxEffectLevel=0;
  batterySaver=false;
  private elapsed=0;
  private frames=0;
  private settle=3;
  private slowWindows=0;
  private fastWindows=0;

  reset(){
    this.scale=1;
    this.effectLevel=0;
    this.settle=3;
    this.clearWindow();
  }

  private clearWindow(){
    this.elapsed=0;
    this.frames=0;
    this.slowWindows=0;
    this.fastWindows=0;
  }

  sample(seconds:number,active=true){
    if(!this.enabled||!active||!Number.isFinite(seconds)||seconds<=0||seconds>1){
      this.clearWindow();
      return false;
    }
    if(this.settle>0){this.settle-=seconds;return false;}
    this.elapsed+=seconds;
    if(++this.frames<2||this.elapsed<2)return false;
    const ms=this.elapsed*1000/this.frames;
    this.elapsed=0;
    this.frames=0;
    const previousScale=this.scale,previousLevel=this.effectLevel;
    const target=this.batterySaver?1000/30:1000/60;
    this.slowWindows=ms>target*1.44?this.slowWindows+1:0;
    this.fastWindows=ms<target*1.025?this.fastWindows+1:0;
    if(this.slowWindows>=2){
      if(this.effectLevel<this.maxEffectLevel&&!this.batterySaver)this.effectLevel++;
      else this.scale=Math.max(.80,Math.round((this.scale-.05)*100)/100);
    }else if(this.fastWindows>=4){
      if(this.scale<1)this.scale=Math.min(1,Math.round((this.scale+.05)*100)/100);
      else this.effectLevel=Math.max(0,this.effectLevel-1);
    }
    if(previousScale===this.scale&&previousLevel===this.effectLevel)return false;
    this.clearWindow();
    this.settle=3;
    return true;
  }
}

// Preserve the target cadence on high refresh-rate panels as well as at 60 Hz.
export class BatteryFramePacer {
  private next=0;
  due(now:number,enabled:boolean){
    if(!enabled){this.next=0;return true;}
    if(now+.1<this.next)return false;
    const interval=1000/30;
    this.next=this.next&&now-this.next<interval?this.next+interval:now+interval;
    return true;
  }
}
