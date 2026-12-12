#!/usr/bin/env python3
"""Actualiza los datos del tablero desde la API BDE del Banco Central de Chile.

Uso:  BCCH_TOKEN=... python3 scripts/actualizar.py

Solo usa la biblioteca estándar de Python. Reglas de seguridad de los datos:
  - Los datos nuevos se combinan con el historial: una respuesta parcial nunca borra datos.
  - Si un valor es inverosímil, no se escribe nada y el sitio conserva los datos anteriores.
  - El token se lee del entorno y nunca se imprime.
"""
import csv
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

API = "https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx"
TZ = ZoneInfo("America/Santiago")
INICIO = date(2023, 1, 1)
INICIO_MENSUAL = date(2021, 12, 1)  # permite calcular la inflación a 12 meses desde 2023
DATOS = Path(__file__).resolve().parent.parent / "sitio" / "datos"

DIARIAS = {"uf": "F073.UFF.PRE.Z.D", "dolar": "F073.TCO.PRE.Z.D"}
MENSUALES = {
    "utm": "F073.UTR.PRE.Z.M",
    "ipsa": "F013.IBC.IND.N.7.LAC.CL.CLP.BLO.M",
    "ipc_indice": "F074.IPC.IND.Z.EP23.C.M",
    "ipc_var": "F074.IPC.VAR.Z.EP23.C.M",
}
COL_DIARIO = ["fecha", "uf", "dolar"]
COL_MENSUAL = ["mes", "utm", "ipsa", "ipc_indice", "ipc_var", "inflacion_12m", "inflacion_anio"]

# Variación máxima creíble (%) entre dos datos consecutivos de una serie
SALTO_MAXIMO = {"uf": 2, "dolar": 15, "utm": 5, "ipsa": 50, "ipc_indice": 5}


class ErrorDatos(Exception):
    """Problema con los datos o con la API; el mensaje se puede mostrar."""


# ---------------------------------------------------------------- API

def consultar(codigo, desde, hasta, token, intentos=3, pausa=2):
    """Devuelve {fecha ISO: valor} para una serie."""
    url = API + "?" + urllib.parse.urlencode({
        "token": token, "function": "GetSeries", "timeseries": codigo,
        "firstdate": desde.isoformat(), "lastdate": hasta.isoformat(),
    })
    motivo = ""
    for intento in range(1, intentos + 1):
        try:
            pedido = urllib.request.Request(url, headers={"User-Agent": "tablero-macro-chile"})
            with urllib.request.urlopen(pedido, timeout=60) as r:
                cuerpo = decodificar(r.read())
            return leer_respuesta(cuerpo, codigo)
        except urllib.error.HTTPError as e:
            motivo = f"HTTP {e.code}"
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            motivo = f"sin conexión ({type(e).__name__})"
        if intento < intentos:
            time.sleep(pausa * intento)
    raise ErrorDatos(f"No se pudo consultar {codigo}: {motivo}")


def decodificar(contenido):
    """La API a veces responde en Latin-1 en lugar de UTF-8."""
    try:
        return contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        return contenido.decode("latin-1")


def leer_respuesta(cuerpo, codigo):
    try:
        datos = json.loads(cuerpo)
    except json.JSONDecodeError:
        raise ErrorDatos(f"{codigo}: la API no devolvió JSON. Revisa que el token esté vigente.") from None
    if datos.get("Codigo") != 0:
        raise ErrorDatos(f"{codigo}: la API respondió «{datos.get('Descripcion')}»")
    serie = {}
    for o in (datos.get("Series") or {}).get("Obs") or []:
        try:
            valor = float(o["value"])
        except (TypeError, ValueError):
            continue
        if math.isfinite(valor):
            d, m, a = o["indexDateString"].split("-")
            serie[f"{a}-{m}-{d}"] = valor
    return serie


# ---------------------------------------------------------------- Transformación

def combinar(anterior, nueva):
    """Los datos nuevos mandan; lo que no venga en la respuesta se conserva."""
    return dict(sorted({**anterior, **nueva}.items()))


def validar(nombre, serie):
    if not serie:
        raise ErrorDatos(f"{nombre}: la serie está vacía")
    previo = None
    for fecha, valor in sorted(serie.items()):
        if nombre in SALTO_MAXIMO:
            if valor <= 0:
                raise ErrorDatos(f"{nombre}: valor no válido {valor} en {fecha}")
            if previo and abs(valor / previo - 1) * 100 > SALTO_MAXIMO[nombre]:
                raise ErrorDatos(f"{nombre}: salto inverosímil de {previo} a {valor} en {fecha}")
            previo = valor
        elif abs(valor) > 10:
            raise ErrorDatos(f"{nombre}: variación inverosímil {valor} en {fecha}")


def variacion(actual, base):
    return round((actual / base - 1) * 100, 2) if actual and base else None


def tabla_diaria(series):
    fechas = sorted(set(series["uf"]) | set(series["dolar"]))
    return [[f, series["uf"].get(f), series["dolar"].get(f)] for f in fechas if f >= INICIO.isoformat()]


def tabla_mensual(series):
    meses = sorted(set().union(*series.values()))
    indice = series["ipc_indice"]
    filas = []
    for m in meses:
        if m < INICIO.isoformat()[:7]:
            continue
        anio = int(m[:4])
        ipsa = series["ipsa"].get(m)
        filas.append([
            m, series["utm"].get(m), round(ipsa, 2) if ipsa else None, indice.get(m), series["ipc_var"].get(m),
            variacion(indice.get(m), indice.get(f"{anio - 1}{m[4:]}")),
            variacion(indice.get(m), indice.get(f"{anio - 1}-12")),
        ])
    return filas


# ---------------------------------------------------------------- Archivos

def leer_historial(carpeta):
    ruta = carpeta / "series.json"
    if not ruta.exists():
        return {}
    return json.loads(ruta.read_text(encoding="utf-8"))


def escribir(ruta, texto):
    """Escritura atómica: nunca deja un archivo a medias."""
    temporal = ruta.with_suffix(ruta.suffix + ".tmp")
    temporal.write_text(texto, encoding="utf-8")
    temporal.replace(ruta)


def escribir_csv(ruta, columnas, filas):
    temporal = ruta.with_suffix(".csv.tmp")
    with temporal.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(columnas)
        w.writerows(["" if v is None else v for v in fila] for fila in filas)
    temporal.replace(ruta)


def guardar(series, carpeta, ahora):
    carpeta.mkdir(parents=True, exist_ok=True)
    diario, mensual = tabla_diaria(series), tabla_mensual({k: series[k] for k in MENSUALES})
    filas = lambda t: "[\n" + ",\n".join(json.dumps(f) for f in t) + "\n]"
    # Una fila por línea: los cambios diarios se leen bien en el historial de GitHub
    escribir(carpeta / "macro.json",
             '{"actualizado": ' + json.dumps(ahora.isoformat(timespec="seconds"))
             + ',\n"columnas_diario": ' + json.dumps(COL_DIARIO) + ',\n"diario": ' + filas(diario)
             + ',\n"columnas_mensual": ' + json.dumps(COL_MENSUAL) + ',\n"mensual": ' + filas(mensual) + "}\n")
    escribir(carpeta / "series.json", json.dumps(series, indent=0) + "\n")
    escribir_csv(carpeta / "diario.csv", COL_DIARIO, diario)
    escribir_csv(carpeta / "mensual.csv", COL_MENSUAL, mensual)
    return diario, mensual


def actualizar(token, carpeta=DATOS, ahora=None, consulta=consultar):
    ahora = ahora or datetime.now(TZ)
    hoy = ahora.date()
    historial = leer_historial(carpeta)
    series = {}
    for nombre, codigo in {**DIARIAS, **MENSUALES}.items():
        mensual = nombre in MENSUALES
        nueva = consulta(codigo, INICIO_MENSUAL if mensual else INICIO, hoy, token)
        if not nueva:
            raise ErrorDatos(f"{nombre}: la API no entregó datos")
        if mensual:
            nueva = {f[:7]: v for f, v in nueva.items()}
        series[nombre] = combinar(historial.get(nombre, {}), nueva)
        validar(nombre, series[nombre])
        time.sleep(0.3 if consulta is consultar else 0)  # la API admite 5 consultas por segundo
    return guardar(series, carpeta, ahora)


def main():
    token = os.environ.get("BCCH_TOKEN", "").strip()
    if not token:
        print("ERROR: falta el token. Crea el secreto BCCH_TOKEN en el repositorio.", file=sys.stderr)
        return 1
    try:
        diario, mensual = actualizar(token)
    except ErrorDatos as e:
        print(f"ERROR: {e}. Se conservan los datos anteriores.".replace(token, "***"), file=sys.stderr)
        return 1
    print(f"OK: {len(diario)} días (hasta {diario[-1][0]}) y {len(mensual)} meses (hasta {mensual[-1][0]})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
