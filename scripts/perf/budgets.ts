import type {Quality} from '../../src/game/content';

// Starting-line-to-dock benchmark caps, rounded above the measured 3.2 maxima.
// Full-route and hardware budgets require the reference-device runs.
const drawCallCeilings:Partial<Record<Quality,number>>={low:450,medium:550,high:750};

export function drawCallBudget(preset:Quality,maxObserved:number|null){
  const max=drawCallCeilings[preset];
  return max===undefined||maxObserved===null?null:{max,passed:maxObserved<=max};
}
