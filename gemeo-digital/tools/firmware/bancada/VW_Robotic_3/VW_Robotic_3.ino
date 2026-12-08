
/*
  SENAI VOLKSWAGEN - BRACO ROBOTICO

  Arduino Uno
  6 eixos / 7 servomotores
  Eletroima no D12 - rele ativo LOW
  Contatos COM/NA (normalmente aberto)
  USB Serial: 9600 baud
  Memoria EEPROM: ate 55 pontos

  Eletroima:
  M 1 ou 1 = LIGAR
  M 0 ou 0 = DESLIGAR

  No perfil NA:
  HIGH = rele desacionado, contato NA aberto, eletroima OFF
  LOW  = rele acionado, contato NA fechado, eletroima ON

  A1 = linha da EMERGENCIA UNICA NF (comum a todos os robos e ao
  D3 do central). Normal = LOW; acionada ou fio solto = HIGH.
  A0 + GND = botao REARMAR apos emergencia
  RESET serial tambem rearma depois de soltar emergencia.
  Emergencia interrompe o ciclo, zera o indice e desliga o ima;
  NAO APAGA os pontos salvos na EEPROM.
  D13 entrada: HIGH vindo do D12 do Arduino do ROBO 2.
  D2 saida (NOVO): pulso HIGH de 1000 ms para o Arduino CENTRAL
  avisando FIM DO CICLO. So ocorre quando o ciclo foi disparado
  pelo D13 e terminou; RUN pelo app nao gera o pulso.
  BLUETOOTH (NOVO): HC-05 mestre em D3 (RX) e D4 (TX), 9600.
  No fim do ciclo disparado pelo D13 envia "GO" ao carrinho (HC-06).
  Teste manual: digite CARRO no Monitor Serial (9600).
  Borda LOW->HIGH: vai para HOME, aguarda, executa UMA vez
  o ciclo salvo na EEPROM. HIGH continuo nao repete.
  Para novo ciclo: central coloca LOW e depois HIGH.
  Nao ha partida automatica ao ligar a placa.
  HOME programada: 90, 100, 115, 60, 90, 60 graus.
  Importante: D13 precisa de resistor pull-down 10k a GND.
  EMERGENCIA POR SOFTWARE NAO SUBSTITUI CORTE FISICO DE ENERGIA.
*/

#ifndef ARM_WITH_MAGNET
#define ARM_WITH_MAGNET 1
#endif

#ifndef ARM_START_PIN
#define ARM_START_PIN A0
#endif

#ifndef ARM_STOP_PIN
#define ARM_STOP_PIN A1
#endif

#ifndef ARM_MAGNET_PIN
#define ARM_MAGNET_PIN 12
#endif

#ifndef ARM_RESERVE_BLUETOOTH_PINS
#define ARM_RESERVE_BLUETOOTH_PINS 1
#endif

#ifndef ARM_AUTOSTART_WITH_MAGNET
#define ARM_AUTOSTART_WITH_MAGNET 0
#endif

#if ARM_AUTOSTART_WITH_MAGNET != 0 && ARM_AUTOSTART_WITH_MAGNET != 1
#error "ARM_AUTOSTART_WITH_MAGNET precisa ser 0 ou 1."
#endif

#if defined(ARM_MAGNET_ACTIVE_HIGH) && (defined(ARM_RELAY_ACTIVE_HIGH) || defined(ARM_RELAY_NORMALLY_CLOSED))
#error "Escolha a configuracao de rele/contato OU o nivel legado, sem misturar."
#endif

#ifndef ARM_RELAY_ACTIVE_HIGH
#define ARM_RELAY_ACTIVE_HIGH 0
#endif

#ifndef ARM_RELAY_NORMALLY_CLOSED
#define ARM_RELAY_NORMALLY_CLOSED 0
#endif

#ifndef ARM_MAGNET_ACTIVE_HIGH
#define ARM_MAGNET_ACTIVE_HIGH (ARM_RELAY_ACTIVE_HIGH != ARM_RELAY_NORMALLY_CLOSED)
#endif

#if (ARM_RELAY_ACTIVE_HIGH != 0 && ARM_RELAY_ACTIVE_HIGH != 1) || (ARM_RELAY_NORMALLY_CLOSED != 0 && ARM_RELAY_NORMALLY_CLOSED != 1)
#error "As configuracoes de rele/contato devem ser 0 ou 1."
#endif

#if ARM_WITH_MAGNET && (ARM_RELAY_ACTIVE_HIGH != 0 || ARM_RELAY_NORMALLY_CLOSED != 0 || ARM_MAGNET_ACTIVE_HIGH != 0)
#error "Este perfil requer rele ativo LOW e contato COM/NA: ON=LOW, OFF=HIGH."
#endif

#include <Arduino.h>
#include <Servo.h>
#include <SoftwareSerial.h>
#include <EEPROM.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

const uint8_t AXIS_COUNT = 6;
const uint8_t MAX_POINTS = 55;
const uint16_t BANK_SIZE = 512;
const uint8_t HEADER_SIZE = 16;
const uint8_t POINT_SIZE = 9;
const uint8_t COMMIT_MARKER = 0xA5;

const uint8_t START_PIN = ARM_START_PIN;
const uint8_t STOP_PIN = ARM_STOP_PIN;
const uint8_t MAGNET_PIN = ARM_MAGNET_PIN;

const byte RELE = MAGNET_PIN;
// COM/NA: acionar bobina (LOW) LIGA o ima; desacionar (HIGH) DESLIGA.
const byte ELETROIMA_ON = LOW;
const byte ELETROIMA_OFF = HIGH;
// NF unica da bancada: HIGH = botao acionado ou fio solto.
const byte EMERGENCIA_PRESSIONADA = HIGH;


static_assert(
  START_PIN != STOP_PIN &&
  START_PIN != MAGNET_PIN &&
  STOP_PIN != MAGNET_PIN,
  "Inicio, parada e rele precisam de pinos diferentes."
);

static_assert(
  START_PIN >= 2 && START_PIN <= 19 &&
  (START_PIN < 5 || START_PIN > 11),
  "Pino Iniciar reservado ao USB ou aos servos."
);

static_assert(
  STOP_PIN >= 2 && STOP_PIN <= 19 &&
  (STOP_PIN < 5 || STOP_PIN > 11),
  "Pino Parar reservado ao USB ou aos servos."
);

static_assert(
  MAGNET_PIN >= 2 && MAGNET_PIN <= 19 &&
  (MAGNET_PIN < 5 || MAGNET_PIN > 11),
  "Pino do rele reservado ao USB ou aos servos."
);

#if ARM_RESERVE_BLUETOOTH_PINS
static_assert(
  START_PIN != 3 && START_PIN != 4 &&
  STOP_PIN != 3 && STOP_PIN != 4 &&
  MAGNET_PIN != 3 && MAGNET_PIN != 4,
  "D3 e D4 reservados ao Bluetooth; mova botoes e rele."
);
#endif

const uint8_t SIGNAL_PIN = 13; // IN: D12 do ROBO 2 (5V)
const uint8_t PINO_FIM = 2;     // OUT: pulso de fim -> D7 do CENTRAL
const uint32_t TEMPO_PULSO_FIM_MS = 1000;
static_assert(START_PIN != PINO_FIM && STOP_PIN != PINO_FIM &&
              MAGNET_PIN != PINO_FIM && SIGNAL_PIN != PINO_FIM,
              "D2 reservado para o pulso de fim do ciclo.");
bool cicloPorD13 = false;

// HC-05: TX do modulo -> D3 do Uno; RX do modulo <- D4 (com divisor 1k/2k).
SoftwareSerial bluetooth(3, 4);  // RX, TX

// Manda GO 3 vezes: o carrinho ignora repeticoes, mas se uma se perder
// as outras chegam. Cada GO leva ~3 ms a 9600 baud.
void mandarCarroAndar() {
  for (uint8_t i = 0; i < 3; ++i) {
    bluetooth.print(F("GO\n"));
    delay(40);
  }
  Serial.println(F("BT GO ENVIADO"));
}
bool pulsoFimAtivo = false;
uint32_t pulsoFimInicio = 0;

void cancelarPulsoFim() {
  digitalWrite(PINO_FIM, LOW);
  pulsoFimAtivo = false;
}
const uint16_t SIGNAL_DEBOUNCE_MS = 30;
const uint16_t HOME_MOVE_MS = 1600;
const uint16_t HOME_HOLD_MS = 350;

const uint16_t FRAME_MILLIS = 20;

const uint8_t INITIAL_ANGLES[AXIS_COUNT] = {
  90, 100, 115, 60, 90, 60
};

Servo servo1;
Servo servo2;
Servo servo3;
Servo servo4;
Servo servo5;
Servo servo6;
Servo servo7;

struct BankInfo {
  uint8_t count;
  uint8_t flags;
  uint16_t generation;
  uint16_t crc;
};

struct ButtonInput {
  uint8_t raw;
  uint8_t stable;
  uint32_t changedAt;
  bool ready;
};

int8_t activeBank = -1;

BankInfo activeInfo = {0, 0, 0, 0};

bool running = false;
bool autostartPending = false;
bool uploading = false;
bool magnetOn = false;
bool emergenciaTravada = false;
bool servosConfigurados = false;

// Entrada digital do ROBO 2; precisa resistor 10k pull-down.
bool sinalUltimaLeitura = false;
bool sinalEstavel = false;
uint32_t sinalMudouEm = 0;

bool homeAtiva = false;
uint32_t homeIniciouEm = 0;
uint32_t homeUltimoFrame = 0;
uint8_t homeOrigem[AXIS_COUNT];

uint8_t currentAngles[AXIS_COUNT];
uint8_t segmentFrom[AXIS_COUNT];
uint8_t segmentTarget[POINT_SIZE];

uint8_t segmentIndex = 0;

uint32_t segmentStarted = 0;
uint32_t lastFrame = 0;
uint32_t bootMillis = 0;

uint8_t uploadBank = 0;
uint8_t uploadCount = 0;
uint8_t uploadFlags = 0;
uint8_t nextUploadPoint = 0;

uint16_t uploadGeneration = 0;

char linha[112];
uint8_t tamanho = 0;
bool descartarLinha = false;

ButtonInput startButton; // A0: iniciar ciclo / rearmar emergencia

// ====================================
// CONTROLE DA MEMORIA EEPROM
// ====================================

uint16_t crcByte(uint16_t crc, uint8_t value) {
  crc ^= (uint16_t)value << 8;

  for (uint8_t bit = 0; bit < 8; ++bit)
    crc = (crc & 0x8000)
      ? (uint16_t)((crc << 1) ^ 0x1021)
      : (uint16_t)(crc << 1);

  return crc;
}

uint16_t read16(const uint8_t *bytes) {
  return (uint16_t)bytes[0] |
         ((uint16_t)bytes[1] << 8);
}

void write16(uint8_t *bytes, uint16_t value) {
  bytes[0] = (uint8_t)value;
  bytes[1] = (uint8_t)(value >> 8);
}

bool validPoint(const uint8_t *point, uint8_t flags) {
  if (point[0] > 90) return false;

  for (uint8_t axis = 1; axis < AXIS_COUNT; ++axis)
    if (point[axis] > 180) return false;

  if (point[6] > 2 ||
      (point[6] != 2 && !(flags & 2)))
    return false;

  uint16_t duration = read16(point + 7);

  return duration >= 200 && duration <= 2000;
}

void readPoint(
  uint8_t bank,
  uint8_t index,
  uint8_t *point
) {
  uint16_t address =
    (uint16_t)bank * BANK_SIZE +
    HEADER_SIZE +
    (uint16_t)index * POINT_SIZE;

  for (uint8_t offset = 0;
       offset < POINT_SIZE;
       ++offset)
    point[offset] = EEPROM.read(address + offset);
}

bool payloadCrc(
  uint8_t bank,
  uint8_t count,
  uint8_t flags,
  uint16_t &result
) {
  uint16_t crc = 0xFFFF;

  crc = crcByte(crc, 1);
  crc = crcByte(crc, count);
  crc = crcByte(crc, flags & 1);
  crc = crcByte(crc, (flags >> 1) & 1);

  uint8_t point[POINT_SIZE];

  for (uint8_t index = 0; index < count; ++index) {
    readPoint(bank, index, point);

    if (!validPoint(point, flags))
      return false;

    for (uint8_t offset = 0;
         offset < POINT_SIZE;
         ++offset)
      crc = crcByte(crc, point[offset]);
  }

  result = crc;
  return true;
}

bool readBank(uint8_t bank, BankInfo &info) {
  if (bank > 1 ||
      EEPROM.length() < 2 * BANK_SIZE)
    return false;

  uint8_t header[HEADER_SIZE];

  uint16_t address = (uint16_t)bank * BANK_SIZE;

  for (uint8_t offset = 0;
       offset < HEADER_SIZE;
       ++offset)
    header[offset] = EEPROM.read(address + offset);

  if (header[15] != COMMIT_MARKER ||
      header[0] != 'V' ||
      header[1] != 'W' ||
      header[2] != 'R' ||
      header[3] != 'A' ||
      header[4] != 1 ||
      header[5] < 1 ||
      header[5] > MAX_POINTS ||
      header[6] > 3 ||
      header[7] != 0 ||
      header[14] != 0)
    return false;

  uint16_t headerCrc = 0xFFFF;

  for (uint8_t offset = 0; offset < 12; ++offset)
    headerCrc = crcByte(headerCrc, header[offset]);

  if (headerCrc != read16(header + 12))
    return false;

  uint16_t crc;

  if (!payloadCrc(bank, header[5], header[6], crc) ||
      crc != read16(header + 10))
    return false;

  info.count = header[5];
  info.flags = header[6];
  info.generation = read16(header + 8);
  info.crc = crc;

  return true;
}

void loadActiveBank() {
  BankInfo first, second;

  bool validFirst = readBank(0, first);
  bool validSecond = readBank(1, second);

  activeBank = -1;
  activeInfo = BankInfo{0, 0, 0, 0};

  if (validFirst &&
      (!validSecond ||
       (int16_t)(second.generation -
                 first.generation) <= 0)) {

    activeBank = 0;
    activeInfo = first;

  } else if (validSecond) {

    activeBank = 1;
    activeInfo = second;
  }
}

// ====================================
// CONTROLE DO ELETROIMA - D12
// ====================================

void writeAxis(uint8_t axis, uint8_t angle);

void aplicarEletroima(bool on) {
#if ARM_WITH_MAGNET
  // Em emergencia, NUNCA permita a energizacao do rele.
  if (emergenciaTravada) on = false;

  // Escreve mesmo sem mudanca, evitando confiar apenas no estado interno.
  digitalWrite(RELE, on ? ELETROIMA_ON : ELETROIMA_OFF);
  magnetOn = on;
#else
  (void)on;
  magnetOn = false;
#endif
}

void configurarServos() {
  if (servosConfigurados) return;
  servo1.attach(5, 510, 1200);
  servo2.attach(11, 650, 1400);
  servo3.attach(6, 650, 1400);   // segundo servo do ombro (espelhado)
  servo4.attach(7, 650, 1400);
  servo5.attach(8, 650, 1400);
  servo6.attach(9, 800, 1290);
  servo7.attach(10, 700, 1290);
  servosConfigurados = true;

  // O braço pode mover-se ate estas posicoes ao energizar os servos.
  for (uint8_t axis = 0; axis < AXIS_COUNT; ++axis)
    writeAxis(axis, INITIAL_ANGLES[axis]);
}

// Emergencia: interrompe e reinicia indice, descarta upload incompleto
// e desliga o eletroima. A EEPROM ja gravada permanece intacta.
void acionarEmergencia() {
  if (emergenciaTravada) return;
  emergenciaTravada = true;
  cicloPorD13 = false;
  cancelarPulsoFim();
  running = false;
  autostartPending = false;
  uploading = false;
  homeAtiva = false;
  segmentIndex = 0;
  tamanho = 0;
  descartarLinha = false;
  aplicarEletroima(false);
  Serial.println(F("EMERGENCY 1"));
}

void rearmarEmergencia() {
  if (digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA) {
    Serial.println(F("ERRO: solte a emergencia primeiro"));
    return;
  }
  emergenciaTravada = false;
  aplicarEletroima(false);
  configurarServos();
  segmentIndex = 0;
  Serial.println(F("EMERGENCY 0"));
}

// ====================================
// CONTROLE DOS SERVOMOTORES
// ====================================

void writeAxis(uint8_t axis, uint8_t angle) {
  currentAngles[axis] = angle;
  if (!servosConfigurados || emergenciaTravada) return;

  switch (axis) {
    case 0:
      servo1.write(angle);
      break;

    case 1:
      servo2.write(angle);
      servo3.write(180 - angle);
      break;

    case 2:
      servo4.write(angle);
      break;

    case 3:
      servo5.write(angle);
      break;

    case 4:
      servo6.write(angle);
      break;

    case 5:
      servo7.write(angle);
      break;
  }
}

// ====================================
// EXECUCAO DOS MOVIMENTOS
// ====================================

void stopPlayback() {
  cicloPorD13 = false;
  cancelarPulsoFim();
  running = false;
  homeAtiva = false;
  autostartPending = false;
  segmentIndex = 0;
}

void startSegment(uint32_t now) {
  readPoint(
    (uint8_t)activeBank,
    segmentIndex,
    segmentTarget
  );

  memcpy(
    segmentFrom,
    currentAngles,
    AXIS_COUNT
  );

  segmentStarted = now;
  lastFrame = now;
}

bool startPlayback(uint32_t now) {
  cicloPorD13 = false;   // RUN pelo app nao avisa o central
  running = false;
  autostartPending = false;

  if (uploading || emergenciaTravada ||
      digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA)
    return false;

  loadActiveBank();

  if (activeBank < 0 ||
      ((activeInfo.flags & 2) && !ARM_WITH_MAGNET))
    return false;

  running = true;
  segmentIndex = 0;

  startSegment(now);

  return true;
}

// Recebe um NOVO HIGH do ROBO 2, coloca o braco na HOME
// de forma gradual e so depois inicia a EEPROM.
void iniciarHomeAntesDoCiclo(uint32_t now) {
  if (emergenciaTravada || uploading || running || homeAtiva ||
      digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA)
    return;
  loadActiveBank();
  if (activeBank < 0 || activeInfo.count == 0) {
    Serial.println(F("CYCLE ERROR NO EEPROM"));
    return;
  }

  aplicarEletroima(false);
  memcpy(homeOrigem, currentAngles, AXIS_COUNT);
  homeAtiva = true;
  homeIniciouEm = now;
  homeUltimoFrame = now - FRAME_MILLIS;
  Serial.println(F("HOME START"));
}

void atualizarSinalCentral(uint32_t now) {
  bool leitura = digitalRead(SIGNAL_PIN) == HIGH;
  if (leitura != sinalUltimaLeitura) {
    sinalUltimaLeitura = leitura;
    sinalMudouEm = now;
  }
  if (leitura != sinalEstavel &&
      (uint32_t)(now - sinalMudouEm) >= SIGNAL_DEBOUNCE_MS) {
    sinalEstavel = leitura;
    if (sinalEstavel)
      iniciarHomeAntesDoCiclo(now);
  }
}

void tickHome(uint32_t now) {
  if (!homeAtiva || emergenciaTravada) return;
  const uint32_t elapsed = now - homeIniciouEm;

  if (elapsed >= (uint32_t)HOME_MOVE_MS + HOME_HOLD_MS) {
    for (uint8_t i = 0; i < AXIS_COUNT; ++i)
      writeAxis(i, INITIAL_ANGLES[i]);
    homeAtiva = false;
    if (startPlayback(now)) {
      cicloPorD13 = true;  // so este caminho gera o pulso de fim
      Serial.println(F("CYCLE START"));
    }
    else Serial.println(F("CYCLE ERROR START"));
    return;
  }

  if ((uint32_t)(now - homeUltimoFrame) < FRAME_MILLIS) return;
  homeUltimoFrame = now;
  uint32_t t = elapsed >= HOME_MOVE_MS ? HOME_MOVE_MS : elapsed;
  for (uint8_t i = 0; i < AXIS_COUNT; ++i) {
    int16_t delta = (int16_t)INITIAL_ANGLES[i] - homeOrigem[i];
    int16_t angle = (int16_t)homeOrigem[i] +
                    (int32_t)delta * (int32_t)t / HOME_MOVE_MS;
    writeAxis(i, (uint8_t)angle);
  }
}

void tickPlayback(uint32_t now) {
  if (emergenciaTravada ||
      digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA) {
    if (!emergenciaTravada) acionarEmergencia();
    return;
  }
  if (!running ||
      (uint32_t)(now - lastFrame) < FRAME_MILLIS)
    return;

  lastFrame = now;

  uint16_t duration = read16(segmentTarget + 7);

  uint32_t elapsed = now - segmentStarted;

  bool arrived = elapsed >= duration;

  for (uint8_t axis = 0;
       axis < AXIS_COUNT;
       ++axis) {

    int16_t delta =
      (int16_t)segmentTarget[axis] -
      segmentFrom[axis];

    int16_t angle = arrived
      ? segmentTarget[axis]
      : segmentFrom[axis] +
        (int32_t)delta * (int32_t)elapsed / duration;

    writeAxis(axis, (uint8_t)angle);
  }

  if (arrived) {

    if ((activeInfo.flags & 2) &&
        segmentTarget[6] != 2)
      aplicarEletroima(segmentTarget[6] == 1);

    ++segmentIndex;
    if (segmentIndex >= activeInfo.count) {
      // Um comando de partida executa UMA sequencia completa.
      // Eletroima sempre desligado ao finalizar.
      running = false;
      segmentIndex = 0;
      aplicarEletroima(false);
      Serial.println(F("CYCLE DONE"));
      if (cicloPorD13 && !emergenciaTravada) {
        digitalWrite(PINO_FIM, HIGH);
        pulsoFimAtivo = true;
        pulsoFimInicio = now;
        Serial.println(F("FIM D2 HIGH"));
        mandarCarroAndar();
      }
      cicloPorD13 = false;
    } else {
      startSegment(now);
    }
  }
}

// ====================================
// RESPOSTAS DA MEMORIA
// ====================================

void replyPrefix(uint16_t request) {
  Serial.print(F("MEM "));
  Serial.print(request);
  Serial.print(' ');
}

void replyError(
  uint16_t request,
  const char *code
) {
  replyPrefix(request);
  Serial.print(F("ERR "));
  Serial.println(code);
}

void replyStored(uint16_t request) {
  replyPrefix(request);

  Serial.print(F("STORED "));
  Serial.print(activeInfo.count);
  Serial.print(' ');
  Serial.print(activeInfo.crc);
  Serial.print(' ');
  Serial.print(activeInfo.flags & 1);
  Serial.print(' ');
  Serial.println((activeInfo.flags >> 1) & 1);
}

void replyReady(uint16_t request) {
  replyPrefix(request);

  Serial.print(F("READY 1 55 "));

  Serial.print(activeBank < 0
    ? 0 : activeInfo.count);
  Serial.print(' ');

  Serial.print(activeBank < 0
    ? 0 : activeInfo.crc);
  Serial.print(' ');

  Serial.print(activeBank < 0
    ? 0 : activeInfo.flags & 1);
  Serial.print(' ');

  Serial.print(activeBank < 0
    ? 0 : (activeInfo.flags >> 1) & 1);
  Serial.print(' ');

  Serial.print(running ? 1 : 0);
  Serial.print(' ');

  Serial.println(ARM_WITH_MAGNET ? 1 : 0);
}

bool readUnsigned(
  const char *&cursor,
  uint16_t &value
) {
  if (*cursor < '0' || *cursor > '9')
    return false;

  uint32_t parsed = 0;
  uint8_t digits = 0;

  do {
    if (++digits > 5) return false;

    parsed = parsed * 10 + (*cursor++ - '0');

    if (parsed > 65535) return false;

  } while (*cursor >= '0' && *cursor <= '9');

  value = (uint16_t)parsed;
  return true;
}

bool readArgs(
  const char *cursor,
  uint16_t *values,
  uint8_t count
) {
  for (uint8_t index = 0; index < count; ++index) {
    if (*cursor++ != ' ' ||
        !readUnsigned(cursor, values[index]))
      return false;
  }

  return *cursor == '\0';
}

// ====================================
// GRAVACAO DA EEPROM
// ====================================

bool beginUpload(
  uint8_t count,
  uint8_t autoStart,
  uint8_t withMagnet
) {
  if (emergenciaTravada ||
      EEPROM.length() < 2 * BANK_SIZE ||
      count < 1 ||
      count > MAX_POINTS ||
      autoStart > 1 ||
      withMagnet > 1 ||
      (withMagnet && !ARM_WITH_MAGNET))
    return false;

  stopPlayback();
  aplicarEletroima(false);
  loadActiveBank();

  uploadBank =
    activeBank < 0 ? 0 : 1 - (uint8_t)activeBank;

  uploadCount = count;

  uploadFlags =
    autoStart | (withMagnet << 1);

  uploadGeneration =
    activeBank < 0 ? 1 : activeInfo.generation + 1;

  nextUploadPoint = 0;

  EEPROM.update(
    (uint16_t)uploadBank * BANK_SIZE + 15,
    0
  );

  uploading = true;

  return true;
}

bool writeUploadPoint(
  uint16_t index,
  const uint16_t *values
) {
  if (!uploading ||
      index != nextUploadPoint ||
      index >= uploadCount)
    return false;

  uint8_t point[POINT_SIZE];

  for (uint8_t axis = 0;
       axis < AXIS_COUNT;
       ++axis) {

    if (values[axis] >
        (axis == 0 ? 90 : 180))
      return false;

    point[axis] = (uint8_t)values[axis];
  }

  if (values[6] > 2 ||
      (values[6] != 2 && !(uploadFlags & 2)))
    return false;

  if (values[7] < 200 ||
      values[7] > 2000)
    return false;

  point[6] = (uint8_t)values[6];

  write16(point + 7, values[7]);

  uint16_t address =
    (uint16_t)uploadBank * BANK_SIZE +
    HEADER_SIZE +
    index * POINT_SIZE;

  for (uint8_t offset = 0;
       offset < POINT_SIZE;
       ++offset)
    EEPROM.update(
      address + offset,
      point[offset]
    );

  ++nextUploadPoint;

  return true;
}

bool commitUpload(uint16_t expectedCrc) {
  if (!uploading ||
      nextUploadPoint != uploadCount)
    return false;

  uint16_t crc;

  if (!payloadCrc(
        uploadBank,
        uploadCount,
        uploadFlags,
        crc
      ) || crc != expectedCrc)
    return false;

  uint8_t header[HEADER_SIZE] = {
    'V', 'W', 'R', 'A',
    1, uploadCount, uploadFlags, 0,
    0, 0, 0, 0,
    0, 0, 0, COMMIT_MARKER
  };

  write16(header + 8, uploadGeneration);
  write16(header + 10, crc);

  uint16_t headerCrc = 0xFFFF;

  for (uint8_t offset = 0;
       offset < 12;
       ++offset)
    headerCrc = crcByte(
      headerCrc,
      header[offset]
    );

  write16(header + 12, headerCrc);

  uint16_t address =
    (uint16_t)uploadBank * BANK_SIZE;

  for (uint8_t offset = 0;
       offset < 15;
       ++offset)
    EEPROM.update(
      address + offset,
      header[offset]
    );

  EEPROM.update(
    address + 15,
    COMMIT_MARKER
  );

  uploading = false;

  loadActiveBank();

  return activeBank == (int8_t)uploadBank &&
         activeInfo.crc == expectedCrc;
}

// ====================================
// COMANDOS DA MEMORIA
// ====================================

void memoryCommand(const char *command) {
  const char *cursor = command + 4;

  uint16_t request;

  if (!readUnsigned(cursor, request) ||
      request == 0 ||
      *cursor++ != ' ')
    return;

  const char *verb = cursor;

  while (*cursor && *cursor != ' ')
    ++cursor;

  uint8_t length = cursor - verb;

  uint16_t args[9];

  if (length == 5 &&
      strncmp(verb, "HELLO", 5) == 0 &&
      *cursor == '\0') {

    stopPlayback();
    uploading = false;
    aplicarEletroima(false);
    loadActiveBank();

    replyReady(request);

  } else if (length == 5 &&
             strncmp(verb, "BEGIN", 5) == 0) {

    if (emergenciaTravada) {
      replyError(request, "EMERGENCY");
    } else if (!readArgs(cursor, args, 3) ||
        args[0] < 1 ||
        args[0] > MAX_POINTS ||
        args[1] > 1 ||
        args[2] > 1) {

      replyError(request, "FORMAT");

    } else if (!beginUpload(
                 (uint8_t)args[0],
                 (uint8_t)args[1],
                 (uint8_t)args[2]
               )) {

      replyError(request, "PROFILE");

    } else {

      replyPrefix(request);
      Serial.println(F("OK BEGIN"));
    }

  } else if (length == 5 &&
             strncmp(verb, "POINT", 5) == 0) {

    if (emergenciaTravada) {
      replyError(request, "EMERGENCY");
    } else if (!readArgs(cursor, args, 9)) {

      replyError(request, "FORMAT");

    } else if (!writeUploadPoint(
                 args[0],
                 args + 1
               )) {

      replyError(request, "POINT");

    } else {

      replyPrefix(request);
      Serial.print(F("OK POINT "));
      Serial.println(args[0]);
    }

  } else if (length == 6 &&
             strncmp(verb, "COMMIT", 6) == 0) {

    if (emergenciaTravada) {
      replyError(request, "EMERGENCY");
    } else if (!readArgs(cursor, args, 1)) {

      replyError(request, "FORMAT");

    } else if (!commitUpload(args[0])) {

      replyError(request, "CRC");

    } else {

      replyStored(request);
    }

  } else if (length == 5 &&
             strncmp(verb, "ABORT", 5) == 0 &&
             *cursor == '\0') {

    uploading = false;

    replyPrefix(request);
    Serial.println(F("OK ABORT"));

  } else if (length == 3 &&
             strncmp(verb, "RUN", 3) == 0 &&
             *cursor == '\0') {

    loadActiveBank();

    if (activeBank >= 0 &&
        (activeInfo.flags & 2) &&
        !ARM_WITH_MAGNET) {

      replyError(request, "MAGNET");

    } else if (!startPlayback(millis())) {

      replyError(request, "RUN");

    } else {

      replyPrefix(request);
      Serial.println(F("OK RUN"));
    }

  } else if (length == 4 &&
             strncmp(verb, "STOP", 4) == 0 &&
             *cursor == '\0') {

    stopPlayback();
    uploading = false;
    aplicarEletroima(false);

    replyPrefix(request);
    Serial.println(F("OK STOP"));

  } else {

    replyError(request, "FORMAT");
  }
}

// ====================================
// COMANDOS USB / APLICATIVO
// ====================================

void aplicarComando(const char *command) {
  // Rearme da emergencia pelo monitor serial/app, so depois de soltar A1.
  if (strcmp(command, "RESET") == 0 || strcmp(command, "R") == 0) {
    if (emergenciaTravada) rearmarEmergencia();
    else Serial.println(F("EMERGENCY 0"));
    return;
  }

  if (strcmp(command, "CARRO") == 0) {   // teste do Bluetooth sem rodar o ciclo
    mandarCarroAndar();
    return;
  }

  if (strcmp(command, "STATUS") == 0) {
    Serial.print(F("EMERGENCY "));
    Serial.println(emergenciaTravada ? 1 : 0);
    Serial.print(F("MAGNET "));
    Serial.println(magnetOn ? 1 : 0);
    Serial.print(F("CYCLE "));
    Serial.println(running ? 1 : 0);
    Serial.print(F("HOME "));
    Serial.println(homeAtiva ? 1 : 0);
    Serial.print(F("CENTRAL_D13 ")); // Nome legado no STATUS; fisicamente D12 do ROBO 2
    Serial.println(sinalEstavel ? 1 : 0);
    Serial.print(F("EEPROM_POINTS "));
    Serial.println(activeBank < 0 ? 0 : activeInfo.count);
    return;
  }

  // Os comandos MEM <id> HELLO/STOP funcionam mesmo em emergencia;
  // BEGIN/POINT/COMMIT/RUN nao podem iniciar movimentos nessa situacao.
  if (strncmp(command, "MEM ", 4) == 0) {
    memoryCommand(command);
    return;
  }

#if ARM_WITH_MAGNET
  if (strcmp(command, "M 0") == 0 || strcmp(command, "0") == 0) {
    stopPlayback();
    uploading = false;
    aplicarEletroima(false);
    return;
  }
  if (strcmp(command, "M 1") == 0 || strcmp(command, "1") == 0) {
    if (emergenciaTravada) return;
    stopPlayback();
    uploading = false;
    aplicarEletroima(true);
    return;
  }
#endif

  if (emergenciaTravada) return;

  // Movimento manual via aplicativo: eixo angulo, ex.: "1 45"
  int axis, angle;
  char extra;
  if (sscanf(command, "%3d %3d %c", &axis, &angle, &extra) != 2 ||
      axis < 1 || axis > 6 ||
      angle < 0 || angle > (axis == 1 ? 90 : 180))
    return;

  stopPlayback();
  uploading = false;
  writeAxis((uint8_t)(axis - 1), (uint8_t)angle);
}

// ====================================
// BOTOES FISICOS OPCIONAIS
// ====================================

void initButton(
  ButtonInput &button,
  uint8_t pin,
  uint32_t now
) {
  pinMode(pin, INPUT_PULLUP);

  button.raw = button.stable =
    digitalRead(pin);

  button.changedAt = now;
  button.ready = button.raw == HIGH;
}

bool buttonPressed(
  ButtonInput &button,
  uint8_t pin,
  uint32_t now
) {
  uint8_t raw = digitalRead(pin);

  if (raw != button.raw) {
    button.raw = raw;
    button.changedAt = now;
  }

  if (button.stable != raw &&
      (uint32_t)(now - button.changedAt) >= 30) {

    button.stable = raw;

    if (raw == HIGH)
      button.ready = true;

    else if (button.ready) {
      button.ready = false;
      return true;
    }
  }

  return false;
}

// ====================================
// SETUP
// ====================================

void setup() {
  // COM/NA: antes de iniciar USB/servos, deixe o contato aberto.
  digitalWrite(RELE, ELETROIMA_OFF); // HIGH, rele ativo LOW desacionado
  pinMode(RELE, OUTPUT);

  // D13 recebe saida D12 do ROBO 2; resistor 10k pull-down.
  pinMode(SIGNAL_PIN, INPUT);
  // D2: fim de ciclo para o central. LOW antes de virar saida.
  digitalWrite(PINO_FIM, LOW);
  pinMode(PINO_FIM, OUTPUT);
  // A1: linha comum da emergencia NF, INPUT_PULLUP (HIGH = emergencia).
  pinMode(STOP_PIN, INPUT_PULLUP);
  Serial.begin(9600);
  bluetooth.begin(9600);
  bootMillis = millis();
  segmentStarted = bootMillis;
  lastFrame = bootMillis;

  running = false;
  autostartPending = false;
  uploading = false;
  magnetOn = false;
  emergenciaTravada = (digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA);
  servosConfigurados = false;
  segmentIndex = 0;
  tamanho = 0;
  descartarLinha = false;
  activeBank = -1;
  activeInfo = BankInfo{0, 0, 0, 0};

  aplicarEletroima(false);

  // A0: exclusivamente rearmar apos emergencia.
  initButton(startButton, START_PIN, bootMillis);
  sinalUltimaLeitura = sinalEstavel = (digitalRead(SIGNAL_PIN) == HIGH);
  sinalMudouEm = bootMillis;

  if (!emergenciaTravada) configurarServos();
  loadActiveBank();

  // Partida automatica antiga DESATIVADA.
  // Mesmo que o app grave flag AutoStart, apenas D13 inicia.
  autostartPending = false;
  Serial.println(F("SENAI VW EEPROM COM/NA - 9600"));
  Serial.println(F("Aguardando D13 LOW->HIGH do ROBO 2"));
  Serial.println(F("A0=REARME, A1=EMERGENCIA, D12=RELE, D2=FIM, D3/D4=BT"));
  if (emergenciaTravada) Serial.println(F("EMERGENCY 1"));
}

void loop() {
  // Latch imediato: nao basta soltar a emergencia para reativar.
  if (digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA) {
    if (!emergenciaTravada) acionarEmergencia();
    aplicarEletroima(false);
  }

  const uint32_t now = millis();
  const bool botaoA0 = buttonPressed(startButton, START_PIN, now);
  if (botaoA0 && emergenciaTravada) rearmarEmergencia();

  // Borda de subida HIGH, uma execucao por nova borda.
  atualizarSinalCentral(now);

  uint8_t budget = 64;
  while (budget-- && Serial.available() > 0) {
    if (digitalRead(STOP_PIN) == EMERGENCIA_PRESSIONADA &&
        !emergenciaTravada) acionarEmergencia();

    const char value = (char)Serial.read();
    if (value == '\n') {
      if (!descartarLinha && tamanho > 0) {
        if (linha[tamanho - 1] == '\r') --tamanho;
        if (tamanho > 0) {
          linha[tamanho] = '\0';
          aplicarComando(linha);
        }
      }
      tamanho = 0;
      descartarLinha = false;
    } else if (!descartarLinha) {
      if (value == '\0' || tamanho >= sizeof(linha) - 1)
        descartarLinha = true;
      else
        linha[tamanho++] = value;
    }
  }

  if (pulsoFimAtivo &&
      (emergenciaTravada ||
       (uint32_t)(millis() - pulsoFimInicio) >= TEMPO_PULSO_FIM_MS)) {
    cancelarPulsoFim();
    Serial.println(F("FIM D2 LOW"));
  }

  if (!emergenciaTravada) {
    tickHome(millis());
    tickPlayback(millis());
  } else {
    aplicarEletroima(false);
  }
}
