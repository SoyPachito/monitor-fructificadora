r"""
ajustar_campo.py — Ajusta el campo vectorial de la cámara a partir del CSV
==========================================================================
Toma el registro histórico que el Raspberry va escribiendo
(fecha;hora;temperatura_C;humedad_%) y ajusta por mínimos cuadrados un campo
vectorial lineal sobre el plano de estado (T, H):

    dT/dt = a1 + b1·T + c1·H        (°C por hora)
    dH/dt = a2 + b2·T + c2·H        (%   por hora)

El resultado se guarda en  server/campo_camara.json , que wolfram.py lee para
mantener actualizado el campo "camara-csv" del catálogo. Así el campo refleja
los datos REALES y se refresca cada vez que se vuelve a ejecutar este script.

Uso:
    python ajustar_campo.py                      # usa DATA_CSV o el default
    python ajustar_campo.py F:\datos_fructificadora.csv
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime
from pathlib import Path

CSV_SEP = os.getenv("CSV_SEP", ";")
SALIDA = Path(__file__).parent / "campo_camara.json"


def _leer_csv(path: Path) -> list[tuple[float, float, float]]:
    """Devuelve [(epoch, T, H)] ordenado por tiempo."""
    filas: list[tuple[float, float, float]] = []
    with path.open(encoding="utf-8", errors="ignore") as f:
        for linea in f:
            partes = linea.strip().split(CSV_SEP)
            if len(partes) < 4 or partes[0].startswith("fecha"):
                continue
            try:
                dt = datetime.strptime(f"{partes[0]} {partes[1]}", "%Y-%m-%d %H:%M:%S")
                filas.append((dt.timestamp(), float(partes[2]), float(partes[3])))
            except ValueError:
                continue
    filas.sort()
    return filas


def _derivadas(filas) -> list[tuple[float, float, float, float]]:
    """[(T, H, dT/dt, dH/dt)] por hora entre muestras consecutivas."""
    pts = []
    for (e1, t1, h1), (e2, t2, h2) in zip(filas, filas[1:]):
        dt_h = (e2 - e1) / 3600.0
        if dt_h <= 0:
            continue
        pts.append((t1, h1, (t2 - t1) / dt_h, (h2 - h1) / dt_h))
    return pts


def _solve(A, b):
    """Resuelve un sistema lineal n×n por eliminación de Gauss con pivoteo."""
    n = len(b)
    M = [A[i][:] + [b[i]] for i in range(n)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(M[r][i]))
        M[i], M[p] = M[p], M[i]
        piv = M[i][i]
        M[i] = [v / piv for v in M[i]]
        for r in range(n):
            if r != i:
                f = M[r][i]
                M[r] = [M[r][c] - f * M[i][c] for c in range(n + 1)]
    return [M[i][n] for i in range(n)]


def _regresion(pts, idx):
    """Mínimos cuadrados  y ≈ a + b·T + c·H .  idx=0 -> dT/dt, idx=1 -> dH/dt."""
    AtA = [[0.0] * 3 for _ in range(3)]
    Atb = [0.0] * 3
    ys = []
    for T, H, dT, dH in pts:
        x = [1.0, T, H]
        y = dT if idx == 0 else dH
        ys.append(y)
        for i in range(3):
            Atb[i] += x[i] * y
            for j in range(3):
                AtA[i][j] += x[i] * x[j]
    coef = _solve(AtA, Atb)
    ymean = sum(ys) / len(ys)
    sst = sum((y - ymean) ** 2 for y in ys)
    sse = sum(
        ((dT if idx == 0 else dH) - (coef[0] + coef[1] * T + coef[2] * H)) ** 2
        for T, H, dT, dH in pts
    )
    r2 = 1 - sse / sst if sst > 0 else float("nan")
    return coef, r2


def ajustar(path: Path) -> dict:
    filas = _leer_csv(path)
    pts = _derivadas(filas)
    if len(pts) < 3:
        raise SystemExit(f"Datos insuficientes en {path} ({len(pts)} pares).")

    (a1, b1, c1), r2T = _regresion(pts, 0)
    (a2, b2, c2), r2H = _regresion(pts, 1)

    # Punto de equilibrio: F = 0  ->  resolver el sistema 2×2.
    eq = _solve([[b1, c1], [b2, c2]], [-a1, -a2])

    # El equilibrio solo es fiable si cae DENTRO (con un margen igual al rango)
    # del dominio medido. Con R²~0 el campo es casi plano y el cruce de los dos
    # planos se dispara lejos: en ese caso lo marcamos como no fiable en vez de
    # reportar una coordenada física imposible (p.ej. H = -140 %).
    tmin = min(p[0] for p in pts); tmax = max(p[0] for p in pts)
    hmin = min(p[1] for p in pts); hmax = max(p[1] for p in pts)
    mt = (tmax - tmin) or 1.0
    mh = (hmax - hmin) or 1.0
    eq_fiable = (tmin - mt <= eq[0] <= tmax + mt) and (hmin - mh <= eq[1] <= hmax + mh)

    expr = (
        f"({a1:.4f} {b1:+.5f} x {c1:+.5f} y, "
        f"{a2:.4f} {b2:+.5f} x {c2:+.5f} y)"
    )
    return {
        "expr": expr,
        "div": round(b1 + c2, 5),          # ∂P/∂T + ∂Q/∂H
        "curl": round(b2 - c1, 5),         # ∂Q/∂T − ∂P/∂H (rotacional 2D)
        "equilibrio": [round(eq[0], 2), round(eq[1], 2)] if eq_fiable else None,
        "equilibrio_fiable": eq_fiable,
        "rango_T": [round(tmin, 2), round(tmax, 2)],
        "rango_H": [round(hmin, 2), round(hmax, 2)],
        "r2": [round(r2T, 4), round(r2H, 4)],
        "n": len(pts),
        "archivo": path.name,
        "generado": datetime.now().isoformat(timespec="seconds"),
    }


def main() -> None:
    ruta = sys.argv[1] if len(sys.argv) > 1 else os.getenv(
        "DATA_CSV", str(Path(__file__).resolve().parent.parent / "data" / "datos_fructificadora.csv")
    )
    path = Path(ruta)
    if not path.is_file():
        raise SystemExit(f"No existe el CSV: {path}")

    info = ajustar(path)
    SALIDA.write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Campo ajustado desde {path}  (n={info['n']} pares)")
    print(f"  F(T,H) = {info['expr']}")
    print(f"  divergencia = {info['div']}   rotacional = {info['curl']}")
    if info["equilibrio"]:
        eq = info["equilibrio"]
        print(f"  equilibrio ~ (T={eq[0]}, H={eq[1]})")
    else:
        print("  equilibrio: NO fiable (campo casi nulo, R2~0: regimen estacionario)")
    print(f"  R2 = {info['r2']}  (bajo = la camara esta cerca del equilibrio)")
    print(f"  Guardado en {SALIDA}")


if __name__ == "__main__":
    main()
