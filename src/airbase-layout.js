import {axes,smooth} from "./math.js";

export const AIRBASE={
  x:324,z:-1446,height:26,yaw:-.2422321,length:432,width:42,start:-184
};
export const RUNWAY_DECK=AIRBASE.height+.24;
export const RUNWAY_WHEELS=RUNWAY_DECK+2.24;
export const runwayAxes=axes(AIRBASE.yaw,0);

export function baseCoordinates(x,z){
  const dx=x-AIRBASE.x,dz=z-AIRBASE.z;
  return [dx*runwayAxes.right[0]+dz*runwayAxes.right[2],
    dx*runwayAxes.forward[0]+dz*runwayAxes.forward[2]];
}

export function baseGrading(x,z){
  if(Math.abs(x-AIRBASE.x)>270||Math.abs(z-AIRBASE.z)>340)return 0;
  const [a,b]=baseCoordinates(x,z);
  const side=Math.abs(a+52),along=Math.abs(b);
  const outside=Math.max(side-103,along-234,(side+along-320)*.7071);
  return 1-smooth(-2,24,outside);
}

export function baseFootprint(x,z,margin){
  if(Math.abs(x-AIRBASE.x)>230||Math.abs(z-AIRBASE.z)>305)return false;
  const [a,b]=baseCoordinates(x,z);
  return Math.abs(a)<25+margin&&Math.abs(b)<221+margin ||
    a>-139-margin&&a<-15+margin&&b>-165-margin&&b<76+margin;
}
