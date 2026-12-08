/*
  CONFIGURAR O HC-05 DO R3 (uma vez so)
  Grave este sketch NO UNO DO R3, configure, e depois grave de volta o VW_Robotic_3.

  1. Desligue o Uno. Segure o botaozinho do HC-05 (ou ligue o pino EN/KEY no 3,3 V)
     e ligue o Uno. O LED do HC-05 deve piscar DEVAGAR (a cada ~2 s) = modo AT.
  2. Monitor Serial: 9600 baud e "Ambos NL e CR".
  3. Digite os comandos abaixo, um por vez (cada um deve responder OK):

     AT
     AT+ORGL                 volta para o padrao de fabrica
     AT+ROLE=1               mestre (quem conecta)
     AT+CMODE=0              conecta so no endereco do BIND
     AT+UART=9600,0,0        mesma velocidade do HC-06
     AT+INIT                 (se responder ERROR(17), tudo bem)
     AT+INQM=0,5,9
     AT+INQ                  procura modulos: aparece +INQ:98D3:31:F5A1B2,...
                             (o HC-06 do carrinho tem que estar ligado)
     AT+RNAME?98D3,31,F5A1B2 confirma se o nome e o do HC-06
     AT+PSWD=1234            senha do HC-06 (padrao 1234; em alguns: AT+PSWD="1234")
     AT+BIND=98D3,31,F5A1B2  endereco do HC-06 com VIRGULAS no lugar dos dois-pontos

  4. Desligue e ligue o Uno sem segurar o botao. Com o carrinho ligado, os LEDs
     dos dois modulos param de piscar rapido e ficam piscando 2x a cada 2 s
     (HC-05) / aceso fixo (HC-06) = pareados.

  LIGACOES: HC-05 TXD -> D3 · HC-05 RXD <- D4 por divisor (1k do D4, 2k para o GND)
            VCC -> 5V · GND -> GND
*/
#include <SoftwareSerial.h>

SoftwareSerial bt(3, 4);  // RX, TX (mesmos pinos do VW_Robotic_3)

void setup() {
  Serial.begin(9600);
  bt.begin(38400);  // o modo AT do HC-05 e sempre 38400
  Serial.println(F("Modo AT do HC-05. Digite AT e Enter (Ambos NL e CR)."));
}

void loop() {
  if (bt.available()) Serial.write(bt.read());
  if (Serial.available()) bt.write(Serial.read());
}
