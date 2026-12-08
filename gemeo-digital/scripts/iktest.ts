import { Vector3 } from 'three'
import { inverse, forward, homePose, mountYaw } from '../src/sim/kinematics'
import { BANCADA } from '../src/config/bancada.config'
const P=BANCADA.postos
const t=(id:any,name:string,x:number,y:number,z:number)=>{for(const dy of [0,55]){const v=new Vector3(x/1000,(y+dy)/1000,z/1000);const s=inverse(id,v);const f=s&&forward(id,s);console.log(id,name.padEnd(14),'+'+dy,s?s.map(n=>n.toFixed(0)).join(','):'FORA DE ALCANCE',f?('err mm '+(f.tip.distanceTo(v)*1000).toFixed(1)+' dir.y '+f.toolDir.y.toFixed(2)):'')}}
for (const id of ['R1','R2','R3'] as const) console.log(id,'mount',(mountYaw(id)*57.3).toFixed(0),'home',homePose(id).map(n=>n.toFixed(0)).join(','))
t('R1','disp',P.dispositivo.pos[0],19+22,P.dispositivo.pos[1])
t('R2','disp',P.dispositivo.pos[0],19+22,P.dispositivo.pos[1])
t('R2','descarte',P.descarte.pos[0],22,P.descarte.pos[1])
t('R2','chassi',P.chassi.pos[0],8.6+22,P.chassi.pos[1])
t('R3','berco',P.berçoCarroceria.pos[0],10+111,P.berçoCarroceria.pos[1])
t('R3','chassi',P.chassi.pos[0],111,P.chassi.pos[1])
