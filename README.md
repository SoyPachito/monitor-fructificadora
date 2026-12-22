# Fructificadora · Monitor 3D

**[Ver la demo en vivo](https://soypachito.github.io/monitor/)** (corre en el navegador con datos simulados)

![Monitor 3D](docs/monitor.jpg)

Monitor 3D en vivo de una cámara de fructificación de hongos ostra (*Pleurotus*).
El render corre en el **navegador** (TypeScript + Three.js + Vite) y reacciona en
tiempo real a los datos del sensor DHT21 montado en un Arduino Mega. La Raspberry Pi 5
lee el serial, corre el backend Python y sirve todo. Vía Tailscale lo ves desde
cualquier dispositivo sin abrir puertos al router (importante en Chile con CGNAT).

## Principio de diseño

La Pi **no** renderiza el 3D. Solo lee el serial del Arduino y empuja JSON por
WebSocket. Todo el trabajo gráfico lo hace el navegador del que mira. El modelo 3D
reacciona **solo** a dos números (`temperature`, `humidity`), aislados en
`applyReading()` dentro de `src/state.ts`. Da igual si vienen del sensor real, del
simulador del backend o de los sliders manuales.

## Estructura del proyecto

```
fructi-monitor/
│
├── src/                     Frontend TypeScript + Three.js
│   ├── state.ts             Contrato de datos: applyReading() es el único punto de entrada
│   ├── control.ts           Histéresis 85-92 % + física del modo simulación
│   ├── scene.ts             Geometría estática (cámara, humidificador, sustratos)
│   ├── particles.ts         Flujos: niebla (baja) + convección (sube)
│   ├── controls.ts          Cámara orbit propia (sin dependencias externas)
│   ├── ws.ts                Cliente WebSocket con reconexión automática
│   ├── ui.ts                Panel: modo, sliders, readouts, LEDs
│   └── main.ts              Punto de entrada: arma todo y corre el loop
│
├── server/                  Backend Python (FastAPI + pyserial)
│   ├── main.py              Servidor: serial → WebSocket + archivos estáticos
│   ├── requirements.txt     Dependencias Python
│   └── .env.example         Variables de entorno configurables
│
├── firmware/
│   └── fructi_monitor/
│       └── fructi_monitor.ino   Sketch Arduino Mega (DHT21 + relé)
│
├── dist/                    Frontend compilado (generado por npm run build)
├── index.html
├── vite.config.ts
└── package.json
```

---

## 1 · Desarrollo del frontend (solo Three.js, sin backend)

```bash
npm install        # solo la primera vez
npm run dev        # abre http://localhost:5173
```

Arranca en modo **Simulación**: la histéresis 85–92 % corre solo en el navegador.
Cambia a **Manual** para meter valores con los sliders.

---

## 2 · Desarrollo del backend en Windows (sin Mega, datos simulados)

El backend detecta automáticamente que el puerto serial no existe y activa el
simulador interno, que replica la misma histéresis del firmware.

```powershell
# En la carpeta server/
cd server
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Arrancar (el simulador se activa solo porque /dev/ttyACM0 no existe en Windows)
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Abre `http://localhost:8000/ws` no funciona en el navegador directamente, pero
si corres `npm run dev` en paralelo, el frontend en `http://localhost:5173` se
conectará a `ws://localhost:8000/ws` automáticamente.

Si tu Mega está en Windows en `COM3`:

```powershell
$env:SERIAL_PORT = "COM3"
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

---

## 3 · Compilar el frontend y servirlo desde el backend

```bash
# En la raíz del proyecto
npm run build       # genera dist/

# Luego arrancar el backend (sirve dist/ automáticamente en /)
cd server
uvicorn main:app --host 0.0.0.0 --port 8000
```

El backend detecta la carpeta `dist/` y la monta en `/`. Un solo proceso sirve
tanto el frontend estático como el WebSocket en `ws://host:8000/ws`.

---

## 3.5 · Análisis simbólico con Wolfram Alpha (campos vectoriales y EDO)

El monitor calcula a mano los campos escalares/vectoriales (`src/campos/`) y la
física de la cámara (`src/control.ts`). Wolfram Alpha sirve para **validar y
extender** esa matemática de forma simbólica: divergencia, rotacional, gradiente,
gráfico del campo y la **solución cerrada de las EDO de primer orden** de la
cámara (enfriamiento de Newton del aire + tasa de humedad por histéresis).

El **AppID nunca viaja al navegador**: el frontend pega a `/api/wolfram/*` y es el
backend quien habla con Wolfram. Sin AppID, el monitor 3D funciona igual y solo
se desactiva el panel `∂ Wolfram`.

### Conseguir un AppID (gratis)

1. Crea una cuenta en <https://developer.wolframalpha.com/> y registra una app
   de tipo *Full Results API*. Da 2000 consultas/mes gratis.
2. Copia el AppID a `server/.env`:

   ```bash
   WOLFRAM_APP_ID=XXXXXX-XXXXXXXXXX
   ```

3. Reinicia el backend. En la UI, abre el panel con el botón **∂ Wolfram**.

### Endpoints del backend

| Endpoint | Qué hace |
|---|---|
| `GET /api/wolfram/estado` | `{configurado: bool}` — el frontend oculta el panel si falta el AppID |
| `GET /api/wolfram/catalogo` | Campos y EDO disponibles (sin consumir cuota) |
| `GET /api/wolfram/campo?id=…&op=grad\|div\|curl\|plot` | Analiza un campo del catálogo |
| `GET /api/wolfram/edo?id=…` | Resuelve una EDO de primer orden de la cámara |
| `GET /api/wolfram/consulta?input=…` | Consulta libre a Wolfram |

El catálogo reutiliza las **mismas ecuaciones** del código, así Wolfram valida lo
que el render ya dibuja (ej. `curl(-y, x) = 2`, `div(-y, x) = 0`, o
`T'(t) = 0.4(16.5 − T)`, `T(0)=18`). Ejemplo por consola:

```bash
curl "http://localhost:8000/api/wolfram/edo?id=temp-on"
curl "http://localhost:8000/api/wolfram/campo?id=rotacional&op=curl"
```

---

## 4 · Despliegue en la Raspberry Pi (sensor real)

### 4.1 Instalar dependencias

```bash
sudo apt update && sudo apt install -y python3-pip python3-venv git

cd ~/fructi-monitor/server
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 4.2 Dar permisos al puerto serial

El usuario `pi` (o el tuyo) necesita estar en el grupo `dialout`:

```bash
sudo usermod -aG dialout $USER
# Cerrar sesión y volver a entrar para que tome efecto
```

### 4.3 Arrancar manualmente

```bash
cd ~/fructi-monitor

# Compilar el frontend primero (solo necesario al desplegar o al cambiar el front)
npm run build

# Arrancar el backend (con el Mega conectado por USB)
SERIAL_PORT=/dev/ttyACM0 source server/.venv/bin/activate && \
  uvicorn server.main:app --host 0.0.0.0 --port 8000
```

### 4.4 Arrancar automáticamente con systemd

```bash
sudo nano /etc/systemd/system/fructi-monitor.service
```

Contenido del servicio (ajustar el usuario y la ruta):

```ini
[Unit]
Description=Fructi-Monitor backend
After=network.target

[Service]
User=pi
WorkingDirectory=/home/pi/fructi-monitor/server
Environment=SERIAL_PORT=/dev/ttyACM0
ExecStart=/home/pi/fructi-monitor/server/.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable fructi-monitor
sudo systemctl start fructi-monitor
sudo systemctl status fructi-monitor   # verificar que arrancó
```

---

## 5 · Firmware Arduino Mega

**Biblioteca requerida** (instalar desde el Gestor de Bibliotecas del IDE de Arduino):
- *DHT sensor library* de Adafruit
- *Adafruit Unified Sensor* (dependencia automática)

**Archivo:** `firmware/fructi_monitor/fructi_monitor.ino`

Pines por defecto (editables al inicio del sketch):

| Componente | Pin | Nota |
|---|---|---|
| DHT21 datos | 2 | Pull-up 10 kΩ a 5 V |
| Relé (humidificador) | 8 | HIGH = activa |

Lógica de histéresis implementada en el Arduino:

```
HR < 85 % → enciende humidificador
HR > 92 % → apaga humidificador
85–92 %   → mantiene el estado anterior (sin conmutar el relé)
```

El sketch imprime por serial cada 2 s en el formato que espera el backend:

```
18.4,88.0
```

---

## 6 · Acceso remoto vía Tailscale (sin abrir puertos)

En Chile casi todos los ISP usan CGNAT, así que abrir puertos en el router no
funciona. Tailscale lo esquiva con un túnel cifrado punto a punto.

### Instalar Tailscale

```bash
# Raspberry Pi
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up

# PC / celular: descargar desde https://tailscale.com/download
# (misma cuenta Tailscale en todos los dispositivos)
```

### Acceder al monitor

Una vez que ambos dispositivos están en la misma tailnet:

```
http://<nombre-de-la-pi>:8000
```

El nombre aparece en el panel de Tailscale (ej. `raspberry-pi.tail12345.ts.net`).

### Verificar que el backend está vivo

```bash
curl http://<nombre-de-la-pi>:8000/health
# → {"status":"ok","lectura":{"temperature":18.4,"humidity":88.0}}
```

Nada queda expuesto a internet; el túnel va cifrado extremo a extremo.

---

## Variables de entorno del backend

| Variable | Default | Descripción |
|---|---|---|
| `SERIAL_PORT` | `/dev/ttyACM0` | Puerto serial del Arduino |
| `SERIAL_BAUD` | `9600` | Velocidad serial |
| `EMIT_INTERVAL` | `0.5` | Segundos entre emisiones WebSocket |
| `WOLFRAM_APP_ID` | *(vacío)* | AppID del Wolfram Alpha Full Results API (opcional) |
| `WOLFRAM_TIMEOUT` | `20` | Segundos de espera por consulta a Wolfram |

Copia `server/.env.example` a `server/.env` y ajusta. Nunca subas `.env` al repo.
