import type { KickVisual } from "./gameplay/engine/kickAnimation";
const mix = (a:number,b:number,t:number) => a+(b-a)*t;
export function kickBallFrame(kick: Pick<KickVisual,"outcome"|"side"|"good">, phase: string, t: number, los: number) {
  t=Math.max(0,Math.min(1,t));
  const impactX=kick.side==="left"?401:599;
  const targetX=kick.outcome.startsWith("post")?impactX:kick.good?500: kick.side==="left"?330:670;
  const landingX=kick.outcome==="post-in"?mix(impactX,500,.45):kick.outcome==="post-out"?impactX+(kick.side==="left"?-75:75):targetX;
  if(phase==="snap")return {x:500,y:mix(los,los+80,t),size:22,angle:90};
  if(phase==="flight")return {x:mix(500,targetX,t),y:(1-t)**2*(los+80)+2*(1-t)*t*30+t*t*180,size:mix(27,12,t),angle:-70};
  if(phase==="post")return {x:mix(impactX,landingX,1-(1-t)**2),y:mix(180,kick.good?260:330,t)-20*Math.sin(t*Math.PI),size:mix(12,kick.good?9:17,t),angle:mix(0,kick.good?100:-190,t)};
  if(phase==="result")return {x:landingX,y:kick.outcome==="post-out"?330:260,size:kick.outcome==="post-out"?17:9,angle:90};
  return {x:500,y:phase==="idle"?los:los+80,size:22,angle:phase==="hold"?90:0};
}
