export const HARBOR={west:-1330,east:-184,south:-528,north:1260,grade:7.5};
export const BREAKWATER=[-245,-32,674,708];
export const BATTLE_SHORE=[-106,0,424];
export const BRIDGE_Z=1070;
const BRIDGE_SPANS=[[-520,10],[-396,17],[-274,24],[-150,32],[-22,39],[110,45],
  [330,45],[550,45],[760,45],[970,45],[1170,45],[1350,39],[1510,33],[1690,25],[1860,17],[2010,10]];

export function bridgeTop(x,z,margin=0){
  if(Math.abs(z-BRIDGE_Z)>11+margin||x<-520-margin||x>2010+margin)return -Infinity;
  for(let i=1;i<BRIDGE_SPANS.length;i++){
    const [end,to]=BRIDGE_SPANS[i];
    if(x>end&&i<BRIDGE_SPANS.length-1)continue;
    const [start,from]=BRIDGE_SPANS[i-1],t=Math.max(0,Math.min(1,(x-start)/(end-start)));
    const arch=start>=110&&start<970?176*t*(1-t):0;
    return from+(to-from)*t+3+arch;
  }
  return -Infinity;
}

export function harborFootprint(x,z,margin=0){
  const {west,east,south,north}=HARBOR;
  return x>west-margin&&x<east+margin&&z>south-margin&&z<north+margin;
}

// Keep the published skyline, port and runway fixed. The open water between them
// gives the aircraft enough room to turn and the giant a clear landing area.
