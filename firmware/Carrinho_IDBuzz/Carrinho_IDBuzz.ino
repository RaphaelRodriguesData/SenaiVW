/*
  SENAI VOLKSWAGEN - CARRINHO ID. BUZZ (Nano no assoalho)
  Recebe "GO" pelo Bluetooth (HC-06, so recebe) vindo do R3 (HC-05)
  e faz a manobra: anda, curva e para. Depois espera o proximo GO.
  NAO anda mais sozinho ao ligar.

  LIGACOES DO HC-06
    VCC -> 5V    GND -> GND
    TXD -> D10   (RX do Arduino; 3,3 V e lido normalmente)
    RXD -> nada  (o carrinho so recebe)

  Teste sem Bluetooth: Monitor Serial (9600), digite GO e Enter.
  Servo usa o Timer1: D9 e D10 perdem o PWM, por isso os ENA/ENB
  continuam em D5/D6 e o D10 so recebe dados.
*/
#include <Servo.h>
#include <SoftwareSerial.h>

Servo direcao;
SoftwareSerial bluetooth(10, 11);  // RX = D10 (TXD do HC-06), TX = D11 (sem uso)

// PINOS DA PONTE H L298N
const int ENA = 5;
const int IN1 = 2;
const int IN2 = 3;

const int ENB = 6;
const int IN3 = 4;
const int IN4 = 7;

// SERVO MOTOR
const int PINO_SERVO = 9;
const int LED = 13;  // aceso = esperando GO, piscando = andando

// CONFIGURACOES
const int VELOCIDADE = 200;
const int POSICAO_INICIAL = 90;
const int POSICAO_CURVA = 120;

// TEMPOS EM MILISSEGUNDOS
const unsigned long INICIO_CURVA = 1000;
const unsigned long FIM_CURVA = 1500;
const unsigned long TEMPO_TOTAL = 2500;
const unsigned long PAUSA_DEPOIS = 1000;  // ignora GOs repetidos logo apos parar

unsigned long inicio = 0;
unsigned long parouEm = 0;
bool andando = false;

char linha[8];
byte tam = 0;

void andarFrente() {
  digitalWrite(IN1, HIGH);
  digitalWrite(IN2, LOW);

  digitalWrite(IN3, HIGH);
  digitalWrite(IN4, LOW);

  analogWrite(ENA, VELOCIDADE);
  analogWrite(ENB, VELOCIDADE);
}

void pararMotores() {
  analogWrite(ENA, 0);
  analogWrite(ENB, 0);

  digitalWrite(IN1, LOW);
  digitalWrite(IN2, LOW);
  digitalWrite(IN3, LOW);
  digitalWrite(IN4, LOW);
}

void comecarManobra() {
  if (andando || millis() - parouEm < PAUSA_DEPOIS) return;  // GO repetido
  direcao.write(POSICAO_INICIAL);
  andarFrente();
  inicio = millis();
  andando = true;
  Serial.println(F("GO recebido: andando"));
}

// Junta os caracteres ate o Enter e confere se chegou "GO"
void lerComando(Stream &porta) {
  while (porta.available() > 0) {
    char c = (char)porta.read();
    if (c == '\n' || c == '\r') {
      linha[tam] = '\0';
      if (tam > 0 && strcmp(linha, "GO") == 0) comecarManobra();
      tam = 0;
    } else if (tam < sizeof(linha) - 1) {
      linha[tam++] = c;
    } else {
      tam = 0;  // lixo: descarta
    }
  }
}

void setup() {
  pinMode(ENA, OUTPUT);
  pinMode(ENB, OUTPUT);

  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  pinMode(IN3, OUTPUT);
  pinMode(IN4, OUTPUT);
  pinMode(LED, OUTPUT);

  pararMotores();

  direcao.attach(PINO_SERVO);
  direcao.write(POSICAO_INICIAL);

  Serial.begin(9600);
  bluetooth.begin(9600);  // HC-06 vem de fabrica em 9600
  Serial.println(F("CARRINHO ID BUZZ: esperando GO"));
}

void loop() {
  lerComando(bluetooth);
  lerComando(Serial);

  if (!andando) {
    digitalWrite(LED, HIGH);
    return;
  }

  unsigned long tempo = millis() - inicio;
  digitalWrite(LED, (tempo / 150) % 2);

  if (tempo < INICIO_CURVA) {
    direcao.write(POSICAO_INICIAL);
  }

  else if (tempo < FIM_CURVA) {
    direcao.write(POSICAO_CURVA);
  }

  else if (tempo < TEMPO_TOTAL) {
    direcao.write(POSICAO_INICIAL);
  }

  else {
    pararMotores();
    direcao.write(POSICAO_INICIAL);
    andando = false;
    parouEm = millis();
    Serial.println(F("Manobra concluida: esperando GO"));
  }
}
