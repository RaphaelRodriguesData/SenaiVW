/*
  SENAI VOLKSWAGEN - CARRINHO ID.BUZZ
  Arduino Nano + L298N (2 motores CC) + HC-06 (Bluetooth, so recebe)

  Espera o "GO" que o R3 manda pelo Bluetooth (HC-05) no fim do casamento.
  Recebeu: anda 4 s em linha reta com os dois motores e para.
  Depois volta a esperar o proximo GO. Nao anda sozinho ao ligar.

  LIGACOES
    L298N: ENA=D5, IN1=D12, IN2=D3, ENB=D6, IN3=D4, IN4=D8 (mesmos pinos de antes)
    HC-06: TXD -> D10 do Nano, VCC -> 5V, GND -> GND, RXD sem ligar

  LED da placa: pisca devagar = esperando GO; aceso = andando.
  Teste sem Bluetooth: Monitor Serial (9600), digite GO e Enter (carrinho suspenso!).
*/
#include <SoftwareSerial.h>

const byte ENA = 5, IN1 = 12, IN2 = 3;
const byte ENB = 6, IN3 = 4,  IN4 = 8;

SoftwareSerial bluetooth(10, 11);  // RX = D10 (TXD do HC-06), TX = D11 (sem uso)

const unsigned long TEMPO_ANDAR  = 4000;  // tempo andando (ms)
const unsigned long PAUSA_DEPOIS = 1000;  // ignora GOs repetidos logo apos parar (o R3 manda 3x)

bool andando = false;
unsigned long inicio = 0;
unsigned long parouEm = 0;

char linha[8];
byte tam = 0;

void parar() {
  digitalWrite(ENA, LOW);
  digitalWrite(ENB, LOW);
  digitalWrite(IN1, LOW);
  digitalWrite(IN2, LOW);
  digitalWrite(IN3, LOW);
  digitalWrite(IN4, LOW);
}

void andarFrente() {
  digitalWrite(IN1, HIGH);
  digitalWrite(IN2, LOW);
  digitalWrite(IN3, HIGH);
  digitalWrite(IN4, LOW);
  digitalWrite(ENA, HIGH);   // velocidade maxima
  digitalWrite(ENB, HIGH);
}

void comecar() {
  if (andando || millis() - parouEm < PAUSA_DEPOIS) return;  // GO repetido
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
      if (tam > 0 && strcmp(linha, "GO") == 0) comecar();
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
  pinMode(LED_BUILTIN, OUTPUT);
  parar();

  Serial.begin(9600);
  bluetooth.begin(9600);  // HC-06 vem de fabrica em 9600
  Serial.println(F("CARRINHO ID BUZZ: esperando GO"));
}

void loop() {
  lerComando(bluetooth);
  lerComando(Serial);

  if (!andando) {
    digitalWrite(LED_BUILTIN, (millis() / 500) % 2);  // pisca: esperando
    return;
  }

  digitalWrite(LED_BUILTIN, HIGH);
  if (millis() - inicio >= TEMPO_ANDAR) {
    parar();
    andando = false;
    parouEm = millis();
    Serial.println(F("Parou: esperando GO"));
  }
}
