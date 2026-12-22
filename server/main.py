"""
Backend FastAPI — Monitor 3D de Fructificadora de Hongos
=========================================================
Lee el sensor DHT21 del Arduino Mega por puerto serial y emite JSON por
WebSocket a todos los clientes conectados. Si el puerto serial no está
disponible (ej. desarrollo en Windows sin el Mega), genera datos simulados
que replican la histéresis 85-92 % implementada en el firmware.

Configuración (variables de entorno, sin credenciales en el código):
  SERIAL_PORT   — puerto serial del Arduino  (default: /dev/ttyACM0)
  SERIAL_BAUD   — velocidad serial           (default: 9600)
  EMIT_INTERVAL — segundos entre emisiones   (default: 0.5)

Ejemplo de uso:
  # Windows — simulación
  uvicorn main:app --reload --host 0.0.0.0 --port 8000

  # Raspberry Pi — sensor real
  SERIAL_PORT=/dev/ttyACM0 uvicorn main:app --host 0.0.0.0 --port 8000
"""

import asyncio
import json
import os
import random
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

import wolfram

# Carga server/.env si existe, para que WOLFRAM_APP_ID, DATA_CSV, etc. queden
# disponibles sin tener que pasar --env-file ni exportarlas a mano. En el Pi se
# pueden seguir definiendo como variables de entorno reales (load_dotenv no las
# pisa). Si python-dotenv no está instalado, el backend arranca igual.
try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

# ===========================================================================
# Configuración
# ===========================================================================
SERIAL_PORT   = os.getenv("SERIAL_PORT", "/dev/ttyACM0")
SERIAL_BAUD   = int(os.getenv("SERIAL_BAUD", "9600"))
EMIT_INTERVAL = float(os.getenv("EMIT_INTERVAL", "0.5"))

# Fuente CSV: archivo que el Raspberry va actualizando (registro histórico).
# Si DATA_CSV apunta a un archivo existente, se usa COMO fuente de datos en
# lugar del serial/simulador. Formato esperado (separador configurable):
#   fecha;hora;temperatura_C;humedad_%
DATA_CSV = os.getenv("DATA_CSV", "").strip()
CSV_SEP  = os.getenv("CSV_SEP", ";")

# Buzón de comandos manuales que vigila el logger del Pi (dueño del puerto serie).
# El backend solo ESCRIBE aquí; el logger reenvía cada línea al Arduino.
COMANDO_FILE = os.getenv("COMANDO_FILE", "").strip()

# Mismos umbrales que en el firmware y en src/state.ts del frontend
HUMEDAD_MIN = 85.0
HUMEDAD_MAX = 92.0

# ===========================================================================
# Estado global (compartido entre el hilo serial y las corutinas WebSocket)
# ===========================================================================
ultima_lectura: dict[str, float] = {"temperature": 18.0, "humidity": 80.0}
_lock_lectura = threading.Lock()          # protege escrituras al dict

# Cada cliente WebSocket tiene su propia cola de mensajes
colas_clientes: list[asyncio.Queue[str]] = []
_lock_colas = threading.Lock()


def _set_lectura(temp: float, hum: float) -> None:
    """Escribe en ultima_lectura de forma segura entre hilos."""
    global ultima_lectura
    with _lock_lectura:
        ultima_lectura = {
            "temperature": round(temp, 1),
            "humidity":    round(hum,  1),
        }


def _get_lectura() -> dict[str, float]:
    with _lock_lectura:
        return dict(ultima_lectura)


# ---------------------------------------------------------------------------
# Control manual de relés
# El backend NO toca el puerto serial (lo tiene el logger). Escribe el comando
# en COMANDO_FILE; el logger lo vigila y lo reenvía al Arduino.
# ---------------------------------------------------------------------------
# Estado reportado a la UI: "auto" | "on" | "off" por relé.
estado_reles: dict[str, str] = {"hum": "auto", "vent": "auto"}
_lock_reles = threading.Lock()

_CMD_MAP = {
    ("hum",  "on"):   "HUM:ON",   ("hum",  "off"): "HUM:OFF",  ("hum",  "auto"): "HUM:AUTO",
    ("vent", "on"):   "VENT:ON",  ("vent", "off"): "VENT:OFF", ("vent", "auto"): "VENT:AUTO",
}


def _enviar_comando(rele: str, valor: str) -> str:
    """Traduce (relé, valor) a un comando y lo escribe en el buzón."""
    cmd = _CMD_MAP.get((rele, valor))
    if cmd is None:
        raise HTTPException(status_code=400, detail=f"Comando inválido: {rele}={valor}")
    if not COMANDO_FILE:
        raise HTTPException(status_code=503, detail="COMANDO_FILE no configurado en el backend")
    try:
        with open(COMANDO_FILE, "a", encoding="utf-8") as f:
            f.write(cmd + "\n")
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"No se pudo escribir el buzón: {exc}")
    with _lock_reles:
        estado_reles[rele] = valor
    return cmd


# ===========================================================================
# Lector serial (corre en un hilo OS para no bloquear el event loop)
# ===========================================================================

def _abrir_serial():
    """Intenta abrir el puerto serial. Retorna el objeto o None."""
    try:
        import serial  # importación local: si no está instalado no rompe el arranque
        ser = serial.Serial(SERIAL_PORT, SERIAL_BAUD, timeout=3)
        print(f"[serial] Conectado a {SERIAL_PORT} @ {SERIAL_BAUD} bauds")
        return ser
    except Exception as exc:
        print(f"[serial] No se pudo abrir '{SERIAL_PORT}': {exc}")
        print("[serial] ► Usando datos SIMULADOS con histéresis 85–92 %")
        return None


def _hilo_serial(ser) -> None:
    """
    Hilo daemon que lee líneas 'temp,humedad' del Arduino.
    Si readline falla o la línea es inválida, reintenta sin caerse.
    """
    while True:
        try:
            linea = ser.readline().decode("ascii", errors="ignore").strip()
            partes = linea.split(",")
            if len(partes) == 2:
                t, h = float(partes[0]), float(partes[1])
                # Validación de rango para descartar lecturas corruptas
                if -10 < t < 60 and 0 < h <= 100:
                    _set_lectura(t, h)
        except ValueError:
            pass  # línea mal formada, se ignora
        except Exception as exc:
            print(f"[serial] Error de lectura: {exc}")
            time.sleep(2)


# ===========================================================================
# Lector CSV (corre en un hilo OS — sondea el archivo que actualiza el Pi)
# ===========================================================================

def _abrir_csv():
    """Si DATA_CSV apunta a un archivo existente, retorna su Path; si no, None."""
    if not DATA_CSV:
        return None
    p = Path(DATA_CSV)
    if p.is_file():
        print(f"[csv] Leyendo datos desde {p}")
        return p
    print(f"[csv] DATA_CSV='{DATA_CSV}' no existe; se ignora esta fuente.")
    return None


def _parsear_linea_csv(linea: str):
    """'fecha;hora;temp;hum' -> (temp, hum), o None si no es una fila válida."""
    partes = linea.strip().split(CSV_SEP)
    if len(partes) < 4:
        return None
    try:
        t, h = float(partes[2]), float(partes[3])
    except ValueError:
        return None  # cabecera u otra línea no numérica
    # Misma validación de rango que el lector serial (descarta corruptas)
    if -10 < t < 60 and 0 < h <= 100:
        return t, h
    return None


def _ultima_lectura_csv(path: Path):
    """Última fila válida del CSV. None si el archivo está bloqueado o vacío."""
    try:
        with path.open("r", encoding="utf-8", errors="ignore") as f:
            lineas = f.readlines()
    except OSError:
        return None  # el Pi puede estar escribiendo justo ahora: reintentar luego
    for linea in reversed(lineas):
        lectura = _parsear_linea_csv(linea)
        if lectura:
            return lectura
    return None


def _hilo_csv(path: Path) -> None:
    """
    Hilo daemon que sondea el CSV y publica la última lectura.
    El Pi solo AGREGA líneas, así que basta con leer la última fila válida.
    """
    intervalo = max(EMIT_INTERVAL, 1.0)
    while True:
        lectura = _ultima_lectura_csv(path)
        if lectura:
            _set_lectura(lectura[0], lectura[1])
        time.sleep(intervalo)


# ===========================================================================
# Simulador (usado cuando no hay serial)
# ===========================================================================

def _paso_simulado(sim: dict) -> None:
    """
    Avanza un tick de simulación replicando la histéresis del firmware:
      - HR < 85 % → humidificador ON  → HR sube ~0.3 %/tick
      - HR > 92 % → humidificador OFF → HR baja ~0.1 %/tick
    """
    h = sim["humidity"]
    t = sim["temperature"]

    if h < HUMEDAD_MIN:
        sim["on"] = True
    elif h > HUMEDAD_MAX:
        sim["on"] = False

    if sim["on"]:
        h += random.uniform(0.15, 0.45)   # sube con el humidificador
    else:
        h -= random.uniform(0.05, 0.20)   # baja por evaporación natural

    t += random.uniform(-0.04, 0.04)      # pequeñas fluctuaciones térmicas

    sim["humidity"]    = round(min(max(h, 60.0), 99.0), 1)
    sim["temperature"] = round(min(max(t, 17.0), 23.0), 1)


# ===========================================================================
# Tarea de emisión (event loop — difunde ultima_lectura a todos los clientes)
# ===========================================================================

async def _tarea_emisor(modo_sim: bool) -> None:
    """
    Cada EMIT_INTERVAL segundos:
      1. Actualiza ultima_lectura (solo en modo simulado).
      2. Serializa a JSON y lo pone en la cola de cada cliente conectado.
    """
    sim = {"humidity": 80.0, "temperature": 20.0, "on": False}

    while True:
        if modo_sim:
            _paso_simulado(sim)
            _set_lectura(sim["temperature"], sim["humidity"])

        payload = json.dumps(_get_lectura())

        with _lock_colas:
            snapshot = list(colas_clientes)

        for cola in snapshot:
            try:
                cola.put_nowait(payload)
            except asyncio.QueueFull:
                pass  # cliente lento: descartamos este tick

        await asyncio.sleep(EMIT_INTERVAL)


# ===========================================================================
# Ciclo de vida de la aplicación
# ===========================================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Prioridad de fuentes: CSV (explícito) > serial (Pi real) > simulador.
    csv_path = _abrir_csv()
    ser = None if csv_path else _abrir_serial()

    if csv_path:
        threading.Thread(target=_hilo_csv, args=(csv_path,), daemon=True).start()
        modo_sim = False
    elif ser:
        # Hilo daemon: muere cuando el proceso principal termina
        threading.Thread(target=_hilo_serial, args=(ser,), daemon=True).start()
        modo_sim = False
    else:
        modo_sim = True

    tarea = asyncio.create_task(_tarea_emisor(modo_sim))
    yield
    tarea.cancel()
    try:
        await tarea
    except asyncio.CancelledError:
        pass


# ===========================================================================
# App
# ===========================================================================

app = FastAPI(title="Fructi-Monitor", version="1.0.0", lifespan=lifespan)

# CORS: en desarrollo el frontend corre en Vite (:5173) y el backend en :8000,
# así que las peticiones fetch a /api/* son cross-origin. Es una herramienta de
# LAN/Tailscale, no un servicio público, por eso se permite cualquier origen.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    """Endpoint de salud: útil para monitorear con curl o Tailscale."""
    return {"status": "ok", "lectura": _get_lectura()}


@app.get("/api/rele/estado")
async def rele_estado():
    """Estado manual actual de cada relé: 'auto' | 'on' | 'off'."""
    with _lock_reles:
        return dict(estado_reles)


@app.post("/api/rele/{rele}")
async def rele_control(rele: str, valor: str):
    """
    Controla un relé manualmente. rele = hum | vent ; valor = on | off | auto.
    Ej: POST /api/rele/hum?valor=on
    Escribe el comando en el buzón que el logger reenvía al Arduino.
    """
    if rele not in ("hum", "vent"):
        raise HTTPException(status_code=404, detail=f"Relé desconocido: {rele}")
    cmd = _enviar_comando(rele, valor.lower())
    with _lock_reles:
        estado = dict(estado_reles)
    return {"ok": True, "comando": cmd, "estado": estado}


# ===========================================================================
# Wolfram Alpha — análisis simbólico de los campos vectoriales y las EDO
# de primer orden del proyecto. El AppID vive solo en el backend.
# ===========================================================================

@app.get("/api/wolfram/estado")
async def wolfram_estado():
    """Indica si hay AppID configurado (el frontend oculta el panel si no)."""
    return {"configurado": wolfram.esta_configurado()}


@app.get("/api/wolfram/catalogo")
async def wolfram_catalogo():
    """Campos y EDO disponibles (metadatos, sin consumir cuota de Wolfram)."""
    return wolfram.catalogo()


@app.get("/api/wolfram/campo")
async def wolfram_campo(id: str, op: str):
    """
    Analiza un campo del catálogo: op = grad | div | curl | plot.
    Ej: /api/wolfram/campo?id=rotacional&op=curl
    """
    try:
        return await wolfram.analizar_campo(id, op)
    except wolfram.WolframNoConfigurado as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except wolfram.WolframError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.get("/api/wolfram/edo")
async def wolfram_edo(id: str):
    """
    Resuelve una EDO de primer orden del catálogo.
    Ej: /api/wolfram/edo?id=temp-on
    """
    try:
        return await wolfram.resolver_edo(id)
    except wolfram.WolframNoConfigurado as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except wolfram.WolframError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.get("/api/wolfram/consulta")
async def wolfram_consulta(input: str):
    """
    Consulta libre a Wolfram (para análisis ad-hoc desde la UI o curl).
    Ej: /api/wolfram/consulta?input=curl+of+(-y,+x)
    """
    try:
        return await wolfram.consultar(input)
    except wolfram.WolframNoConfigurado as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except wolfram.WolframError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    """
    Acepta conexiones WebSocket.
    Emite {'temperature': float, 'humidity': float} cada EMIT_INTERVAL s.
    """
    await ws.accept()
    cola: asyncio.Queue[str] = asyncio.Queue(maxsize=10)

    with _lock_colas:
        colas_clientes.append(cola)

    async def _sender():
        # Enviar la última lectura conocida al conectar (reduce el tiempo de espera inicial)
        await ws.send_text(json.dumps(_get_lectura()))
        while True:
            payload = await cola.get()
            await ws.send_text(payload)

    async def _receiver():
        # Esperar mensajes del cliente (no esperados, pero detecta el cierre de conexión)
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                break

    sender_task   = asyncio.create_task(_sender())
    receiver_task = asyncio.create_task(_receiver())

    try:
        done, pending = await asyncio.wait(
            [sender_task, receiver_task],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()
    except (WebSocketDisconnect, Exception):
        pass
    finally:
        sender_task.cancel()
        receiver_task.cancel()
        with _lock_colas:
            if cola in colas_clientes:
                colas_clientes.remove(cola)


# ===========================================================================
# Archivos estáticos del frontend compilado
# Debe ir DESPUÉS de las rutas para que /ws y /health tengan prioridad.
# ===========================================================================

DIST_DIR = Path(__file__).parent.parent / "dist"

if DIST_DIR.is_dir():
    app.mount("/", StaticFiles(directory=DIST_DIR, html=True), name="static")
    print(f"[static] Sirviendo frontend desde {DIST_DIR}")
else:
    print(f"[static] Carpeta dist/ no encontrada en {DIST_DIR}")
    print("[static] Ejecuta 'npm run build' en la raíz del proyecto para generarla.")
