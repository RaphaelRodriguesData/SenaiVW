/*
  SENAI VOLKSWAGEN - ARDUINO CENTRAL (SUPERVISORIO) - v3
  Arduino Uno, USB no PC da bancada (9600 baud).

  LIGACOES
    D2  <- botao INICIAR (NA) -> GND           (INPUT_PULLUP)
    D13 -> D13 do ROBO 1                       (pulso HIGH de 1 s)
    D5  <- D12 do ROBO 1  (fim do R1)          mesmo fio que vai ao D13 do R2
    D6  <- D12 do ROBO 2  (fim do R2)          mesmo fio que vai ao D13 do R3
    D7  <- D2  do ROBO 3  (fim do R3)          resistor 10k de D7 ao GND
    D3  <- linha da EMERGENCIA UNICA (NF)      mesma linha do A1 de R1, R2, R3
           botao NF entre a linha e o GND: normal = LOW,
           acionado ou fio solto = HIGH = EMERGENCIA
    GND -> GND de todos os Arduinos e fontes   (OBRIGATORIO)
    D0/D1 livres (USB).

  FUNCIONAMENTO
    1 toque no INICIAR = 1 ciclo completo (pulso de 1 s no D13).
    Toque durante um ciclo e ignorado (um ciclo por vez).
    Segurar o INICIAR por 3 s cancela o ciclo no central
    (use se um robo travou; NAO para os robos).
    Se um robo nao avisar o fim em TEMPO_MAX_ETAPA_MS, o central
    gera alarme e libera um novo inicio.

  MENSAGENS PARA O GEMEO DIGITAL (ID;TIPO;DADO)
    R1;START  R1;DONE  R2;START  R2;DONE  R3;START  R3;DONE
    SYS;STATE;IDLE|RUNNING|EMERGENCY
    SYS;HB a cada 1 s       ALARM;nivel;origem;mensagem
    Linhas que comecam com # sao so informativas.
  COMANDO ACEITO DO GEMEO: CMD;START (igual a apertar o INICIAR)

  Nao substitui a emergencia fisica / corte de energia.
*/
#include <Arduino.h>

const uint8_t PINO_BOTAO = 2;
const uint8_t PINO_EMERGENCIA = 3;  // linha NF comum (HIGH = emergencia)
const uint8_t PINO_INICIO_R1 = 13;
const uint8_t PINO_FIM[3] = {5, 6, 7};      // fim de R1, R2, R3

const uint32_t TEMPO_PULSO_MS = 1000;
const uint32_t TEMPO_MAX_ETAPA_MS = 120000;  // 2 min por robo (ajustar)
const uint32_t TEMPO_CANCELAR_MS = 3000;
const uint32_t HB_MS = 1000;
const uint16_t DEBOUNCE_MS = 30;

// etapa 0 = parado; 1, 2, 3 = robo em execucao
uint8_t etapa = 0;
uint32_t etapaDesde = 0;

bool pulsoAtivo = false;
uint32_t pulsoInicio = 0;

// botao
bool botaoBruto = HIGH, botaoEstavel = HIGH;
uint32_t botaoMudou = 0, botaoApertadoEm = 0;
bool cancelouNesteToque = false;

// entradas de fim
bool fimBruto[3] = {false, false, false};
bool fimEstavel[3] = {false, false, false};
uint32_t fimMudou[3] = {0, 0, 0};

bool emergencia = false;
bool emgBruto = false;
uint32_t emgMudou = 0;

uint32_t ultimoHb = 0;
char linha[32];
uint8_t tam = 0;

void evento(uint8_t robo, const __FlashStringHelper *tipo) {
  Serial.print('R');
  Serial.print(robo);
  Serial.print(';');
  Serial.println(tipo);
}

void estado(const __FlashStringHelper *s) {
  Serial.print(F("SYS;STATE;"));
  Serial.println(s);
}

void iniciarCiclo(uint32_t agora) {
  if (emergencia) {
    Serial.println(F("ALARM;WARNING;CENTRAL;Emergencia acionada - solte e rearme antes de iniciar"));
    return;
  }
  if (etapa != 0 || pulsoAtivo) {
    Serial.println(F("ALARM;WARNING;CENTRAL;Ciclo em andamento - segure 3 s para cancelar"));
    return;
  }
  digitalWrite(PINO_INICIO_R1, HIGH);
  pulsoAtivo = true;
  pulsoInicio = agora;
  etapa = 1;
  etapaDesde = agora;
  estado(F("RUNNING"));
  evento(1, F("START"));
}

void cancelarCiclo() {
  digitalWrite(PINO_INICIO_R1, LOW);
  pulsoAtivo = false;
  if (etapa != 0) {
    Serial.println(F("ALARM;WARNING;CENTRAL;Ciclo cancelado no botao (robos nao foram parados)"));
    estado(F("IDLE"));
  }
  etapa = 0;
}

// Borda de subida no fim do robo n (1..3)
void fimDoRobo(uint8_t n, uint32_t agora) {
  if (emergencia || etapa == 0 || n < etapa) return;  // fora de hora: ignora
  // Se perdeu algum fim anterior, fecha as etapas puladas.
  for (uint8_t r = etapa; r <= n; ++r) {
    if (r != etapa) evento(r, F("START"));
    evento(r, F("DONE"));
  }
  if (n < 3) {
    etapa = n + 1;
    etapaDesde = agora;
    evento(etapa, F("START"));            // o pulso do Rn ja dispara o proximo
  } else {
    etapa = 0;                            // R3 terminou: ciclo completo
    estado(F("IDLE"));
  }
}

void lerBotao(uint32_t agora) {
  bool l = digitalRead(PINO_BOTAO);
  if (l != botaoBruto) { botaoBruto = l; botaoMudou = agora; }
  if (l != botaoEstavel && (uint32_t)(agora - botaoMudou) >= DEBOUNCE_MS) {
    botaoEstavel = l;
    if (botaoEstavel == LOW) {             // apertou
      botaoApertadoEm = agora;
      cancelouNesteToque = false;
      iniciarCiclo(agora);
    }
  }
  if (botaoEstavel == LOW && !cancelouNesteToque &&
      (uint32_t)(agora - botaoApertadoEm) >= TEMPO_CANCELAR_MS) {
    cancelouNesteToque = true;
    cancelarCiclo();
  }
}

void lerFins(uint32_t agora) {
  for (uint8_t i = 0; i < 3; ++i) {
    bool l = digitalRead(PINO_FIM[i]) == HIGH;
    if (l != fimBruto[i]) { fimBruto[i] = l; fimMudou[i] = agora; }
    if (l != fimEstavel[i] && (uint32_t)(agora - fimMudou[i]) >= DEBOUNCE_MS) {
      fimEstavel[i] = l;
      if (l) fimDoRobo(i + 1, agora);
    }
  }
}

// Linha NF comum: HIGH por 30 ms = emergencia (botao aberto ou fio solto)
void lerEmergencia(uint32_t agora) {
  bool l = digitalRead(PINO_EMERGENCIA) == HIGH;
  if (l != emgBruto) { emgBruto = l; emgMudou = agora; }
  if (l == emergencia || (uint32_t)(agora - emgMudou) < DEBOUNCE_MS) return;
  emergencia = l;
  if (emergencia) {
    digitalWrite(PINO_INICIO_R1, LOW);
    pulsoAtivo = false;
    etapa = 0;
    estado(F("EMERGENCY"));
    Serial.println(F("ALARM;EMERGENCY;CENTRAL;Botao de emergencia acionado (ou fio da emergencia solto)"));
  } else {
    estado(F("IDLE"));
    Serial.println(F("ALARM;INFO;CENTRAL;Emergencia liberada - aperte o REARME para soltar os robos"));
  }
}

void lerSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      linha[tam] = '\0';
      if (tam > 0 && strcmp(linha, "CMD;START") == 0) iniciarCiclo(millis());
      tam = 0;
    } else if (tam < sizeof(linha) - 1) {
      linha[tam++] = c;
    }
  }
}

void setup() {
  digitalWrite(PINO_INICIO_R1, LOW);        // LOW antes de virar saida
  pinMode(PINO_INICIO_R1, OUTPUT);
  pinMode(PINO_BOTAO, INPUT_PULLUP);
  pinMode(PINO_EMERGENCIA, INPUT_PULLUP);
  for (uint8_t i = 0; i < 3; ++i) {
    pinMode(PINO_FIM[i], INPUT);
    fimBruto[i] = fimEstavel[i] = digitalRead(PINO_FIM[i]) == HIGH;
  }
  botaoBruto = botaoEstavel = digitalRead(PINO_BOTAO);
  Serial.begin(9600);
  Serial.println(F("# CENTRAL VW v3 - 1 toque = 1 ciclo. Segurar 3 s cancela. Emergencia NF no D3."));
  emergencia = emgBruto = digitalRead(PINO_EMERGENCIA) == HIGH;
  estado(emergencia ? F("EMERGENCY") : F("IDLE"));
}

void loop() {
  uint32_t agora = millis();
  lerEmergencia(agora);
  lerBotao(agora);
  lerFins(agora);
  lerSerial();

  if (pulsoAtivo && (uint32_t)(agora - pulsoInicio) >= TEMPO_PULSO_MS) {
    digitalWrite(PINO_INICIO_R1, LOW);
    pulsoAtivo = false;
  }

  if (etapa != 0 && (uint32_t)(agora - etapaDesde) >= TEMPO_MAX_ETAPA_MS) {
    Serial.print(F("ALARM;ERROR;R"));
    Serial.print(etapa);
    Serial.print(F(";Sem sinal de fim em "));
    Serial.print(TEMPO_MAX_ETAPA_MS / 1000);
    Serial.println(F(" s - confira o fio de fim e o robo"));
    etapa = 0;
    estado(F("IDLE"));
  }

  if ((uint32_t)(agora - ultimoHb) >= HB_MS) {
    ultimoHb = agora;
    Serial.println(F("SYS;HB"));
  }
}
