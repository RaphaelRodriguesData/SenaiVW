#!/usr/bin/env python3
"""
Ponte Serial <-> WebSocket entre o Arduino mestre e o gêmeo digital (e o supervisório).

  R1/R2/R3/Mega --sinais--> Uno central --USB--> esta ponte --WebSocket--> gêmeo
                                               <------- comandos CMD;... <-------

Só este processo abre a porta USB. Qualquer número de telas (gêmeo, supervisório)
se conecta em ws://localhost:8765 e recebe as mesmas linhas.

Além de repassar as mensagens, a ponte diz ONDE a comunicação parou:
  LINK;USB;DOWN;COM3 não encontrada        porta não existe / cabo fora
  LINK;USB;UP;COM3 @ 9600
  LINK;MASTER;DOWN;sem dados há 3 s        porta aberta, mas o mestre não fala
  LINK;MASTER;UP
  LINK;R2;DOWN;...                         o central avisou que o R2 não respondeu (R2;STATUS;OFFLINE)
Se o cabo for desconectado, a ponte continua rodando e reabre a porta sozinha.

Mega do dispositivo (opcional, --mega COM10): a ponte abre também a USB do Mega
(Mega_Dispositivo_Pilhas, JSON a 115200) e transforma cada leitura em
  DISP;CELLS;1.52,1.49,...     tensões das 6 pilhas (enquanto há pack)
  DISP;RESULT;TESTING|OK|NOK|IDLE   veredito do Mega (pilha <= 1,30 V reprova)
  LINK;DISP;UP|DOWN;...        USB do Mega ok / sem dados

Instalação:  pip install pyserial websockets
Uso:
  python tools/serial_ws_bridge.py --list               # mostra as portas (ex.: COM3)
  python tools/serial_ws_bridge.py --port COM3          # Windows
  python tools/serial_ws_bridge.py --port /dev/ttyACM0  # Linux
  python tools/serial_ws_bridge.py --port COM9 --mega COM10   # central + Mega das pilhas
Opções: --baud 9600  --mega-baud 115200  --ws-port 8765  --log eventos.db (grava tudo num SQLite)

No supervisório, este arquivo pode virar o serial_manager.py: a função `on_serial_line`
é o ponto para ligar o protocol.py / state_manager.py / alarms.py de vocês.
"""
import argparse
import asyncio
import json
import sqlite3
import threading
import time

import serial
import serial.tools.list_ports
import websockets

SILENCE_S = 3.0          # robô que manda ângulos e parou
MASTER_SILENCE_S = 5.0   # o Uno central deve mandar algo (ao menos "SYS;HB") a cada ~1 s
NODES = ("R1", "R2", "R3")  # nós que mandam telemetria contínua pelo mestre

clients: set = set()
links: dict[str, tuple[str, str]] = {}  # id -> (UP|DOWN, detalhe)
last_rx = 0.0
last_node: dict[str, float] = {}
master_up_at = 0.0
last_mega = 0.0
mega_result = ""
MEGA_SILENCE_S = 3.0     # o Mega manda uma leitura a cada 0,5 s
MEGA_RESULT = {"SEM_PACK": "IDLE", "MEDINDO": "TESTING", "OK": "OK", "NOK": "NOK"}


def open_db(path):
    if not path:
        return None
    db = sqlite3.connect(path, check_same_thread=False)
    db.execute("CREATE TABLE IF NOT EXISTS mensagens (ts REAL, direcao TEXT, linha TEXT)")
    db.commit()
    return db


def log(db, direction, line):
    if db:
        db.execute("INSERT INTO mensagens VALUES (?,?,?)", (time.time(), direction, line))
        db.commit()


async def broadcast(line: str):
    dead = []
    for ws in clients:
        try:
            await ws.send(line)
        except Exception:
            dead.append(ws)
    for ws in dead:
        clients.discard(ws)


async def set_link(lid: str, state: str, detail: str = ""):
    """Publica a mudança de estado de um elo (só quando muda)."""
    if links.get(lid) == (state, detail):
        return
    links[lid] = (state, detail)
    print(f"[{lid}] {state} {detail}")
    await broadcast(f"LINK;{lid};{state};{detail}")


def on_serial_line(line: str) -> str | None:
    """Ponto de extensão: validar/transformar a linha antes de repassar (checksum, timestamp...).
    Retorne None para descartar a linha."""
    if line.count(";") < 1:
        return None  # ruído ou mensagem de debug do Arduino
    return line


class SerialPort:
    """Abre a porta, lê linhas numa thread e reabre sozinho se o cabo sair."""

    def __init__(self, port, baud, loop, queue, lid="USB", kind="LINE"):
        self.port, self.baud, self.loop, self.queue = port, baud, loop, queue
        self.lid, self.kind = lid, kind  # elo mostrado no gêmeo e tipo das linhas lidas
        self.ser = None
        self.lock = threading.Lock()

    def write(self, line: str) -> bool:
        with self.lock:
            if not self.ser:
                return False
            try:
                self.ser.write((line + "\n").encode())
                return True
            except serial.SerialException:
                return False

    def _emit(self, item):
        self.loop.call_soon_threadsafe(self.queue.put_nowait, item)

    def run(self):
        while True:
            try:
                ser = serial.Serial(self.port, self.baud, timeout=0.1)
            except serial.SerialException as e:
                msg = str(e).lower()
                why = "porta em uso por outro programa (feche o Monitor Serial da IDE)" if ("denied" in msg or "acesso negado" in msg or "busy" in msg) else f"{self.port} não encontrada"
                self._emit(("LINK", self.lid, "DOWN", why))
                time.sleep(2)
                continue
            time.sleep(2)  # o Uno reinicia ao abrir a porta
            with self.lock:
                self.ser = ser
            if self.lid == "USB":
                self._emit(("LINK", self.lid, "UP", f"{self.port} @ {self.baud}"))
            buf = b""
            try:
                while True:
                    chunk = ser.read(ser.in_waiting or 1)
                    if not chunk:
                        continue
                    buf += chunk
                    while b"\n" in buf:
                        raw, buf = buf.split(b"\n", 1)
                        line = raw.decode("utf-8", errors="replace").strip()
                        if line:
                            self._emit((self.kind, line))
            except (serial.SerialException, OSError):
                self._emit(("LINK", self.lid, "DOWN", "cabo USB desconectado"))
            finally:
                with self.lock:
                    self.ser = None
                try:
                    ser.close()
                except Exception:
                    pass
            time.sleep(1)


async def on_mega_line(line: str, db):
    """Uma leitura JSON do Mega das pilhas -> DISP;CELLS / DISP;RESULT para o gêmeo."""
    global last_mega, mega_result
    try:
        f = json.loads(line)
    except ValueError:
        return  # mensagem de inicialização ou linha cortada
    if not isinstance(f, dict) or "cells" not in f:
        return
    last_mega = time.time()
    await set_link("DISP", "UP")
    res = MEGA_RESULT.get(str(f.get("result", "")), "")
    if res and res != "IDLE":
        out = "DISP;CELLS;" + ",".join(f"{float(v):.3f}" for v in f["cells"])
        log(db, "rx", out)
        await broadcast(out)
    if res and res != mega_result:
        mega_result = res
        out = f"DISP;RESULT;{res}"
        log(db, "rx", out)
        await broadcast(out)
        if res in ("OK", "NOK"):
            print(f"[DISP] pack {res}: menor pilha {f.get('min_v', '?')} V (P{f.get('worst_cell', '?')}) {f.get('why', '')}")


async def pump(queue, db):
    global last_rx
    while True:
        item = await queue.get()
        if item[0] == "MEGA":
            await on_mega_line(item[1], db)
            continue
        if item[0] == "LINK":
            _, lid, state, detail = item
            await set_link(lid, state, detail)
            if lid == "USB" and state == "DOWN":
                for n in ("MASTER", *NODES):
                    links.pop(n, None)
                    last_node.pop(n, None)
            continue
        line = item[1]
        last_rx = time.time()
        if links.get("MASTER", ("",))[0] != "UP":
            global master_up_at
            master_up_at = time.time()
        await set_link("MASTER", "UP")
        out = on_serial_line(line)
        if out is None:
            continue
        node = out.split(";", 1)[0].upper()
        if node in NODES:
            if ";STATUS;OFFLINE" in out.upper():
                await set_link(node, "DOWN", "o Uno central não recebe resposta deste robô")
            else:
                if ";JOINTS;" in out.upper():
                    last_node[node] = time.time()  # só ângulos contínuos contam como "batimento"
                await set_link(node, "UP")
        elif node == "DISP" and mega_port_open:
            pass  # o Mega está ligado direto na ponte: o estado dele vem da USB dele
        elif node == "DISP" and ";STATUS;OFFLINE" in out.upper():
            await set_link("DISP", "DOWN", "o Uno central não recebe resposta do Mega")
        elif node == "DISP":
            await set_link("DISP", "UP")
        log(db, "rx", out)
        await broadcast(out)


mega_port_open = False


async def watchdog():
    """Detecta silêncio: mestre calado, ou mestre falando sem trazer dados de um robô."""
    while True:
        await asyncio.sleep(0.5)
        if mega_port_open and last_mega and time.time() - last_mega > MEGA_SILENCE_S and links.get("DISP", ("",))[0] == "UP":
            await set_link("DISP", "DOWN", f"Mega sem leituras há {MEGA_SILENCE_S:.0f} s (sketch carregado? 115200?)")
        if links.get("USB", ("", ""))[0] != "UP":
            continue
        now = time.time()
        if now - max(last_rx, 0) > MASTER_SILENCE_S:
            await set_link("MASTER", "DOWN", f"porta aberta, mas sem dados há {MASTER_SILENCE_S:.0f} s (sketch carregado? baud certo?)")
            continue
        for n in NODES:
            if n in last_node and now - last_node[n] > SILENCE_S and links.get(n, ("",))[0] == "UP":
                await set_link(n, "DOWN", f"sem telemetria há {SILENCE_S:.0f} s")
            elif last_node and n not in links and master_up_at and now - master_up_at > SILENCE_S:
                # só quando o firmware manda ângulos: os outros mandam e este nunca apareceu
                await set_link(n, "DOWN", "não mandou ângulos desde que o Uno central conectou")


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port")
    ap.add_argument("--baud", type=int, default=9600)
    ap.add_argument("--mega", help="porta USB do Mega das pilhas (opcional), ex.: COM10")
    ap.add_argument("--mega-baud", type=int, default=115200)
    ap.add_argument("--ws-port", type=int, default=8765)
    ap.add_argument("--log", help="arquivo SQLite para registrar todas as mensagens")
    ap.add_argument("--list", action="store_true", help="listar portas seriais e sair")
    a = ap.parse_args()

    if a.list or not a.port:
        print("Portas encontradas:")
        for p in serial.tools.list_ports.comports():
            print(f"  {p.device:12s} {p.description}")
        if not a.port:
            print("\nUse --port <PORTA> para iniciar a ponte.")
        return

    db = open_db(a.log)
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    port = SerialPort(a.port, a.baud, loop, queue)
    threading.Thread(target=port.run, daemon=True).start()
    if a.mega:
        if a.mega.upper() == a.port.upper():
            print("ERRO: --mega precisa ser a porta do Mega, diferente da porta do central.")
            return
        global mega_port_open
        mega_port_open = True
        mega = SerialPort(a.mega, a.mega_baud, loop, queue, lid="DISP", kind="MEGA")
        threading.Thread(target=mega.run, daemon=True).start()
        print(f"Mega das pilhas em {a.mega} @ {a.mega_baud}")

    async def handler(ws):
        clients.add(ws)
        print(f"tela conectada ({len(clients)})")
        # quem acabou de conectar recebe o estado atual de cada elo
        for lid, (state, detail) in links.items():
            await ws.send(f"LINK;{lid};{state};{detail}")
        try:
            async for msg in ws:
                for line in str(msg).splitlines():
                    if line.startswith("CMD;"):
                        if port.write(line):
                            log(db, "tx", line)
                            print("->", line)
                        else:
                            await ws.send(f"ALARM;ERROR;USB;Comando não enviado ({line}): USB não conectado")
        finally:
            clients.discard(ws)
            print(f"tela desconectada ({len(clients)})")

    try:
        server = await websockets.serve(handler, "localhost", a.ws_port)
    except OSError:
        print(f"ERRO: a porta {a.ws_port} já está em uso. Provavelmente a ponte já está aberta em outro terminal;")
        print("feche a outra janela ou use --ws-port 8766 (e mude o endereço na aba Conexão do gêmeo).")
        return
    async with server:
        print(f"WebSocket em ws://localhost:{a.ws_port}")
        await asyncio.gather(pump(queue, db), watchdog())


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
