"""
wolfram.py — Cliente del Wolfram Alpha Full Results API
=======================================================
Resuelve, de forma simbolica, los campos vectoriales y las ecuaciones
diferenciales de PRIMER ORDEN que ya viven en el proyecto:

  * Campos escalares/vectoriales  ->  src/campos/  (divergencia, rotacional,
    gradiente, grafico del campo).
  * EDO de la camara de fructificacion -> src/control.ts (la histeresis y la
    fisica del humidificador SON ecuaciones diferenciales de primer orden).

El AppID NUNCA viaja al navegador: el frontend pega a /api/wolfram/* y es el
backend quien habla con Wolfram. Asi tampoco hay problemas de CORS ni de
secretos expuestos.

Configuracion (variables de entorno, sin credenciales en el codigo):
  WOLFRAM_APP_ID  — AppID gratuito de https://developer.wolframalpha.com/
  WOLFRAM_TIMEOUT — segundos de espera por consulta (default: 20)

Si WOLFRAM_APP_ID no esta definido, los endpoints responden 503 con una
explicacion; el resto del monitor (3D, WebSocket, sensor) sigue funcionando.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

WOLFRAM_BASE = "https://api.wolframalpha.com/v2/query"

# Ajuste del campo "camara-csv" generado por ajustar_campo.py (si existe).
CAMPO_CSV_JSON = Path(__file__).parent / "campo_camara.json"


def _app_id() -> str:
    return os.getenv("WOLFRAM_APP_ID", "").strip()


def _timeout() -> float:
    return float(os.getenv("WOLFRAM_TIMEOUT", "20"))


def esta_configurado() -> bool:
    return bool(_app_id())


class WolframNoConfigurado(Exception):
    """Falta WOLFRAM_APP_ID en el entorno."""


class WolframError(Exception):
    """Wolfram respondio pero sin exito (input no entendido, timeout, etc.)."""


# ===========================================================================
# CATALOGO — las MISMAS ecuaciones que el frontend dibuja a mano.
# Cada entrada conoce como pedirle a Wolfram que la analice. Asi Wolfram
# valida/extiende la matematica del proyecto en lugar de inventar otra.
# ===========================================================================

# Campos: para cada uno guardamos la expresion en sintaxis Wolfram y que
# operaciones tienen sentido (gradiente para escalares; div/rotacional/grafico
# para vectoriales).
CAMPOS: dict[str, dict] = {
    # Los tres flujos de la cámara como campos vectoriales 2D (graficables), cada
    # uno con su nombre físico, su explicación y su EDO derivable.
    "flujo-temp": {
        "tipo": "vectorial",
        "titulo": "Flujo de calor 2D · −∇T(x,y)",
        "expr": "(-(2 + y), -(1 + x))",
        "nombre": "Ley de Fourier (conducción de calor)",
        "explica": "El calor fluye de caliente a frío: es −∇T, menos el gradiente de la "
        "temperatura T=24+2x+y+xy. Divergencia 0 (no nace ni se sume) y rotacional 0 (no gira).",
        "fuente": "campoEscalar.ts · ModeloAjustado",
        "ops": ["plot", "div", "curl"],
        "edo": "newton-temp",
        "esperado": "div = 0;  el flujo apunta hacia menor temperatura",
    },
    "flujo-hum": {
        "tipo": "vectorial",
        "titulo": "Flujo de humedad 2D · −∇HR(x,y)",
        "expr": "(1.5 - 0.5 y, 2 - 0.5 x)",
        "nombre": "Ley de Fick (difusión)",
        "explica": "La humedad fluye de la zona húmeda a la seca: es −∇HR "
        "(HR=90−1.5x−2y+0.5xy). Divergencia 0 y rotacional 0 (no gira).",
        "fuente": "campoEscalar.ts · ModeloHumedadAjustado",
        "ops": ["plot", "div", "curl"],
        "edo": "hum-relax",
        "esperado": "div = 0;  la niebla fluye hacia la zona seca",
    },
    "flujo-aire": {
        "tipo": "vectorial",
        "titulo": "Flujo de aire 2D · ventilación",
        "expr": "(-(y - 1), x - 1)",
        "nombre": "Flujo rotacional (vórtice)",
        "explica": "El aire circula en remolino alrededor del centro de la cámara. "
        "Divergencia 0 (incompresible) y rotacional 2 (gira como un vórtice).",
        "fuente": "circulación impulsada por el ventilador",
        "ops": ["plot", "div", "curl"],
        "edo": "aire-circular",
        "esperado": "div = 0 (incompresible);  rotacional = 2 (giro)",
    },
    "flujo-result": {
        "tipo": "vectorial",
        "titulo": "Flujo resultante 2D · suma de los 3",
        "expr": "(0.5 - 2.5 y, -0.5 x)",
        "nombre": "Flujo neto (suma vectorial)",
        "explica": "Suma de calor + humedad + aire: el movimiento total del aire húmedo en "
        "la cámara. Hereda el giro del aire (rotacional 2) con divergencia 0.",
        "fuente": "flujo-temp + flujo-hum + flujo-aire",
        "ops": ["plot", "div", "curl"],
        "edo": "result-sistema",
        "esperado": "div = 0;  rotacional = 2;  EDO = sistema acoplado (T, HR)",
    },
    # Campo basado en DATOS REALES (no aparece al filtrar por un campo de la
    # escena). expr por defecto; ajustar_campo.py la sobrescribe.
    "camara-csv": {
        "tipo": "vectorial",
        "titulo": "Dinámica medida · F(T,H) del CSV del Pi",
        "expr": "(0.9697 - 0.01796 x - 0.00691 y, 0.4921 - 0.00062 x - 0.00643 y)",
        "nombre": "Campo de datos reales",
        "explica": "Campo (dT/dt, dH/dt) ajustado de las lecturas del Pi en el plano (T,H).",
        "fuente": "datos_fructificadora.csv · ajuste lineal de (dT/dt, dH/dt)",
        "ops": ["div", "curl", "plot"],
        "esperado": "div < 0 (sumidero estable); corre ajustar_campo.py para refrescar",
    },
}


def _refrescar_campo_csv() -> None:
    """
    Si existe campo_camara.json (lo genera ajustar_campo.py), actualiza la
    expresión del campo 'camara-csv' con el último ajuste de los datos reales.
    Silencioso si el archivo falta o está corrupto: se mantiene el default.
    """
    try:
        datos = json.loads(CAMPO_CSV_JSON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    campo = CAMPOS.get("camara-csv")
    if not campo or "expr" not in datos:
        return
    campo["expr"] = datos["expr"]
    eq = datos.get("equilibrio")
    cola = (
        f", equilibrio≈({eq[0]}, {eq[1]})"
        if eq
        else " · campo casi nulo (R²≈0): la cámara está en régimen estacionario"
    )
    campo["esperado"] = f"div={datos.get('div')}, rotacional={datos.get('curl')}{cola}"
    campo["fuente"] = (
        f"{datos.get('archivo', 'CSV')} · n={datos.get('n')} pares "
        f"· {datos.get('generado', '')}"
    )

# EDO de primer orden derivables de los campos. Por ahora SOLO la de temperatura
# (enfriamiento de Newton); humedad y aire quedan para después. Cada campo del
# catalogo apunta a su EDO con la clave "edo" (ver flujo-temp -> newton-temp).
EDOS: dict[str, dict] = {
    "newton-temp": {
        "titulo": "Enfriamiento de Newton",
        "ecuacion": "T'(t) = 0.25 (19 - T(t))",
        "inicial": "T(0) = 18",
        "fuente": "control.ts · simulatePhysics",
        "nota": "EDO lineal de 1er orden (separable). La temperatura tiende al ambiente: "
        "T(t)=19−e^(−0.25t) → 19 °C.",
    },
    "hum-relax": {
        "titulo": "Relajación de humedad al setpoint",
        "ecuacion": "H'(t) = 0.3 (88 - H(t))",
        "inicial": "H(0) = 80",
        "fuente": "control de histéresis del humidificador",
        "nota": "Misma forma que Newton pero para HR: relajación exponencial al setpoint. "
        "H(t)=88−8e^(−0.3t) → 88 %.",
    },
    "aire-circular": {
        "titulo": "Trayectoria circular del aire (vórtice)",
        "ecuacion": "x'(t) = -(y(t) - 1), y'(t) = x(t) - 1",
        "inicial": "x(0) = 2, y(0) = 1",
        "fuente": "líneas de flujo del campo de aire",
        "nota": "Sistema que da un oscilador armónico: las partículas describen círculos, "
        "x=1+cos t, y=1+sin t.",
    },
    "result-sistema": {
        "titulo": "Sistema acoplado (T, HR)",
        "ecuacion": "T'(t) = 0.25 (19 - T(t)), H'(t) = 0.3 (88 - H(t))",
        "inicial": "T(0) = 18, H(0) = 80",
        "fuente": "Newton (T) + relajación de HR",
        "nota": "Sistema de EDOs lineales de 1er orden: T y HR relajan a su equilibrio "
        "(19 °C, 88 %).",
    },
}


def catalogo() -> dict:
    """Metadatos (sin llamar a Wolfram) para que el frontend arme los botones."""
    _refrescar_campo_csv()
    return {"campos": CAMPOS, "edos": EDOS, "configurado": esta_configurado()}


# ===========================================================================
# CONSTRUCCION DE CONSULTAS
# ===========================================================================

def _query_campo(campo: dict, op: str) -> str:
    expr = campo["expr"]
    if op == "grad":
        return f"gradient of {expr}"
    if op == "div":
        return f"divergence of {expr}"
    if op == "curl":
        return f"curl of {expr}"
    if op == "plot":
        if campo["tipo"] == "vectorial":
            return f"vector field plot {expr}"
        return f"plot {expr}"
    raise WolframError(f"Operacion no soportada: {op!r}")


def _query_edo(edo: dict) -> str:
    return f"solve {edo['ecuacion']}, {edo['inicial']}"


# ===========================================================================
# LLAMADA AL API
# ===========================================================================

async def consultar(entrada: str) -> dict:
    """
    Manda `entrada` al Full Results API y devuelve los pods simplificados:
    cada pod trae su titulo, el texto plano y la URL de la imagen renderizada.
    """
    app_id = _app_id()
    if not app_id:
        raise WolframNoConfigurado(
            "Falta WOLFRAM_APP_ID. Consigue un AppID gratis en "
            "https://developer.wolframalpha.com/ y exportalo antes de arrancar."
        )

    import httpx  # import local: si no esta instalado, no rompe el arranque

    params = {
        "appid": app_id,
        "input": entrada,
        "output": "json",
        "format": "plaintext,image",
    }
    try:
        async with httpx.AsyncClient(timeout=_timeout()) as cliente:
            resp = await cliente.get(WOLFRAM_BASE, params=params)
            resp.raise_for_status()
            data = resp.json()
    except httpx.HTTPError as exc:
        raise WolframError(f"Error de red hablando con Wolfram: {exc}") from exc

    qr = data.get("queryresult", {})
    if not qr.get("success"):
        motivos = qr.get("error") or qr.get("didyoumeans") or "input no entendido"
        raise WolframError(f"Wolfram no resolvio la consulta: {motivos}")

    return {"input": entrada, "pods": _simplificar_pods(qr)}


def _simplificar_pods(qr: dict) -> list[dict]:
    pods = []
    for pod in qr.get("pods", []):
        subpods = []
        for sp in pod.get("subpods", []):
            subpods.append(
                {
                    "plaintext": sp.get("plaintext", ""),
                    "img": (sp.get("img") or {}).get("src", ""),
                }
            )
        pods.append(
            {
                "title": pod.get("title", ""),
                "id": pod.get("id", ""),
                "subpods": subpods,
            }
        )
    return pods


# ===========================================================================
# FACHADAS DE ALTO NIVEL (las usa main.py)
# ===========================================================================

async def analizar_campo(campo_id: str, op: str) -> dict:
    if campo_id == "camara-csv":
        _refrescar_campo_csv()  # usar siempre el último ajuste de los datos
    campo = CAMPOS.get(campo_id)
    if campo is None:
        raise WolframError(f"Campo desconocido: {campo_id!r}")
    if op not in campo["ops"]:
        raise WolframError(
            f"'{op}' no aplica a {campo_id!r}; validas: {', '.join(campo['ops'])}"
        )
    resultado = await consultar(_query_campo(campo, op))
    resultado["meta"] = {**campo, "op": op}
    return resultado


async def resolver_edo(edo_id: str) -> dict:
    edo = EDOS.get(edo_id)
    if edo is None:
        raise WolframError(f"EDO desconocida: {edo_id!r}")
    resultado = await consultar(_query_edo(edo))
    resultado["meta"] = edo
    return resultado
