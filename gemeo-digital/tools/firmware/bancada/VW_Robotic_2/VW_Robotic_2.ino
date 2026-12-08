/*
  SENAI Volkswagen - ROBO 2 / CADEIA AUTOMATICA - EEPROM v1
  Servo(s): 6, 0..180 graus (conferir calibracao mecanica).
  D13 INPUT: pulso 5V do Arduino anterior (pull-down externo 10k).
  D12 OUTPUT: pulso HIGH por 1000ms PARA O D13 DO PROXIMO ROBO,
  somente apos ciclo disparado pelo D13 e concluido com sucesso.
  MEM RUN do app testa localmente e NAO libera o proximo robo.
  GND comum e alimentacao independente dimensionada para os servos.
  A0 rearmar, A1 emergencia. EEPROM v1, ate 55 pontos.
  EMERGENCIA UNICA (NF): um botao NF para a bancada toda. A linha comum
  liga no A1 de todos os robos e no D3 do central; o botao NF fecha a
  linha com o GND. Normal = LOW. Botao acionado OU fio solto = HIGH =
  EMERGENCIA (seguro contra fio rompido). Rearme comum no A0 (NA ao GND).
  Nao substitui parada fisica de emergencia/seguranca mecanica.
  Verifique PINOS_MOTORES e HOME antes de energizar a estrutura.
*/
#include <Arduino.h>
#include <Servo.h>
#include <EEPROM.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

const uint8_t NUM_MOTORES = 6;
const uint8_t NUM_EIXOS_APP = 6;
const uint8_t PINOS_MOTORES[NUM_MOTORES] = {5, 6, 7, 8, 9, 10};
const uint8_t HOME[NUM_MOTORES] = {90, 90, 90, 90, 90, 90}; // AJUSTAR E TESTAR
const uint8_t PINO_CENTRAL = 13; // Entrada do robô anterior
const uint8_t PINO_PROXIMO = 12; // Saída para o próximo robô
const uint32_t TEMPO_PULSO_PROXIMO_MS = 1000;
const uint8_t PINO_EMERGENCIA = A1;
const uint8_t PINO_REARME = A0;

// NF: linha em LOW (fechada no GND) = normal; HIGH = botao aberto ou fio solto.
inline bool emergenciaPressionada() { return digitalRead(PINO_EMERGENCIA) == HIGH; }

const uint16_t FRAME_MS = 20;
const uint16_t HOME_TRANSICAO_MS = 1600;
const uint16_t HOME_PAUSA_MS = 350;
const uint16_t DEBOUNCE_MS = 30;
const uint16_t MIN_DURACAO = 200;
const uint16_t MAX_DURACAO = 2000;

const uint8_t VERSAO = 1;
const uint8_t CAPACIDADE = 55;
const uint16_t TAMANHO_BANCO = 512;
const uint8_t TAMANHO_CABECALHO = 16;
const uint8_t TAMANHO_PONTO = 9;
const uint8_t MARCADOR_COMMIT = 0xA5;
static_assert(TAMANHO_CABECALHO + CAPACIDADE * TAMANHO_PONTO <= TAMANHO_BANCO,
              "A EEPROM nao comporta os pontos configurados");

Servo servos[NUM_MOTORES];
uint8_t posicaoAtual[NUM_MOTORES] = {90, 90, 90, 90, 90, 90};
bool servosAnexados = false;
bool emergencia = false;

struct Banco {
  uint8_t count;
  uint8_t flags;
  uint16_t geracao;
  uint16_t crc;
};
Banco infoAtiva = {0, 0, 0, 0};
int8_t bancoAtivo = -1;

bool uploadEmAndamento = false;
uint8_t bancoUpload = 0;
uint8_t pontosUpload = 0;
uint8_t indiceUpload = 0;
uint8_t flagsUpload = 0;
uint16_t geracaoUpload = 0;

enum Estado : uint8_t { PARADO, MOVER_HOME, PAUSA_HOME, EXECUTAR_PONTOS };
enum OrigemCiclo : uint8_t { NENHUMA, SINAL_D13, COMANDO_USB };
OrigemCiclo origemCiclo = NENHUMA;
bool pulsoProximoAtivo = false;
uint32_t pulsoProximoInicio = 0;
Estado estado = PARADO;
uint8_t indiceCiclo = 0;
uint8_t origem[NUM_MOTORES];
uint8_t destino[NUM_MOTORES];
uint16_t duracaoSegmento = 0;
uint32_t inicioSegmento = 0;
uint32_t ultimoFrame = 0;

bool sinalBruto = false, sinalEstavel = false;
uint32_t sinalMudouEm = 0;
bool rearmeBruto = HIGH, rearmeEstavel = HIGH;
uint32_t rearmeMudouEm = 0;

char bufferSerial[113];
uint8_t tamanhoSerial = 0;
bool descartandoSerial = false;

uint16_t crcByte(uint16_t crc, uint8_t valor) {
  crc ^= (uint16_t)valor << 8;
  for (uint8_t bit = 0; bit < 8; ++bit)
    crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021)
                         : (uint16_t)(crc << 1);
  return crc;
}

uint16_t ler16(const uint8_t *bytes) {
  return (uint16_t)bytes[0] | ((uint16_t)bytes[1] << 8);
}
void escrever16(uint8_t *bytes, uint16_t numero) {
  bytes[0] = (uint8_t)numero;
  bytes[1] = (uint8_t)(numero >> 8);
}

uint16_t enderecoPonto(uint8_t banco, uint8_t indice) {
  return (uint16_t)banco * TAMANHO_BANCO + TAMANHO_CABECALHO +
         (uint16_t)indice * TAMANHO_PONTO;
}
void lerPonto(uint8_t banco, uint8_t indice, uint8_t dados[TAMANHO_PONTO]) {
  uint16_t endereco = enderecoPonto(banco, indice);
  for (uint8_t i = 0; i < TAMANHO_PONTO; ++i)
    dados[i] = EEPROM.read(endereco + i);
}

bool pontoValido(const uint8_t dados[TAMANHO_PONTO], uint8_t flags) {
  // Seis eixos do protocolo v1, todos armazenados entre 0..180.
  for (uint8_t i = 0; i < NUM_EIXOS_APP; ++i)
    if (dados[i] > 180) return false;
  // Sem eletroima: apenas "preservar" (2) e permitido.
  if ((flags & 2) != 0 || dados[6] != 2) return false;
  uint16_t tempo = ler16(dados + 7);
  return tempo >= MIN_DURACAO && tempo <= MAX_DURACAO;
}

bool crcDados(uint8_t banco, uint8_t quantidade, uint8_t flags, uint16_t &resultado) {
  uint16_t crc = 0xFFFF;
  crc = crcByte(crc, VERSAO);
  crc = crcByte(crc, quantidade);
  crc = crcByte(crc, flags & 1);
  crc = crcByte(crc, (flags >> 1) & 1);
  uint8_t dados[TAMANHO_PONTO];
  for (uint8_t ponto = 0; ponto < quantidade; ++ponto) {
    lerPonto(banco, ponto, dados);
    if (!pontoValido(dados, flags)) return false;
    for (uint8_t i = 0; i < TAMANHO_PONTO; ++i)
      crc = crcByte(crc, dados[i]);
  }
  resultado = crc;
  return true;
}

bool validarBanco(uint8_t banco, Banco &info) {
  if (banco > 1 || EEPROM.length() < 1024) return false;
  uint16_t base = (uint16_t)banco * TAMANHO_BANCO;
  uint8_t cabecalho[TAMANHO_CABECALHO];
  for (uint8_t i = 0; i < TAMANHO_CABECALHO; ++i)
    cabecalho[i] = EEPROM.read(base + i);
  if (cabecalho[0] != 'V' || cabecalho[1] != 'W' ||
      cabecalho[2] != 'R' || cabecalho[3] != 'A' ||
      cabecalho[4] != VERSAO || cabecalho[5] == 0 ||
      cabecalho[5] > CAPACIDADE || cabecalho[6] > 1 ||
      cabecalho[7] != 0 || cabecalho[14] != 0 ||
      cabecalho[15] != MARCADOR_COMMIT) return false;
  uint16_t crcCabecalho = 0xFFFF;
  for (uint8_t i = 0; i < 12; ++i)
    crcCabecalho = crcByte(crcCabecalho, cabecalho[i]);
  if (ler16(cabecalho + 12) != crcCabecalho) return false;
  uint16_t crc = 0;
  if (!crcDados(banco, cabecalho[5], cabecalho[6], crc) ||
      crc != ler16(cabecalho + 10)) return false;
  info.count = cabecalho[5];
  info.flags = cabecalho[6];
  info.geracao = ler16(cabecalho + 8);
  info.crc = crc;
  return true;
}

void carregarBancoAtivo() {
  Banco a, b;
  const bool validoA = validarBanco(0, a);
  const bool validoB = validarBanco(1, b);
  bancoAtivo = -1;
  infoAtiva = Banco{0, 0, 0, 0};
  if (validoA && (!validoB || (int16_t)(b.geracao - a.geracao) <= 0)) {
    bancoAtivo = 0;
    infoAtiva = a;
  } else if (validoB) {
    bancoAtivo = 1;
    infoAtiva = b;
  }
}

void moverEixo(uint8_t eixo, uint8_t angulo) {
  if (eixo >= NUM_MOTORES || angulo > 180 || emergencia) return;
  posicaoAtual[eixo] = angulo;
  if (servosAnexados) servos[eixo].write(angulo);
}

void configurarServos() {
  if (servosAnexados || emergencia) return;
  for (uint8_t i = 0; i < NUM_MOTORES; ++i) {
    servos[i].write(HOME[i]);
    servos[i].attach(PINOS_MOTORES[i]);
    posicaoAtual[i] = HOME[i];
  }
  servosAnexados = true;
}

void pararMovimento() {
  estado = PARADO;
  indiceCiclo = 0;
  origemCiclo = NENHUMA;
}

void cancelarPulsoProximo() {
  // Em falha, emergencia ou STOP, D12 sempre volta a LOW.
  digitalWrite(PINO_PROXIMO, LOW);
  pulsoProximoAtivo = false;
}

void iniciarPulsoProximo(uint32_t agora) {
  if (emergencia || emergenciaPressionada()) return;
  // Nivel HIGH so quando terminou o ultimo ponto de um ciclo por D13.
  digitalWrite(PINO_PROXIMO, HIGH);
  pulsoProximoAtivo = true;
  pulsoProximoInicio = agora;
  Serial.println(F("NEXT D12 HIGH"));
}

void atualizarPulsoProximo(uint32_t agora) {
  if (!pulsoProximoAtivo) return;
  if (emergencia || emergenciaPressionada() ||
      (uint32_t)(agora - pulsoProximoInicio) >= TEMPO_PULSO_PROXIMO_MS) {
    cancelarPulsoProximo();
    Serial.println(F("NEXT D12 LOW"));
  }
}

void acionarEmergencia() {
  if (emergencia) return;
  emergencia = true;
  cancelarPulsoProximo();
  pararMovimento();
  uploadEmAndamento = false;
  Serial.println(F("EMERGENCY 1"));
}
void rearmarEmergencia() {
  if (emergenciaPressionada()) {
    Serial.println(F("ERRO SOLTE EMERGENCIA"));
    return;
  }
  emergencia = false;
  configurarServos();
  Serial.println(F("EMERGENCY 0"));
}

void carregarSegmento(uint32_t agora) {
  uint8_t dados[TAMANHO_PONTO];
  lerPonto((uint8_t)bancoAtivo, indiceCiclo, dados);
  for (uint8_t i = 0; i < NUM_MOTORES; ++i) {
    origem[i] = posicaoAtual[i];
    destino[i] = dados[i];
  }
  duracaoSegmento = ler16(dados + 7);
  inicioSegmento = agora;
  ultimoFrame = agora - FRAME_MS;
}

bool iniciarCiclo(uint32_t agora, OrigemCiclo origemSolicitada) {
  if (estado != PARADO || pulsoProximoAtivo || emergencia || uploadEmAndamento ||
      emergenciaPressionada()) return false;
  carregarBancoAtivo();
  if (bancoAtivo < 0 || infoAtiva.count == 0) return false;
  for (uint8_t i = 0; i < NUM_MOTORES; ++i) {
    origem[i] = posicaoAtual[i];
    destino[i] = HOME[i];
  }
  duracaoSegmento = HOME_TRANSICAO_MS;
  inicioSegmento = agora;
  ultimoFrame = agora - FRAME_MS;
  indiceCiclo = 0;
  origemCiclo = origemSolicitada;
  estado = MOVER_HOME;
  Serial.println(F("HOME START"));
  return true;
}

void atualizarMovimento(uint32_t agora) {
  if (estado == PARADO || emergencia) return;
  if (estado == PAUSA_HOME) {
    if ((uint32_t)(agora - inicioSegmento) < HOME_PAUSA_MS) return;
    indiceCiclo = 0;
    estado = EXECUTAR_PONTOS;
    carregarSegmento(agora);
    Serial.println(F("CYCLE START"));
    return;
  }
  if ((uint32_t)(agora - ultimoFrame) < FRAME_MS) return;
  ultimoFrame = agora;
  uint32_t decorrido = agora - inicioSegmento;
  bool chegou = decorrido >= duracaoSegmento;
  for (uint8_t i = 0; i < NUM_MOTORES; ++i) {
    int16_t diferenca = (int16_t)destino[i] - origem[i];
    int16_t angulo = chegou ? destino[i] :
      (int16_t)origem[i] + (int32_t)diferenca * decorrido / duracaoSegmento;
    moverEixo(i, (uint8_t)angulo);
  }
  if (!chegou) return;
  if (estado == MOVER_HOME) {
    estado = PAUSA_HOME;
    inicioSegmento = agora;
    return;
  }
  if (++indiceCiclo >= infoAtiva.count) {
    // A saida para o proximo so ocorre no fim de ciclo iniciado no D13.
    bool liberarProximo = (origemCiclo == SINAL_D13);
    pararMovimento();
    Serial.println(F("CYCLE DONE"));
    if (liberarProximo) iniciarPulsoProximo(agora);
  } else carregarSegmento(agora);
}

void atualizarEntradaCentral(uint32_t agora) {
  bool leitura = digitalRead(PINO_CENTRAL) == HIGH;
  if (leitura != sinalBruto) {
    sinalBruto = leitura;
    sinalMudouEm = agora;
  }
  if (leitura != sinalEstavel &&
      (uint32_t)(agora - sinalMudouEm) >= DEBOUNCE_MS) {
    sinalEstavel = leitura;
    if (sinalEstavel && !iniciarCiclo(agora, SINAL_D13))
      Serial.println(F("D13 IGNORADO: SEM EEPROM OU OCUPADO"));
  }
}

bool analisarNumero(const char *texto, uint16_t &numero) {
  if (!texto || !*texto) return false;
  uint32_t valor = 0;
  for (const char *p = texto; *p; ++p) {
    if (*p < '0' || *p > '9') return false;
    valor = valor * 10 + (uint8_t)(*p - '0');
    if (valor > 65535) return false;
  }
  numero = (uint16_t)valor;
  return true;
}

void prefixoResposta(uint16_t id) {
  Serial.print(F("MEM "));
  Serial.print(id);
  Serial.print(' ');
}
void respostaErro(uint16_t id, const __FlashStringHelper *erro) {
  prefixoResposta(id);
  Serial.print(F("ERR "));
  Serial.println(erro);
}
void respostaOk(uint16_t id, const __FlashStringHelper *acao) {
  prefixoResposta(id);
  Serial.print(F("OK "));
  Serial.println(acao);
}

void responderHello(uint16_t id) {
  // O app usa esta resposta para selecionar EEPROM v1, 55 pontos.
  pararMovimento();
  cancelarPulsoProximo();
  uploadEmAndamento = false;
  carregarBancoAtivo();
  prefixoResposta(id);
  Serial.print(F("READY 1 55 "));
  Serial.print(bancoAtivo < 0 ? 0 : infoAtiva.count);
  Serial.print(' ');
  Serial.print(bancoAtivo < 0 ? 0 : infoAtiva.crc);
  Serial.print(' ');
  Serial.print(bancoAtivo < 0 ? 0 : (infoAtiva.flags & 1));
  Serial.print(F(" 0 ")); // sequencia gravada nao usa eletroima
  Serial.print(estado != PARADO ? 1 : 0);
  Serial.println(F(" 0")); // hardware sem eletroima
}

bool comecarUpload(uint8_t quantidade, uint8_t autoStart, uint8_t magnet) {
  if (emergencia || estado != PARADO || EEPROM.length() < 1024 ||
      quantidade == 0 || quantidade > CAPACIDADE || autoStart > 1 || magnet != 0)
    return false;
  carregarBancoAtivo();
  bancoUpload = bancoAtivo == 0 ? 1 : 0;
  pontosUpload = quantidade;
  indiceUpload = 0;
  flagsUpload = autoStart;
  geracaoUpload = bancoAtivo < 0 ? 1 : (uint16_t)(infoAtiva.geracao + 1);
  // O ultimo marcador so sera escrito no COMMIT. Banco antigo preservado.
  EEPROM.update((uint16_t)bancoUpload * TAMANHO_BANCO + 15, 0);
  uploadEmAndamento = true;
  return true;
}

bool armazenarPonto(uint16_t indice, const uint16_t valores[8]) {
  if (!uploadEmAndamento || indice != indiceUpload || indice >= pontosUpload)
    return false;
  uint8_t ponto[TAMANHO_PONTO];
  for (uint8_t i = 0; i < NUM_EIXOS_APP; ++i) {
    if (valores[i] > 180) return false;
    ponto[i] = (uint8_t)valores[i];
  }
  if (valores[6] != 2 || valores[7] < MIN_DURACAO ||
      valores[7] > MAX_DURACAO) return false;
  ponto[6] = 2;
  escrever16(ponto + 7, valores[7]);
  uint16_t endereco = enderecoPonto(bancoUpload, indiceUpload);
  for (uint8_t i = 0; i < TAMANHO_PONTO; ++i)
    EEPROM.update(endereco + i, ponto[i]);
  ++indiceUpload;
  return true;
}

bool terminarUpload(uint16_t crcSolicitado) {
  if (!uploadEmAndamento || indiceUpload != pontosUpload) return false;
  uint16_t crcCalculado = 0;
  if (!crcDados(bancoUpload, pontosUpload, flagsUpload, crcCalculado) ||
      crcCalculado != crcSolicitado) return false;
  uint8_t header[TAMANHO_CABECALHO] = {
    'V','W','R','A', VERSAO, pontosUpload, flagsUpload, 0,
    0,0, 0,0, 0,0, 0, MARCADOR_COMMIT
  };
  escrever16(header + 8, geracaoUpload);
  escrever16(header + 10, crcCalculado);
  uint16_t crcHeader = 0xFFFF;
  for (uint8_t i = 0; i < 12; ++i)
    crcHeader = crcByte(crcHeader, header[i]);
  escrever16(header + 12, crcHeader);
  uint16_t base = (uint16_t)bancoUpload * TAMANHO_BANCO;
  for (uint8_t i = 0; i < 15; ++i)
    EEPROM.update(base + i, header[i]);
  EEPROM.update(base + 15, MARCADOR_COMMIT);
  uploadEmAndamento = false;
  carregarBancoAtivo();
  return bancoAtivo == (int8_t)bancoUpload &&
         infoAtiva.count == pontosUpload && infoAtiva.crc == crcSolicitado;
}

void comandoMemoria(char *tokens[], uint8_t total) {
  uint16_t id;
  if (total < 3 || !analisarNumero(tokens[1], id) || id == 0) return;
  const char *verbo = tokens[2];
  if (strcmp(verbo, "HELLO") == 0 && total == 3) {
    responderHello(id);
    return;
  }
  if (strcmp(verbo, "BEGIN2") == 0) {
    respostaErro(id, F("VERSION"));
    return;
  }
  if (strcmp(verbo, "BEGIN") == 0) {
    uint16_t a, b, c;
    if (total != 6 || !analisarNumero(tokens[3], a) ||
        !analisarNumero(tokens[4], b) || !analisarNumero(tokens[5], c) ||
        a > 55 || b > 1 || c > 1) {
      respostaErro(id, F("FORMAT"));
    } else if (emergencia) {
      respostaErro(id, F("EMERGENCY"));
    } else if (c != 0) {
      respostaErro(id, F("MAGNET"));
    } else if (!comecarUpload((uint8_t)a, (uint8_t)b, (uint8_t)c)) {
      respostaErro(id, F("BUSY"));
    } else respostaOk(id, F("BEGIN"));
    return;
  }
  if (strcmp(verbo, "POINT") == 0) {
    uint16_t valores[9];
    if (total != 12) {
      respostaErro(id, F("FORMAT"));
      return;
    }
    for (uint8_t i = 0; i < 9; ++i)
      if (!analisarNumero(tokens[i + 3], valores[i])) {
        respostaErro(id, F("FORMAT"));
        return;
      }
    if (emergencia) respostaErro(id, F("EMERGENCY"));
    else if (!armazenarPonto(valores[0], valores + 1)) respostaErro(id, F("POINT"));
    else {
      prefixoResposta(id);
      Serial.print(F("OK POINT "));
      Serial.println(valores[0]);
    }
    return;
  }
  if (strcmp(verbo, "COMMIT") == 0) {
    uint16_t crc;
    if (total != 4 || !analisarNumero(tokens[3], crc)) respostaErro(id, F("FORMAT"));
    else if (emergencia) respostaErro(id, F("EMERGENCY"));
    else if (!terminarUpload(crc)) respostaErro(id, F("CRC"));
    else {
      prefixoResposta(id);
      Serial.print(F("STORED "));
      Serial.print(infoAtiva.count);
      Serial.print(' ');
      Serial.print(infoAtiva.crc);
      Serial.print(' ');
      Serial.print(infoAtiva.flags & 1);
      Serial.println(F(" 0"));
    }
    return;
  }
  if (strcmp(verbo, "ABORT") == 0 && total == 3) {
    uploadEmAndamento = false;
    respostaOk(id, F("ABORT"));
    return;
  }
  if (strcmp(verbo, "STOP") == 0 && total == 3) {
    pararMovimento();
    cancelarPulsoProximo();
    uploadEmAndamento = false;
    respostaOk(id, F("STOP"));
    return;
  }
  if (strcmp(verbo, "RUN") == 0 && total == 3) {
    if (emergencia) respostaErro(id, F("EMERGENCY"));
    else if (!iniciarCiclo(millis(), COMANDO_USB)) respostaErro(id, F("RUN"));
    else respostaOk(id, F("RUN"));
    return;
  }
  respostaErro(id, F("FORMAT"));
}

void tratarComando(char *mensagem) {
  char *tokens[13];
  uint8_t total = 0;
  char *salvo = nullptr;
  for (char *p = strtok_r(mensagem, " ", &salvo); p != nullptr;
       p = strtok_r(nullptr, " ", &salvo)) {
    if (total >= 13) return;
    tokens[total++] = p;
  }
  if (!total) return;
  if (strcmp(tokens[0], "MEM") == 0) {
    comandoMemoria(tokens, total);
    return;
  }
  if (strcmp(tokens[0], "STATUS") == 0 && total == 1) {
    Serial.print(F("EMERGENCY ")); Serial.println(emergencia ? 1 : 0);
    Serial.print(F("CYCLE ")); Serial.println(estado != PARADO ? 1 : 0);
    Serial.print(F("ENTRADA_D13 ")); Serial.println(sinalEstavel ? 1 : 0);
    Serial.print(F("SAIDA_D12 ")); Serial.println(pulsoProximoAtivo ? 1 : 0);
    Serial.print(F("EEPROM_POINTS "));
    Serial.println(bancoAtivo < 0 ? 0 : infoAtiva.count);
    Serial.println(F("WRIST_LIMIT 180"));
    return;
  }
  if ((strcmp(tokens[0], "RESET") == 0 ||
       strcmp(tokens[0], "REARMAR") == 0 ||
       strcmp(tokens[0], "R") == 0) && total == 1) {
    if (emergencia) rearmarEmergencia();
    else Serial.println(F("EMERGENCY 0"));
    return;
  }
  if (strcmp(tokens[0], "PARAR") == 0 && total == 1) {
    pararMovimento();
    cancelarPulsoProximo();
    uploadEmAndamento = false;
    Serial.println(F("CYCLE STOPPED"));
    return;
  }
  if (emergencia || uploadEmAndamento) return;
  uint16_t eixo, angulo;
  if (total == 2 && analisarNumero(tokens[0], eixo) &&
      analisarNumero(tokens[1], angulo) && eixo >= 1 &&
      eixo <= NUM_EIXOS_APP && angulo <= 180) {
    pararMovimento();
    cancelarPulsoProximo();
    // Todos os seis eixos do app correspondem a servos fisicos.
    if (eixo <= NUM_MOTORES) moverEixo((uint8_t)(eixo - 1), (uint8_t)angulo);
  }
}

void lerSerial() {
  uint8_t budget = 64;
  while (budget-- && Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      if (!descartandoSerial && tamanhoSerial > 0) {
        if (bufferSerial[tamanhoSerial - 1] == '\r') --tamanhoSerial;
        if (tamanhoSerial > 0) {
          bufferSerial[tamanhoSerial] = '\0';
          tratarComando(bufferSerial);
        }
      }
      tamanhoSerial = 0;
      descartandoSerial = false;
    } else if (!descartandoSerial) {
      if ((unsigned char)c < 32 && c != '\r') descartandoSerial = true;
      else if (tamanhoSerial >= sizeof(bufferSerial) - 1) descartandoSerial = true;
      else bufferSerial[tamanhoSerial++] = c;
    }
  }
}

void setup() {
  // LOW antes de ativar OUTPUT evita comando falso no proximo robo.
  digitalWrite(PINO_PROXIMO, LOW);
  pinMode(PINO_PROXIMO, OUTPUT);
  pinMode(PINO_CENTRAL, INPUT); // RESISTOR PULL-DOWN EXTERNO 10k
  pinMode(PINO_EMERGENCIA, INPUT_PULLUP);
  pinMode(PINO_REARME, INPUT_PULLUP);
  Serial.begin(9600);
  uint32_t agora = millis();
  sinalBruto = sinalEstavel = (digitalRead(PINO_CENTRAL) == HIGH);
  sinalMudouEm = agora;
  rearmeBruto = rearmeEstavel = digitalRead(PINO_REARME);
  rearmeMudouEm = agora;
  emergencia = emergenciaPressionada();
  if (!emergencia) configurarServos();
  carregarBancoAtivo();
  Serial.println(F("VW ROBO 2 - 6 SERVOS - EEPROM APP V1 - D13/D12"));
  if (emergencia) Serial.println(F("EMERGENCY 1"));
}

void loop() {
  uint32_t agora = millis();
  if (emergenciaPressionada()) acionarEmergencia();
  bool estadoBotao = digitalRead(PINO_REARME);
  if (estadoBotao != rearmeBruto) {
    rearmeBruto = estadoBotao;
    rearmeMudouEm = agora;
  }
  if (estadoBotao != rearmeEstavel &&
      (uint32_t)(agora - rearmeMudouEm) >= DEBOUNCE_MS) {
    rearmeEstavel = estadoBotao;
    if (estadoBotao == LOW && emergencia) rearmarEmergencia();
  }
  atualizarEntradaCentral(agora);
  lerSerial();
  if (!emergencia) atualizarMovimento(millis());
  atualizarPulsoProximo(millis());
}
