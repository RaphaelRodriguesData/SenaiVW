/** Gera um PDF de exemplo com 5 min de produção simulada: npm run report:sample */
import { writeFileSync } from 'node:fs'
import { engine } from '../src/data/engine'
import { useTwin } from '../src/store/useTwin'
import { BANCADA } from '../src/config/bancada.config'
import { buildReport } from '../src/report/buildReport'

const s = useTwin.getState
// relógio acompanha o tempo simulado, para os horários do exemplo ficarem realistas
let clock = Date.now()
Date.now = () => clock
const run = (sec: number) => { for (let i = 0; i < sec * 60; i++) { clock += 1000 / 60; engine.tick(1 / 60) } }
run(6)
s().set({ faults: { ...s().faults, rejectRate: 0.25 } })
engine.source.start()
run(300)
const st = s()
const doc = buildReport({
  history: st.history, tests: st.tests, alarms: st.alarms, events: st.events, counters: st.counters,
  mode: st.mode, limitV: BANCADA.teste.limiteV, generatedAt: new Date(clock),
})
const out = process.argv[2] ?? 'relatorio-exemplo.pdf'
writeFileSync(out, Buffer.from(doc.output('arraybuffer')))
console.log('PDF gerado:', out, `${st.counters.produced} veículos, ${st.tests.length} testes`)
