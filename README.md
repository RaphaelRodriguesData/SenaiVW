# SenaiVW · Supervisório e gêmeo digital da bancada ID. Buzz

Projeto Volkswagen (SENAI Volkswagen): supervisório (Arduino Uno central) e gêmeo digital 3D da bancada robotizada de montagem do VW ID. Buzz (3 braços robóticos: teste da bateria, instalação e casamento da carroceria).

## Pastas

| Pasta | O que tem |
|---|---|
| `entregas/` | Arquivos prontos: gêmeo digital offline (abre com duplo clique), VR da linha e VR da vista explodida (celular no VR Box), checklist da bancada e folha de ligações |
| `firmware/` | Códigos Arduino: central v3, R1, R2, R3 (fim no D2 + Bluetooth), carrinho (Nano + HC-06), configuração do HC-05 e Mega das pilhas (reprova ≤ 1,30 V) |
| `ponte/` | Ponte USB → WebSocket em Python (`serial_ws_bridge.py`), backend falso para testes e pacotes para instalar sem internet |
| `gemeo-digital/` | Código-fonte do gêmeo (Vite + React + TypeScript + three.js) |
| `*.bat` | Atalhos para Windows: instalar pacotes, iniciar a ponte, testar sem Arduino |

## Uso rápido (PC da bancada, Windows)

1. Instale o Python (marque **Add python.exe to PATH**) e rode `INSTALAR PACOTES PYTHON.bat`.
2. Grave os códigos da pasta `firmware/` com a IDE do Arduino.
3. Rode `INICIAR PONTE (bancada real).bat` e digite a COM do Uno central.
4. Abra `entregas/Gemeo Digital ID Buzz (offline).html` e clique em **Bancada real**.

O passo a passo completo, do PC vazio ao primeiro ciclo, está em `entregas/Checklist da bancada.html`.

## Desenvolvimento do gêmeo

```bash
cd gemeo-digital
npm install
npm run dev            # versão de desenvolvimento
npm run build:offline  # arquivo único em dist-offline/
npm run build:vr       # VR da linha (dist-vr/) e VR da vista explodida (dist-vr-exp/)
```

Site (GitHub Pages): https://raphaelrodriguesdata.github.io/SenaiVW/

## Protocolo (Uno central → PC, 9600 baud)

`R1;START` · `R1;DONE` · `R2;START` · `R2;DONE` · `R3;START` · `R3;DONE` · `SYS;STATE;IDLE|RUNNING|EMERGENCY` · `SYS;HB` · `ALARM;nível;origem;mensagem`. Comando aceito: `CMD;START`.

## Teste das pilhas

Pilhas de 1,5 V. O pack é reprovado se qualquer pilha medir **1,30 V ou menos**.

## Pendências

- Código do Arduino Mega (6 divisores de tensão) ainda não incluído.
- Confirmar os pinos dos servos do R3 (o código atual liga 7 servos).
