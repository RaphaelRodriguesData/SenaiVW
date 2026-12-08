/*
 * TESTE da ligação PC <-> gêmeo digital, imitando o Uno central (não precisa dos robôs).
 * Grave no Uno central, feche a IDE e rode no PC:
 *   python tools\serial_ws_bridge.py --port COM9
 * Abra o gêmeo e clique em "Bancada real". A cada ciclo o gêmeo deve mostrar:
 * R1 testando -> tensões -> R2 levando a bateria -> R3 fazendo o casamento -> carro saindo.
 * Um ciclo a cada ~3 reprova a bateria (vai para o descarte).
 */

unsigned long ultimoHB = 0;
int ciclo = 0;

void hb() {
  if (millis() - ultimoHB >= 1000) {
    ultimoHB = millis();
    Serial.println(F("SYS;HB"));
  }
}

// espera sem travar o batimento
void espera(unsigned long ms) {
  unsigned long t0 = millis();
  while (millis() - t0 < ms) {
    hb();
    if (Serial.available()) {          // comandos do gêmeo piscam o LED 3x
      String c = Serial.readStringUntil('\n');
      if (c.startsWith("CMD;")) for (int i = 0; i < 3; i++) { digitalWrite(LED_BUILTIN, HIGH); delay(80); digitalWrite(LED_BUILTIN, LOW); delay(80); }
    }
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
  espera(1500);
  Serial.println(F("SYS;STATE;IDLE"));
}

void loop() {
  ciclo++;
  bool reprova = (ciclo % 3 == 0);
  digitalWrite(LED_BUILTIN, HIGH);

  Serial.println(F("R1;START"));
  espera(5000);                                  // R1 descendo e medindo
  Serial.println(reprova ? F("DISP;CELLS;1.45,1.47,0.82,1.46,1.43,1.45")
                         : F("DISP;CELLS;1.45,1.47,1.44,1.46,1.43,1.45"));
  Serial.println(reprova ? F("DISP;RESULT;NOK") : F("DISP;RESULT;OK"));
  espera(800);
  Serial.println(F("R1;DONE"));
  espera(1500);

  Serial.println(F("R2;START"));
  espera(9000);                                  // R2 leva ao assoalho ou ao descarte
  Serial.println(F("R2;DONE"));
  espera(1000);

  if (!reprova) {
    Serial.println(F("R3;START"));
    espera(10000);                               // R3 faz o casamento
    Serial.println(F("R3;DONE"));
    espera(6000);                                // carro saindo
  }
  digitalWrite(LED_BUILTIN, LOW);
  espera(2000);
}
