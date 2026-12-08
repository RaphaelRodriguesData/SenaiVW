/*
 * REFERÊNCIA para o Uno central (supervisório): o que acrescentar no sketch de vocês
 * para o gêmeo digital acompanhar a bancada. Não muda a lógica atual — só imprime
 * pela USB os eventos que o central já conhece.
 *
 * Ideia: o central manda o sinal de início para um robô e espera o sinal de fim.
 *   ao mandar início   ->  Serial.println("R1;START");
 *   ao receber o fim   ->  Serial.println("R1;DONE");
 *   leitura das pilhas ->  DISP;CELLS;1.45,... e DISP;RESULT;OK|NOK
 *   a cada 1 s         ->  SYS;HB   (batimento: mostra que o central está vivo)
 *
 * Os pinos abaixo são EXEMPLO ("Central-Mandar-n" / "Central-Receber-n" do Tinkercad).
 * Troque pelos pinos e pela forma de sinal que vocês já usam.
 */

const uint8_t PINO_MANDAR[3]  = {2, 4, 6};   // central -> robô (início)
const uint8_t PINO_RECEBER[3] = {3, 5, 7};   // robô -> central (fim)
const unsigned long TIMEOUT_MS = 60000;      // mesmo valor de real.timeoutFimS no gêmeo

unsigned long ultimoHB = 0;

// Manda o robô n (0..2) começar e espera ele terminar, avisando o gêmeo dos dois eventos.
bool rodarRobo(uint8_t n) {
  Serial.print('R'); Serial.print(n + 1); Serial.println(F(";START"));
  digitalWrite(PINO_MANDAR[n], HIGH);
  delay(50);
  digitalWrite(PINO_MANDAR[n], LOW);

  unsigned long t0 = millis();
  while (digitalRead(PINO_RECEBER[n]) == LOW) {     // espera o sinal de fim
    batimento();
    if (millis() - t0 > TIMEOUT_MS) {
      Serial.print('R'); Serial.print(n + 1); Serial.println(F(";STATUS;OFFLINE"));
      return false;                                 // o gêmeo mostra "R? não respondeu"
    }
  }
  Serial.print('R'); Serial.print(n + 1); Serial.println(F(";DONE"));
  return true;
}

// Envia as 6 tensões lidas pelo Mega (como o central recebe do Mega fica a cargo de vocês).
void enviarTeste(float v[6], float limite) {
  bool ok = true;
  Serial.print(F("DISP;CELLS;"));
  for (uint8_t i = 0; i < 6; i++) {
    Serial.print(v[i], 2);
    if (i < 5) Serial.print(',');
    if (v[i] < limite) ok = false;
  }
  Serial.println();
  Serial.println(ok ? F("DISP;RESULT;OK") : F("DISP;RESULT;NOK"));
}

void batimento() {
  if (millis() - ultimoHB >= 1000) {
    ultimoHB = millis();
    Serial.println(F("SYS;HB"));
  }
}

void setup() {
  Serial.begin(9600);
  for (uint8_t i = 0; i < 3; i++) {
    pinMode(PINO_MANDAR[i], OUTPUT);
    pinMode(PINO_RECEBER[i], INPUT);
  }
  Serial.println(F("SYS;STATE;IDLE"));
}

void loop() {
  batimento();
  // ... a lógica atual de vocês: botão start, rodarRobo(0), ler Mega, enviarTeste(...),
  //     rodarRobo(1), rodarRobo(2) ...
}
