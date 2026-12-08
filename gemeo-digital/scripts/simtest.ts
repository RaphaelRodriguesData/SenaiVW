/** Roda a produção sem navegador: npm run test:sim */
import { engine } from '../src/data/engine'
import { useTwin } from '../src/store/useTwin'
import { world } from '../src/sim/world'
const s = useTwin.getState
const run = (sec: number) => { for (let i = 0; i < sec * 60; i++) engine.tick(1 / 60) }
run(6)
engine.source.start()
run(300)
const c = s().counters
console.log('5 min de produção ·', 'sys', s().sys, '·', c.produced, 'montados,', c.approved, 'aprovadas,', c.rejected, 'descartadas · ciclo médio', c.avgCycle?.toFixed(1), 's')
const errs = s().alarms.filter(a => a.level !== 'WARNING')
if (errs.length) console.log('ALARMES:', errs.map(a => a.msg))
const loose = [...world.objects.values()].filter(o => !o.slot && !o.holder)
if (loose.length) console.log('PEÇAS FORA DE POSIÇÃO:', loose.map(o => o.id))
