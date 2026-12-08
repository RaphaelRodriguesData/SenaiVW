#!/usr/bin/env python3
"""Backend de teste: imita a ponte + Uno central mandando os eventos do ciclo ao gêmeo.

Uso:  pip install websockets   e depois   python tools/mock_backend.py
No gêmeo: topo -> "Bancada real" (ws://localhost:8765).
Não precisa de Arduino. Um ciclo a cada ~3 reprova a bateria.
"""
import asyncio
import websockets

LINKS = ["LINK;USB;UP;simulado", "LINK;MASTER;UP;"]

async def ciclo(ws):
    n = 0
    for l in LINKS:
        await ws.send(l)
    await ws.send("SYS;STATE;IDLE")
    while True:
        n += 1
        reprova = n % 3 == 0
        await ws.send("SYS;STATE;RUNNING")
        await ws.send("R1;START"); await asyncio.sleep(5)
        await ws.send("DISP;CELLS;1.45,1.47,0.82,1.46,1.43,1.45" if reprova else "DISP;CELLS;1.45,1.47,1.44,1.46,1.43,1.45")
        await ws.send("DISP;RESULT;NOK" if reprova else "DISP;RESULT;OK"); await asyncio.sleep(0.8)
        await ws.send("R1;DONE"); await asyncio.sleep(1.5)
        await ws.send("R2;START"); await asyncio.sleep(9)
        await ws.send("R2;DONE"); await asyncio.sleep(1)
        if not reprova:
            await ws.send("R3;START"); await asyncio.sleep(10)
            await ws.send("R3;DONE"); await asyncio.sleep(6)
        await ws.send("SYS;STATE;IDLE"); await asyncio.sleep(2)

async def batimento(ws):
    while True:
        await ws.send("SYS;HB"); await asyncio.sleep(1)

async def comandos(ws):
    async for msg in ws:
        print("<-", msg)

async def handler(ws):
    print("gêmeo conectado")
    await asyncio.gather(ciclo(ws), batimento(ws), comandos(ws))

async def main():
    async with websockets.serve(handler, "localhost", 8765):
        print("mock backend em ws://localhost:8765")
        await asyncio.Future()

asyncio.run(main())
