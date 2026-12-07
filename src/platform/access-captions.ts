type CaptionState = {countdown: number; lap: number; boost: number; impact: number};
export function raceCaption(previous: CaptionState | undefined, state: CaptionState) {
  if (state.countdown > 0 && state.countdown <= 3 && previous?.countdown !== state.countdown) return `Countdown tone ${state.countdown}`;
  if (!previous) return '';
  if (previous.countdown > 0 && state.countdown === 0) return 'Start signal';
  if (state.lap > previous.lap) return `Lap ${state.lap}`;
  if (state.impact > previous.impact) return 'Impact';
  if (state.boost && previous.boost !== state.boost) return state.boost === 2 ? 'Shockwave' : state.boost === 3 ? 'Perfect nitro' : 'Boost engaged';
  return '';
}

export class RaceCaptions {
  private previous?: CaptionState;
  private expires = 0;
  private label = '';
  update(enabled: boolean, state: CaptionState, now: number) {
    const cue = enabled ? raceCaption(this.previous, state) : '';
    this.previous = state;
    if (cue) {
      this.label = cue;
      this.expires = now + (state.countdown > 0 ? 850 : 1600);
    }
    return enabled && now < this.expires ? this.label : '';
  }
}
