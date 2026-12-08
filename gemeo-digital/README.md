# Gêmeo digital · Bancada ID. Buzz

Simulação 3D interativa da bancada de montagem robotizada do VW ID. Buzz:
3 braços de 4+1 GDL, dispositivo de medição de pilhas, descarte e casamento
carroceria + chassi. Feito com Vite, React, TypeScript, Three.js
(@react-three/fiber + drei) e zustand.

## Rodar sem instalar nada (PC da escola, apresentação)

`npm run build:offline` gera **um único arquivo** `dist-offline/index.html` com tudo dentro
(código, modelos 3D e fontes). Copie para um pendrive e abra com duplo clique no Chrome ou Edge:
não precisa de Node, servidor nem internet.

## Rodar (desenvolvimento)

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # gera dist/ (abre em qualquer servidor estático)
```

## O que tem

- **Cena 3D na escala real**: mesa de 1052 × 794 mm, layout da animação do grupo, peças do CAD
  (dispositivo de medição, case da bateria, berços, base plate 65 %, cremalheira, ID. Buzz 65 % = 309 × 129 × 111 mm).
- **Braços com o CAD real** (`Robotic Arm.iam`, recuperado do RoboticArmControlSystem), juntas
  base / braço / antebraço / punho pitch / punho yaw + garra (R2) ou eletroímã (R1, R3).
  Servos de 0 a 180°, cinemática direta e inversa em `src/sim/kinematics.ts`.
- **Ciclo** (um por vez — o R1 só testa a próxima bateria depois do casamento):
  operador coloca a bateria no berço cinza → R1 desce as 6 pontas de prova (divisores de tensão) e o
  Mega lê as pilhas → R2 leva ao descarte (pack não conforme) ou instala no assoalho → R3 faz o
  casamento com a carroceria → o ID. Buzz sai andando (Nano no assoalho) e a bancada recebe outro assoalho.
- **Arduinos**: Uno central (mestre/supervisório), um Uno por robô, Mega no dispositivo (leitura das
  pilhas) e Nano no assoalho. R1: 5 servos + sensores · R2: 5 servos + garra · R3: 5 servos + eletroímã.
- **Máquinas de estado**: sistema (OFFLINE → INITIALIZING → IDLE → RUNNING ⇄ PAUSED → ERROR / EMERGENCY → COMPLETED) e uma por robô.
- **HMI** (padrão ISA-101): START / PAUSE / STOP (fim do ciclo) / RESET / EMERGÊNCIA, régua do ciclo,
  contadores, tensões das pilhas, cartões dos robôs, jog manual por junta, alarmes e eventos, câmeras.
  A botoeira 3D também é clicável (verde = start, cogumelo = emergência).
- **Injeção de falhas**: pilha descarregada, taxa de defeito, servo travado, perda de comunicação (USB, Uno central, cada robô, Mega).

## Recursos para a apresentação e a calibração

- **Seguir etapa** (barra de câmeras): a câmera vai até o posto que está trabalhando.
- **Medir** (barra de câmeras): grade de 50 mm na placa; clique em um ponto para ler X/Z em mm e copiar no formato do config.
- **Jog manual + pontos gravados**: o mesmo fluxo dos robôs (potenciômetro por servo + botão de gravar). Grave posições, reproduza a sequência na simulação e use *Copiar para o Arduino* para colar a matriz de ângulos no sketch. Mostra também a posição da ponta da ferramenta em mm.
- **Duas telas** (topo): **Operação** (cena 3D + comandos, com uma faixa de resumo embaixo: alarme pendente, último evento, montados/descartes/ciclo médio) e **Dados** (indicadores, tempo de ciclo por veículo, menor tensão de cada pack contra o limite, tabelas de alarmes e eventos com filtros e busca, exportação CSV de produção, testes, eventos e alarmes, e **relatório PDF** A4 com indicadores, gráficos e tabelas). A simulação continua rodando na tela Dados. Link direto: `#dados`.

## Calibrar com a bancada real

Tudo que é físico está em **`src/config/bancada.config.ts`**: posição dos robôs e postos (mm),
sentido de cada servo (`sentido`), limites, alturas de apoio, limite de tensão (1,20 V), velocidades.
As poses de pega/entrega são calculadas por cinemática inversa a partir dessas posições,
então mover um posto no config já ajusta o movimento.

## Comunicação com a bancada real

```
R1 ─┐ fios Mandar/Receber
R2 ─┤ (sinal de início / fim)
R3 ─┼──────────────► Uno central ──USB──► ponte Python ──WebSocket──► gêmeo digital
Mega┘                (supervisório)  9600   serial_ws_bridge.py  ws://localhost:8765
```

O Uno central já comanda a sequência (manda o início para um robô e espera o fim). Para o gêmeo
acompanhar, basta ele **imprimir esses eventos pela USB** — não precisa mandar os ângulos dos servos:

```
R1;START   ...   DISP;CELLS;1.45,1.47,...   DISP;RESULT;OK   R1;DONE
R2;START   ...   R2;DONE      R3;START   ...   R3;DONE
SYS;HB     (a cada ~1 s, mostra que o central está vivo)
```

O gêmeo anima cada robô quando chega o START, com os mesmos movimentos da simulação. Se um dia o
firmware mandar os ângulos reais (`R1;JOINTS;90,45,120,30,90`), eles têm prioridade sobre a animação.

- `tools/firmware/central_eventos/` — o que acrescentar no sketch do Uno central.
- `tools/firmware/teste_eventos/` — teste: imita o central (sem robôs) para validar PC + ponte + gêmeo.
- `tools/firmware/teste_telemetria/` — teste do modo opcional com ângulos.
- `tools/mock_backend.py` — o mesmo teste sem Arduino nenhum.

Passo a passo:
1. Feche a IDE do Arduino (o Monitor Serial prende a porta).
2. `pip install pyserial websockets` (uma vez).
3. `python tools\serial_ws_bridge.py --list` para descobrir a porta (ex.: COM9).
4. `python tools\serial_ws_bridge.py --port COM9` e deixe o terminal aberto.
5. No gêmeo: topo → **Bancada real**.

### Onde está o erro

O gêmeo acompanha cada elo da cadeia e mostra **o primeiro que falhou** (no topo, na faixa de
alarmes e na aba Conexão, com o que conferir). Os elos depois dele aparecem como "sem dados".
Os LEDs dos Arduinos na cena 3D ficam verdes/vermelhos conforme o elo.

| Mensagem | Quem detecta | O que conferir |
|---|---|---|
| Backend Python não conectado | gêmeo | a ponte está rodando? endereço certo na aba Conexão? |
| USB não conectado | ponte | cabo, porta COM, Monitor Serial da IDE fechado |
| Uno central não responde | ponte (5 s sem nada, nem `SYS;HB`) | sketch carregado, `Serial.println`, baud 9600 |
| R1/R2/R3 não respondeu | gêmeo (START sem DONE em 120 s) ou central (`R2;STATUS;OFFLINE`) | fios de início/fim da corrente, pull-downs de 10k, GND comum, alimentação do robô |
| Mega do dispositivo não respondeu | central (`DISP;STATUS;OFFLINE`) | ligação Mega ↔ central, divisores de tensão |

Na simulação dá para provocar cada uma: **Falhas → Perda de comunicação**.

## Estrutura

```
src/config/bancada.config.ts   medidas, posições, limites (edite aqui)
src/sim/kinematics.ts          FK/IK do braço (mesma cadeia usada na cena)
src/sim/world.ts               estado vivo: servos, peças, pega/soltura por proximidade
src/data/SimulationSource.ts   ciclo, estados, teste das pilhas, falhas
src/data/WebSocketSource.ts    modo REAL (eventos do Uno central)
src/data/EventAnimator.ts      anima os robôs a partir dos eventos START/DONE
src/data/cell.ts               movimentos comuns à simulação e ao modo real
src/store/useTwin.ts           estado da HMI (zustand)
src/scene/*                    cena 3D
src/hmi/*                      painéis da interface
tools/convert_models.py        CAD (STL/STEP/.iam) -> public/models/*.glb.txt
tools/mock_backend.py          backend falso para testar o modo REAL
tools/serial_ws_bridge.py      ponte Uno central (USB) <-> WebSocket
tools/firmware/                referência e testes para o Uno central
```

Testes rápidos sem navegador: `npm run test:ik` (alcance de todos os postos), `npm run test:sim` (5 min de produção). `npm run report:sample` gera um PDF de exemplo com 5 min de produção simulada.

No console do navegador, `twin.useTwin.getState()` mostra o estado completo e
`twin.engine.source` dá acesso aos comandos.

## Pendências para confirmar com o grupo

- **Limite de tensão por pilha**: hoje 1,20 V (`teste.limiteV`). O grupo vai mudar no fim do projeto — confirmar o valor final.
- **Veículo saindo andando** depois do casamento: ideia ainda em aberto (`veiculo.saiAndando` liga/desliga).
- **Posições exatas** de cada posto na placa (hoje iguais à animação) — use o modo Medir para comparar.
- **Firmware do Uno central** imprimindo `Rn;START`, `Rn;DONE`, `DISP;...` e `SYS;HB` (modo real ainda não testado).

## Origem dos modelos

- Braço: geometria do `Robotic Arm.iam` incluída no RoboticArmControlSystem (Nathan Lopes, Lucas Piemonteze, Marcel De Oliveira Santos — SENAI 2TC-D). Pivôs aproximados; calibre os sentidos no config.
- Peças da bancada e carroceria: arquivos CAD do grupo (`Elementos em CAD - Projeto`). A carroceria foi reduzida de 1,7 mi para 60 mil triângulos.
