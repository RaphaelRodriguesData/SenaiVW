/*
 * Mega_Dispositivo_Pilhas — dispositivo de medição do case de pilhas (bancada ID. Buzz)
 * Baseado no "Volt Lab by Petti". Arduino Mega 2560, entradas A0 a A5, USB a 115200.
 *
 * O QUE MUDOU EM RELAÇÃO AO ORIGINAL
 *  - Pilhas de 1,5 V (alcalinas). Limite do grupo: pilha com 1,30 V OU MENOS reprova o pack.
 *  - O Mega agora DECIDE: "result" = OK / NOK / MEDINDO / SEM_PACK no JSON.
 *  - O veredito só sai depois de 3 leituras seguidas iguais (1,5 s), para não decidir
 *    com as ponteiras do R1 ainda encostando. Fica travado até o pack sair.
 *  - Pilha morta, invertida ou ponteira sem contato com o pack no lugar = NOK
 *    (antes virava só "leitura inválida").
 *  - Referência interna de 2,56 V: o dobro de resolução (cerca de 12 mV por degrau
 *    em vez de 24 mV) e não varia com a tensão da USB. PRECISA CALIBRAR (veja abaixo).
 *  - LED da placa: piscando = medindo; aceso = REPROVADO; apagado = aprovado ou sem pack.
 *  - O JSON continua com todos os campos antigos (quem já lê o original não quebra);
 *    só ganhou campos novos: limit_v, min_v, cell_ok, result, why.
 *
 * LIGAÇÃO (igual ao original)
 *  A0..A5 recebem as tensões ACUMULADAS do pack por divisores de 5:1 (30k / 7,5k):
 *    A0 = + da pilha 1, A1 = + da pilha 2, ... A5 = + da pilha 6.
 *  Todos os GNDs dos divisores e o GND do Mega vão ao NEGATIVO GERAL do pack (N0).
 *  Pack cheio: 6 x 1,6 V = 9,6 V -> 1,92 V no pino (cabe nos 2,56 V da referência).
 *
 * CALIBRAÇÃO (uma vez, com um pack bom no dispositivo e um multímetro)
 *  1. Abra o Monitor Serial a 115200 e olhe o campo "taps" (tensão acumulada de cada ponto).
 *  2. Meça com o multímetro, do negativo geral (N0) até cada ponto: + da pilha 1, 2, ... 6.
 *  3. Para cada canal: CALIBRATION_GAIN[i] = valor_do_multimetro / valor_do_tap.
 *     Ex.: multímetro 4,62 V, tap 4,50 V -> ganho 1,0267.
 *  4. Grave de novo e confira: os "taps" devem bater com o multímetro (diferença < 0,02 V).
 *  Sem calibrar, a referência interna pode errar alguns %, e uma pilha de 1,35 V pode
 *  aparecer como 1,29 V e reprovar à toa.
 */

#include <Arduino.h>

const uint8_t CHANNEL_COUNT = 6;
const uint8_t ADC_PINS[CHANNEL_COUNT] = {A0, A1, A2, A3, A4, A5};
const uint8_t SAMPLES_PER_CHANNEL = 32;
const unsigned long FRAME_INTERVAL_MS = 500;

// ---- regra do grupo ----
const float NOMINAL_CELL_V = 1.50f;   // pilha alcalina AA/AAA
const float CELL_LIMIT_V = 1.30f;     // 1,30 V ou menos = pilha reprovada
const float CELL_MAX_V = 1.85f;       // acima disso a leitura é incoerente

// ---- referência do ADC ----
// true: referência interna de 2,56 V (mais precisa, precisa calibrar).
// false: volta ao original (5 V da USB).
const bool USE_INTERNAL_2V56 = true;
const float ADC_REFERENCE_V = USE_INTERNAL_2V56 ? 2.560f : 5.000f;
const float ADC_MAX_COUNT = 1023.0f;

// Ajuste estes valores na calibração.
const float DIVIDER_RATIO[CHANNEL_COUNT] = {5, 5, 5, 5, 5, 5};
const float CALIBRATION_GAIN[CHANNEL_COUNT] = {1, 1, 1, 1, 1, 1};
const float CALIBRATION_OFFSET_V[CHANNEL_COUNT] = {0, 0, 0, 0, 0, 0};

// Sondagem opcional para divisores passivos de 30 kΩ / 7,5 kΩ (entrada solta).
const bool ENABLE_HIGH_IMPEDANCE_PROBE = false;
const uint16_t HIGH_IMPEDANCE_ADC_THRESHOLD = 1000;
const uint8_t PROBE_SAMPLES = 4;
const unsigned int PROBE_SETTLE_US = 1500;
const float NO_SIGNAL_TAP_MAX_V = 0.10f;

// ---- veredito ----
const uint8_t STABLE_FRAMES = 3;      // leituras seguidas iguais para decidir (3 x 500 ms)
const uint8_t EMPTY_FRAMES = 2;       // leituras seguidas sem sinal para soltar o veredito

float raw[CHANNEL_COUNT];
float taps[CHANNEL_COUNT];
float cells[CHANNEL_COUNT];
bool tapValid[CHANNEL_COUNT];
bool cellValid[CHANNEL_COUNT];
bool inputOk[CHANNEL_COUNT];

enum AcquisitionReason {
  REASON_OK,
  REASON_PARTIAL,
  REASON_FLOATING_INPUT,
  REASON_NO_SIGNAL,
  REASON_INCONSISTENT
};

enum Verdict { V_SEM_PACK, V_MEDINDO, V_OK, V_NOK };

AcquisitionReason acquisitionReason = REASON_NO_SIGNAL;
unsigned long sequenceNumber = 0;
unsigned long lastFrameMs = 0;

Verdict verdict = V_SEM_PACK;
const __FlashStringHelper *verdictWhy = F("");
float minCell = 0.0f;
int8_t worstCell = -1;            // pilha mais fraca (0..5) no veredito
uint8_t sameCount = 0;            // leituras seguidas com o mesmo resultado
int8_t lastCandidate = -1;        // 0 = OK, 1 = NOK (pilha baixa), 2 = NOK (leitura ruim)
uint8_t emptyCount = 0;

bool probeInput(uint8_t pin) {
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(PROBE_SETTLE_US);
  analogRead(pin);

  unsigned long sum = 0;
  for (uint8_t sample = 0; sample < PROBE_SAMPLES; ++sample) {
    sum += analogRead(pin);
  }

  const float biasedRaw = static_cast<float>(sum) / PROBE_SAMPLES;
  pinMode(pin, INPUT);
  digitalWrite(pin, LOW);
  delayMicroseconds(PROBE_SETTLE_US);
  analogRead(pin);

  return biasedRaw < HIGH_IMPEDANCE_ADC_THRESHOLD;
}

float readAveraged(uint8_t pin) {
  // Descarta a primeira conversão após trocar de canal.
  analogRead(pin);
  delayMicroseconds(200);

  unsigned long sum = 0;
  for (uint8_t sample = 0; sample < SAMPLES_PER_CHANNEL; ++sample) {
    sum += analogRead(pin);
  }
  return static_cast<float>(sum) / SAMPLES_PER_CHANNEL;
}

void acquire() {
  bool anyInputFault = false;
  bool allNearZero = true;

  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    inputOk[i] = !ENABLE_HIGH_IMPEDANCE_PROBE || probeInput(ADC_PINS[i]);
    anyInputFault = anyInputFault || !inputOk[i];

    raw[i] = readAveraged(ADC_PINS[i]);
    taps[i] = raw[i] * ADC_REFERENCE_V / ADC_MAX_COUNT *
              DIVIDER_RATIO[i] * CALIBRATION_GAIN[i] +
              CALIBRATION_OFFSET_V[i];

    tapValid[i] = raw[i] > 0.5f && raw[i] < 1022.0f;
    allNearZero = allNearZero &&
                  taps[i] >= -NO_SIGNAL_TAP_MAX_V &&
                  taps[i] <= NO_SIGNAL_TAP_MAX_V;
  }

  bool prefixValid = !allNearZero;
  uint8_t validCount = 0;

  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    const float previousTap = i == 0 ? 0.0f : taps[i - 1];
    cells[i] = taps[i] - previousTap;

    // A primeira entrada inválida interrompe as leituras válidas seguintes.
    prefixValid = prefixValid && tapValid[i] && inputOk[i] &&
                  (i == 0 || (tapValid[i - 1] && inputOk[i - 1])) &&
                  cells[i] >= 0.0f && cells[i] <= CELL_MAX_V;
    cellValid[i] = prefixValid;

    if (prefixValid) ++validCount;
  }

  if (validCount == CHANNEL_COUNT) acquisitionReason = REASON_OK;
  else if (validCount > 0) acquisitionReason = REASON_PARTIAL;
  else if (anyInputFault) acquisitionReason = REASON_FLOATING_INPUT;
  else if (allNearZero) acquisitionReason = REASON_NO_SIGNAL;
  else acquisitionReason = REASON_INCONSISTENT;
}

/** Decide OK / NOK com a leitura atual. Só troca de veredito depois de STABLE_FRAMES iguais. */
void decide() {
  if (acquisitionReason == REASON_NO_SIGNAL) {
    // pack fora (ou ponteiras longe): solta o veredito depois de algumas leituras vazias
    if (++emptyCount >= EMPTY_FRAMES) {
      verdict = V_SEM_PACK;
      verdictWhy = F("");
      sameCount = 0;
      lastCandidate = -1;
      worstCell = -1;
    }
    return;
  }
  emptyCount = 0;

  // Veredito já dado: fica travado até o pack sair (evita mudar de ideia no meio do ciclo).
  if (verdict == V_OK || verdict == V_NOK) return;

  int8_t candidate;
  float lowest = 99.0f;
  int8_t lowestIdx = -1;
  if (acquisitionReason == REASON_OK) {
    for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
      if (cells[i] < lowest) { lowest = cells[i]; lowestIdx = i; }
    }
    candidate = lowest <= CELL_LIMIT_V ? 1 : 0;
  } else {
    // algo encostado, mas a série não fecha: pilha morta/invertida ou ponteira sem contato
    candidate = 2;
    for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
      if (!cellValid[i]) { lowestIdx = i; break; }
    }
    lowest = lowestIdx >= 0 ? cells[lowestIdx] : 0.0f;
  }

  sameCount = candidate == lastCandidate ? sameCount + 1 : 1;
  lastCandidate = candidate;
  verdict = V_MEDINDO;
  if (sameCount < STABLE_FRAMES) return;

  minCell = lowest;
  worstCell = lowestIdx;
  if (candidate == 0) {
    verdict = V_OK;
    verdictWhy = F("todas acima do limite");
  } else if (candidate == 1) {
    verdict = V_NOK;
    verdictWhy = F("pilha no limite ou abaixo");
  } else {
    verdict = V_NOK;
    verdictWhy = F("pilha morta, invertida ou sem contato");
  }
}

void printFloatArray(const float *values, uint8_t decimals) {
  Serial.print('[');
  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    if (i != 0) Serial.print(',');
    Serial.print(values[i], decimals);
  }
  Serial.print(']');
}

void sendFrame() {
  Serial.print(F("{\"schema\":\"battery-monitor-v1\",\"seq\":"));
  Serial.print(sequenceNumber++);
  Serial.print(F(",\"ms\":"));
  Serial.print(millis());
  Serial.print(F(",\"nominal_v\":"));
  Serial.print(NOMINAL_CELL_V, 2);
  Serial.print(F(",\"limit_v\":"));
  Serial.print(CELL_LIMIT_V, 2);

  Serial.print(F(",\"raw\":"));
  printFloatArray(raw, 2);
  Serial.print(F(",\"taps\":"));
  printFloatArray(taps, 4);
  Serial.print(F(",\"cells\":"));
  printFloatArray(cells, 4);

  Serial.print(F(",\"valid\":["));
  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    if (i != 0) Serial.print(',');
    if (cellValid[i]) Serial.print(F("true"));
    else Serial.print(F("false"));
  }
  Serial.print(']');

  // pilha a pilha: true = acima de 1,30 V
  Serial.print(F(",\"cell_ok\":["));
  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    if (i != 0) Serial.print(',');
    if (cellValid[i] && cells[i] > CELL_LIMIT_V) Serial.print(F("true"));
    else Serial.print(F("false"));
  }
  Serial.print(']');

  Serial.print(F(",\"validation\":\"series-prefix-v2\""));
  Serial.print(F(",\"pack_valid\":"));
  if (acquisitionReason == REASON_OK) Serial.print(F("true"));
  else Serial.print(F("false"));

  if (ENABLE_HIGH_IMPEDANCE_PROBE) {
    Serial.print(F(",\"input_ok\":["));
    for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
      if (i != 0) Serial.print(',');
      if (inputOk[i]) Serial.print(F("true"));
      else Serial.print(F("false"));
    }
    Serial.print(']');
  }

  Serial.print(F(",\"reason\":\""));
  switch (acquisitionReason) {
    case REASON_OK:             Serial.print(F("ok")); break;
    case REASON_PARTIAL:        Serial.print(F("partial")); break;
    case REASON_FLOATING_INPUT: Serial.print(F("floating_input")); break;
    case REASON_NO_SIGNAL:      Serial.print(F("no_signal")); break;
    default:                    Serial.print(F("inconsistent")); break;
  }
  Serial.print('"');

  // ---- veredito do pack ----
  Serial.print(F(",\"result\":\""));
  switch (verdict) {
    case V_OK:      Serial.print(F("OK")); break;
    case V_NOK:     Serial.print(F("NOK")); break;
    case V_MEDINDO: Serial.print(F("MEDINDO")); break;
    default:        Serial.print(F("SEM_PACK")); break;
  }
  Serial.print('"');
  if (verdict == V_OK || verdict == V_NOK) {
    Serial.print(F(",\"min_v\":"));
    Serial.print(minCell, 3);
    Serial.print(F(",\"worst_cell\":"));
    Serial.print(worstCell + 1);   // 1..6
    Serial.print(F(",\"why\":\""));
    Serial.print(verdictWhy);
    Serial.print('"');
  }
  Serial.println('}');
}

void updateLed() {
  if (verdict == V_NOK) digitalWrite(LED_BUILTIN, HIGH);
  else if (verdict == V_MEDINDO) digitalWrite(LED_BUILTIN, (millis() / 150) % 2);
  else digitalWrite(LED_BUILTIN, LOW);
}

void setup() {
  analogReference(USE_INTERNAL_2V56 ? INTERNAL2V56 : DEFAULT);
  for (uint8_t i = 0; i < CHANNEL_COUNT; ++i) {
    pinMode(ADC_PINS[i], INPUT);
    digitalWrite(ADC_PINS[i], LOW);
  }
  pinMode(LED_BUILTIN, OUTPUT);

  Serial.begin(115200);
  delay(1000);
  // depois de trocar a referência, as primeiras conversões saem erradas: descarta
  for (uint8_t i = 0; i < 8; ++i) analogRead(A0);

  acquire();
  decide();
  sendFrame();
  lastFrameMs = millis();
}

void loop() {
  const unsigned long now = millis();
  if (now - lastFrameMs >= FRAME_INTERVAL_MS) {
    lastFrameMs = now;
    acquire();
    decide();
    sendFrame();
  }
  updateLed();
}
