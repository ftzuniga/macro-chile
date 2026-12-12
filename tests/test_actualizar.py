import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import actualizar as a  # noqa: E402

AHORA = datetime(2024, 2, 2, 9, 17, tzinfo=a.TZ)
MESES = [f"{y}-{m:02d}-01" for y in (2022, 2023) for m in range(1, 13)] + ["2024-01-01"]


def api_falsa(cambios=None):
    base = {
        a.DIARIAS["uf"]: {"2024-02-01": 36700.0, "2024-02-02": 36710.0},
        a.DIARIAS["dolar"]: {"2024-02-01": 930.0, "2024-02-02": 939.3},
        a.MENSUALES["utm"]: {m: 64000.0 for m in MESES},
        a.MENSUALES["ipsa"]: {m: 6000.123456 for m in MESES},
        a.MENSUALES["ipc_indice"]: {m: 100 + i for i, m in enumerate(MESES)},
        a.MENSUALES["ipc_var"]: {m: 0.5 for m in MESES},
        **(cambios or {}),
    }
    return lambda codigo, desde, hasta, token: base[codigo]


class Pruebas(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def correr(self, cambios=None):
        return a.actualizar("secreto", self.dir, AHORA, api_falsa(cambios))

    def test_calcula_inflacion(self):
        _, mensual = self.correr()
        ene = mensual[-1]
        self.assertEqual(ene[0], "2024-01")
        self.assertEqual(ene[5], round((124 / 112 - 1) * 100, 2))  # vs. enero 2023
        self.assertEqual(ene[6], round((124 / 123 - 1) * 100, 2))  # vs. diciembre 2023
        self.assertEqual(ene[2], 6000.12)

    def test_respuesta_parcial_no_borra_historial(self):
        self.correr()
        diario, _ = self.correr({a.DIARIAS["dolar"]: {"2024-02-02": 940.0}})
        self.assertEqual([f[2] for f in diario], [930.0, 940.0])

    def test_valor_inverosimil_conserva_archivos(self):
        self.correr()
        antes = (self.dir / "macro.json").read_text()
        with self.assertRaises(a.ErrorDatos):
            self.correr({a.DIARIAS["dolar"]: {"2024-02-02": 9.4}})
        self.assertEqual((self.dir / "macro.json").read_text(), antes)

    def test_serie_vacia_falla(self):
        with self.assertRaises(a.ErrorDatos):
            self.correr({a.DIARIAS["uf"]: {}})

    def test_json_publicado_es_valido(self):
        self.correr()
        d = json.loads((self.dir / "macro.json").read_text())
        self.assertEqual(len(d["diario"][0]), len(d["columnas_diario"]))
        self.assertEqual(len(d["mensual"][0]), len(d["columnas_mensual"]))

    def test_lee_formato_de_la_api(self):
        cuerpo = json.dumps({"Codigo": 0, "Series": {"Obs": [
            {"indexDateString": "01-02-2024", "value": "930.5", "statusCode": "OK"},
            {"indexDateString": "03-02-2024", "value": "NaN", "statusCode": "ND"}]}})
        self.assertEqual(a.leer_respuesta(cuerpo, "X"), {"2024-02-01": 930.5})

    def test_acepta_utf8_y_latin1(self):
        texto = '{"Descripcion": "Dólar observado"}'
        for codificacion in ("utf-8", "utf-8-sig", "latin-1"):
            self.assertEqual(a.decodificar(texto.encode(codificacion)), texto)

    def test_token_invalido_da_mensaje_claro(self):
        with self.assertRaisesRegex(a.ErrorDatos, "token"):
            a.leer_respuesta("<html>error</html>", "X")


if __name__ == "__main__":
    unittest.main()
