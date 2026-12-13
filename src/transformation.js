import {smooth} from "./math.js";

// The view cuts to the grounded giant while the viewport is opaque.
export const awakening={whiteAt:.22,revealAt:.30,fadeAt:.44,endAt:1.56};
export const awakeningStand={hold:.72,blend:.38};
export const lightSortie={healthThreshold:.25,seconds:60,warning:10,returnProtection:2};
export function transformationCue(age){
  const {whiteAt,revealAt,fadeAt,endAt}=awakening;
  return {
    white:smooth(0,whiteAt,age)*(1-smooth(fadeAt,endAt,age)),
    aura:smooth(revealAt,.56,age)*(1-smooth(.65,endAt,age))
  };
}
