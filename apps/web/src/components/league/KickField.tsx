import { useEffect, useId, useState } from "react";
import type { AnimationPlan } from "./GameField";
import { Football } from "./Football";
import { PlayerImage } from "../players/PlayerImage";
import { kickBallFrame } from "./kickChoreography";
import "./KickField.css";

/** A fixed kicking camera keeps both the snap and the goalposts on screen. */
export function KickField({plan,phaseIndex=-1,endzoneText="AFL",endzoneColor="#163659",championship=false}:{
  plan:AnimationPlan;phaseIndex?:number;endzoneText?:string;endzoneColor?:string;championship?:boolean;
}) {
  const kick=plan.meta!.kicking!, phase=plan.phases[phaseIndex], id=useId().replace(/:/g,"");
  const [progress,setProgress]=useState(0);
  useEffect(()=>{
    setProgress(0); if(!phase)return;
    const start=performance.now();let frame=0;
    const animate=(now:number)=>{const t=Math.min(1,(now-start)/(phase.durationMs||1));setProgress(t);if(t<1)frame=requestAnimationFrame(animate);};
    frame=requestAnimationFrame(animate);return()=>cancelAnimationFrame(frame);
  },[phase,phaseIndex]);
  const phaseName=phase?.id??"idle", los=460+Math.min(70,Math.max(0,kick.distance-27)*1.5);
  const ball=kickBallFrame(kick,phaseName,progress,los);
  const inFlight=["flight","post","result"].includes(phaseName);
  const impact=phaseName==="post";
  const sprites=plan.players.map(player=>{
    const line=player.unit==="defense" ? player.role?.startsWith("DL") : !["QB","RB1"].includes(player.role??"");
    let x=line?500+((player.x??50)-50)*7:player.role==="LB1"?455:player.role==="LB2"?545:500;
    let y=player.unit==="defense"?line?los-37:los-85:player.id===kick.kickerId?los+115:player.id===kick.holderId?los+80:los;
    if(player.id===kick.kickerId&&phaseName!=="idle"&&phaseName!=="snap") {
      const approach=phaseName==="hold"?progress:1;x-=approach*17;y-=approach*31;
    }
    if(player.id===kick.holderId&&phaseName!=="idle") y+=phaseName==="snap"?progress*8:8;
    if(line&&phaseName!=="idle"&&phaseName!=="snap")y+=player.unit==="defense"?12:-12;
    return {...player,screenX:x,screenY:y};
  }).sort((a,b)=>a.screenY-b.screenY);
  return <section className="kick-field" aria-label={`${kick.distance}-yard kicking view`} data-phase={phaseName} data-outcome={phaseName==="idle"?"pending":kick.outcome}>
    <div className="kick-field__caption" role="status">{phase?.caption??`${kick.distance}-yard kick · Ready for the snap`}</div>
    <svg className="kick-field__scene" viewBox="0 0 1000 700" role="img" aria-label="Kicking formation and goalposts" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id={`turf-${id}`} x2="0" y2="1"><stop stopColor="#174c34"/><stop offset="1" stopColor="#2c7049"/></linearGradient></defs>
      <path d="M260 380H740L1000 700H0Z" fill={`url(#turf-${id})`}/>
      <path d="M260 380H740L764 410H236Z" fill={championship?"#071d49":endzoneColor}/>
      {[410,445,485,535,595,670].map((y,i)=><g key={y}><path d={`M${260-(y-380)*.81} ${y}H${740+(y-380)*.81}`} stroke="#fff" strokeWidth={i===0?3:1.5} opacity=".65"/>

      </g>)}
      <path d="M260 380L0 700M740 380L1000 700" stroke="#fff" strokeWidth="4"/>
      <path d={`M${260-(los-380)*.81} ${los}H${740+(los-380)*.81}`} stroke="#55aaff" strokeWidth="3" opacity=".8"/>
      <text x="500" y="403" className="kick-field__endzone" style={{fill:championship?"#e6bc56":"#fff",stroke:championship?"#b01922":"none",strokeWidth:championship?1:0}}>{endzoneText}</text>
      <ellipse cx="500" cy="389" rx="38" ry="8" fill="#0005"/>
      <image href="/images/field/goalpost.png" x="370" y="5" width="260" height="390" className={impact?"kick-field__post kick-field__post--impact":"kick-field__post"}/>
      {sprites.map(player=><g key={player.id} transform={`translate(${player.screenX},${player.screenY})`} className={`kick-field__player${player.id===kick.kickerId&&phaseName==="kick"?" kick-field__player--kicking":""}${player.id===kick.holderId&&phaseName!=="idle"?" kick-field__player--holding":""}`}>
        <ellipse rx="20" ry="5" fill="#0005"/>
        <foreignObject x="-27" y="-60" width="54" height="64"><PlayerImage player={{image:player.headUrl,jersey:player.jerseyUrl}} className="kick-field__portrait" fallback={<span className={`kick-field__fallback ${player.unit}`}>{player.name.charAt(0)}</span>}/></foreignObject>
        {player.id===kick.kickerId&&phaseName==="kick"&&<path d="M0 -7Q15 -5 27 -16" fill="none" stroke="#f3dfb8" strokeWidth="5" strokeLinecap="round"/>}
        <text y="15" textAnchor="middle">{player.name}</text>
      </g>)}
      {inFlight&&phaseName!=="result"&&<path d={`M500 ${los+80}Q500 30 ${ball.x} ${ball.y}`} fill="none" stroke="#fff" strokeWidth="2" opacity=".2" strokeDasharray="5 8"/>}
      {impact&&<circle cx={kick.side==="left"?401:599} cy="180" r={12+progress*22} fill="none" stroke="#ffdf52" strokeWidth="4" opacity={1-progress}/>}
      <g transform={`translate(${ball.x},${ball.y}) rotate(${ball.angle})`} data-testid="kick-football" data-x={ball.x} data-y={ball.y}>
        <foreignObject x={-ball.size/2} y={-ball.size/3} width={ball.size} height={ball.size*2/3}><Football motion={phaseName==="snap"||inFlight&&phaseName!=="result"?"tumble":"idle"}/></foreignObject>
      </g>
    </svg>
    <span className="kick-field__distance">{kick.distance} YARDS</span>
  </section>;
}
