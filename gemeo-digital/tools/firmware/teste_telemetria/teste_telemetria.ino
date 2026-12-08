/*
 * TESTE do modo "ângulos reais" (opcional): o Uno central manda os ângulos dos servos.
 * Grave no Uno central, feche a IDE e rode no PC:
 *   python tools\serial_ws_bridge.py --port COM9
 * Depois abra o gêmeo e clique em "Bancada real": os 3 braços devem se mexer devagar
 * e o dispositivo deve mostrar tensões. Isso confirma USB + ponte + gêmeo.
 *
 * Os ângulos aqui são de mentira (uma onda). Para o ciclo normal da bancada use
 * teste_eventos.ino (sinais de início/fim), que não precisa dos ângulos.
 */

unsigned long ultimo = 0;
unsigned long ultimoTeste = 0;
float t = 0;

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println(F("SYS;STATE;RUNNING"));
}

void enviaRobo(const char* id, int base, int braco, int antebraco, int pitch, int yaw, int garra, bool temGarra) {
  Serial.print(id);
  Serial.print(F(";JOINTS;"));
  Serial.print(base); Serial.print(',');
  Serial.print(braco); Serial.print(',');
  Serial.print(antebraco); Serial.print(',');
  Serial.print(pitch); Serial.print(',');
  Serial.print(yaw);
  if (temGarra) { Serial.print(','); Serial.print(garra); }
  Serial.println();
}

void loop() {
  // 10 vezes por segundo: ângulos dos 3 robôs
  if (millis() - ultimo >= 100) {
    ultimo = millis();
    t += 0.05;
    int onda = (int)(30 * sin(t));           // vai de -30 a +30 graus
    enviaRobo("R1", 90 + onda, 109, 100, 8, 90, 0, false);
    enviaRobo("R2", 90 - onda, 100 + onda / 2, 105, 15, 90, 40 + abs(onda) * 2, true);
    enviaRobo("R3", 90 + onda / 2, 109, 100 - onda / 2, 8, 90, 0, false);
    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));  // pisca = está enviando
  }

  // a cada 5 s: uma leitura de pilhas (a P5 vem baixa para testar o "não conforme")
  if (millis() - ultimoTeste >= 5000) {
    ultimoTeste = millis();
    Serial.println(F("DISP;STATUS;OK"));
    Serial.println(F("DISP;CELLS;1.45,1.47,1.44,1.46,0.80,1.45"));
    Serial.println(F("DISP;RESULT;NOK"));
  }

  // comandos vindos do gêmeo (START, PAUSE...) só piscam o LED 3x, para ver que chegaram
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    if (cmd.startsWith("CMD;")) {
      for (int i = 0; i < 3; i++) { digitalWrite(LED_BUILTIN, HIGH); delay(80); digitalWrite(LED_BUILTIN, LOW); delay(80); }
      Serial.print(F("SYS;STATE;"));
      Serial.println(cmd == "CMD;PAUSE" ? "PAUSED" : cmd == "CMD;EMERGENCY" ? "EMERGENCY" : "RUNNING");
    }
  }
}
