// ============================================================
//  fructi_monitor.ino — Firmware Arduino Mega 2560
//  Monitor de cámara de fructificación de hongos ostra
//
//  Dependencias (instalar desde el Gestor de Bibliotecas del IDE):
//    - "DHT sensor library" de Adafruit
//    - "Adafruit Unified Sensor" de Adafruit (dependencia del anterior)
//
//  Conexiones sugeridas:
//    DHT21/AM2301       → Pin 2  (datos), 5 V, GND
//                         Resistencia pull-up 10 kΩ entre datos y 5 V
//    Módulo relé humidif.→ IN → Pin 8 ; VCC → 5 V ; GND → GND
//                         Contactos (COM/NO) → red 220 V → humidificador
//    Módulo relé vent.   → IN → Pin 6 ; VCC → 5 V ; GND → GND
//                         Contactos (COM/NO) → batería 9 V → ventilador
//                         Ciclo por TIEMPO: 30 min encendido cada 8 h (3×/día).
//
//  NOTA: muchos módulos relé de 1 canal son ACTIVOS EN BAJO (IN=LOW enciende).
//  Ajusta RELE_*_ACTIVO_BAJO abajo según tu módulo (ver instrucción de prueba).
//
//  MODO MANUAL (comandos por serial, una línea terminada en \n):
//    HUM:ON | HUM:OFF | HUM:AUTO      → controla el humidificador
//    VENT:ON | VENT:OFF | VENT:AUTO   → controla el ventilador
//    MODO:AUTO                        → devuelve ambos relés a automático
//  En ON/OFF el relé queda fijo; AUTO devuelve el control a la lógica normal.
//  Responde "ACK <cmd>" o "ERR <cmd>" por serial. Sigue enviando "temp,hum".
// ============================================================

#include "DHT.h"

// ---- Pines configurables -------------------------------------------
#define PIN_DHT        2    // Pin de datos del sensor DHT21/AM2301
#define PIN_RELE       8    // Módulo relé humidificador (IN)
#define PIN_VENTILADOR 6    // Módulo relé ventilador    (IN en D6)

// ---- Polaridad de los módulos relé ---------------------------------
// true  = ACTIVO EN BAJO (IN=LOW enciende el relé) — típico en los módulos
//         azules de 1 canal (SONGLE/TONGLING con optoacoplador).
// false = ACTIVO EN ALTO (IN=HIGH enciende).
// Para saber cuál es el tuyo: sube el sketch y observa el LED del módulo al
// arrancar (en setup dejamos ambos APAGADOS). Si el relé/LED queda encendido
// al arrancar, tu módulo es del otro tipo → cambia el valor correspondiente.
#define RELE_HUM_ACTIVO_BAJO   true
#define RELE_VENT_ACTIVO_BAJO  false   // módulo del ventilador es ACTIVO EN ALTO

// ---- Umbrales de histéresis del humidificador ----------------------
// Deben coincidir con HUMEDAD_MIN / HUMEDAD_MAX en el backend y el frontend.
#define HUMEDAD_MIN  80.0f   // % — enciende el humidificador (cae bajo 80 %)
#define HUMEDAD_MAX  92.0f   // % — apaga el humidificador

// ---- Ciclo por tiempo del ventilador -------------------------------
// El ventilador de recambio de aire se enciende 30 min cada 8 h (3 veces
// al día), sin depender de temperatura ni humedad. Arranca APAGADO: se
// enciende durante los últimos 30 min de cada período de 8 h. Se usan
// unsigned long para que la resta de millis() sea correcta incluso tras el
// rollover (~49 días).
const unsigned long PERIODO_VENT  = 8UL * 60UL * 60UL * 1000UL;  // 8 h entre ciclos
const unsigned long DURACION_VENT = 30UL * 60UL * 1000UL;        // 30 min encendido

// Instante de arranque (se fija en setup) — referencia del ciclo de 8 h.
unsigned long arranqueVent = 0;

// ---- Intervalo de lectura ------------------------------------------
#define INTERVALO_MS  2000   // milisegundos entre lecturas del DHT

// ---- Objeto sensor -------------------------------------------------
DHT dht(PIN_DHT, DHT21);

// Estado del humidificador en AUTO (memoria de la histéresis)
bool humidificadorActivo = false;

// ---- Modo manual (comandos por serial) -----------------------------
// Por defecto todo en AUTO. Cada relé tiene su override independiente.
bool humModoManual  = false;   // ¿humidificador en modo manual?
bool humManual      = false;   // estado deseado del humidificador en manual
bool ventModoManual = false;   // ¿ventilador en modo manual?
bool ventManual     = false;   // estado deseado del ventilador en manual

// Buffer para leer comandos por serial (línea terminada en \n o \r)
char cmdBuf[24];
uint8_t cmdLen = 0;

/**
 * Escribe el nivel correcto en el pin de un módulo relé según su polaridad.
 * encender=true  → activar el relé (nivel depende de activoBajo)
 * activoBajo=true → módulo activo en bajo: encender = LOW.
 */
void escribirRele(uint8_t pin, bool encender, bool activoBajo) {
  bool nivel = activoBajo ? !encender : encender;
  digitalWrite(pin, nivel ? HIGH : LOW);
}

/**
 * Aplica un comando de texto ya completo (sin salto de línea).
 * Comandos válidos: HUM:ON/OFF/AUTO, VENT:ON/OFF/AUTO, MODO:AUTO.
 */
void ejecutarComando(const char* cmd) {
  if      (strcmp(cmd, "HUM:ON")   == 0) { humModoManual  = true;  humManual  = true;  }
  else if (strcmp(cmd, "HUM:OFF")  == 0) { humModoManual  = true;  humManual  = false; }
  else if (strcmp(cmd, "HUM:AUTO") == 0) { humModoManual  = false;                     }
  else if (strcmp(cmd, "VENT:ON")  == 0) { ventModoManual = true;  ventManual = true;  }
  else if (strcmp(cmd, "VENT:OFF") == 0) { ventModoManual = true;  ventManual = false; }
  else if (strcmp(cmd, "VENT:AUTO")== 0) { ventModoManual = false;                     }
  else if (strcmp(cmd, "MODO:AUTO")== 0) { humModoManual  = false; ventModoManual = false; }
  else { Serial.print("ERR "); Serial.println(cmd); return; }
  Serial.print("ACK "); Serial.println(cmd);
}

/**
 * Lee caracteres disponibles del serial y ejecuta el comando al recibir \n/\r.
 * No bloquea: consume solo lo que hay en el buffer de entrada.
 */
void procesarComandos() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdLen > 0) {
        cmdBuf[cmdLen] = '\0';
        ejecutarComando(cmdBuf);
        cmdLen = 0;
      }
    } else if (cmdLen < sizeof(cmdBuf) - 1) {
      cmdBuf[cmdLen++] = c;
    }
  }
}

// ============================================================
//  setup
// ============================================================
void setup() {
  Serial.begin(9600);          // velocidad que espera el backend Python

  pinMode(PIN_RELE, OUTPUT);
  escribirRele(PIN_RELE, false, RELE_HUM_ACTIVO_BAJO);        // humidificador apagado

  pinMode(PIN_VENTILADOR, OUTPUT);
  escribirRele(PIN_VENTILADOR, false, RELE_VENT_ACTIVO_BAJO); // ventilador apagado

  arranqueVent = millis();     // el ciclo de 8 h se cuenta desde ahora

  dht.begin();

  // El DHT21 necesita ~1 s para estabilizarse tras el encendido
  delay(2000);
}

// ============================================================
//  loop
// ============================================================
void loop() {
  // Atender comandos por serial en cada vuelta (loop no bloqueante).
  procesarComandos();

  unsigned long ahora = millis();

  // ---- Lectura periódica del DHT (no bloqueante) -------------------
  // Cada INTERVALO_MS leemos el sensor, actualizamos la histéresis (que solo
  // aplica si el humidificador está en AUTO) y enviamos la lectura por serial.
  static unsigned long ultimaLectura = 0;
  if (ahora - ultimaLectura >= INTERVALO_MS) {
    ultimaLectura = ahora;
    float humedad     = dht.readHumidity();
    float temperatura = dht.readTemperature(); // °C
    if (!isnan(humedad) && !isnan(temperatura)) {
      // Histéresis: memoria del estado AUTO del humidificador.
      if (humedad < HUMEDAD_MIN) {
        humidificadorActivo = true;   // HR baja (< 80 %) → encender
      } else if (humedad > HUMEDAD_MAX) {
        humidificadorActivo = false;  // HR alta (> 92 %) → apagar
      }
      // Enviar lectura al Raspberry Pi. Formato: "temperatura,humedad\n".
      Serial.print(temperatura, 1);
      Serial.print(',');
      Serial.println(humedad, 1);
    }
  }

  // ---- Aplicar el humidificador (manual tiene prioridad) -----------
  bool humOut = humModoManual ? humManual : humidificadorActivo;
  escribirRele(PIN_RELE, humOut, RELE_HUM_ACTIVO_BAJO);

  // ---- Aplicar el ventilador ---------------------------------------
  // AUTO: pulso de 30 min al final de cada período de 8 h (arranca apagado).
  // MANUAL: sigue el estado comandado.
  bool ventOut;
  if (ventModoManual) {
    ventOut = ventManual;
  } else {
    unsigned long faseVent = (ahora - arranqueVent) % PERIODO_VENT;
    ventOut = (faseVent >= PERIODO_VENT - DURACION_VENT);
  }
  escribirRele(PIN_VENTILADOR, ventOut, RELE_VENT_ACTIVO_BAJO);

  delay(20);   // pequeño respiro; los comandos siguen respondiendo rápido
}
