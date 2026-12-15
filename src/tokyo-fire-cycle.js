import {smooth} from "./math.js";

// Seed from the address, never the render frame. A single block can contain a
// long burning core, smoking neighbours and mostly cooled debris at once.
export const fuelSeed=id=>(.371+id*.61803398875)%1;
export function burnRate(seed,age,severity){
  const fuel=(seed*7.37)%1;
  // A few deep pockets burn for the duration of a heavy street battle.
  const peak=9+fuel*19+smooth(.66,.92,seed)*severity*63;
  const embers=.14+.51*seed**2;
  const decay=1-(1-embers)*smooth(peak,peak+14+seed*16,age);
  const gust=smooth(.21,.93,Math.sin(seed*84+age*.38));
  return decay*(.81+.19*gust)*(.76+.24*severity);
}

export function buildingHeat(state,time,severity){
  const seed=fuelSeed(state.building.id);
  const age=time-Math.max(state.fireAt,state.collapsedAt);
  const charge=state.atomicFire?1:state.status==="collapsed"?.9:Math.max(.58,1-state.integrity/125);
  const flare=time-(state.flareAt??-Infinity);
  return charge*burnRate(seed,age,severity)+.52*(1-smooth(.12,1.58,flare));
}
