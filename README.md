# Indicadores macro Chile

Aplicación web con la UF, el dólar observado, la UTM, el IPSA, el IPC y la inflación de Chile.
Los datos vienen de la API oficial del Banco Central y se actualizan solos todos los días.

## Cómo funciona

```
Banco Central ──▶ GitHub Actions (9:17, hora de Chile) ──▶ datos en este repositorio ──▶ sitio web
```

| Carpeta | Contenido |
|---|---|
| `sitio/` | La aplicación (HTML, CSS y JavaScript). Es lo único que se publica |
| `sitio/datos/` | Datos: `macro.json` (lo lee la aplicación), `diario.csv` y `mensual.csv` (para descargar), `series.json` (historial) |
| `scripts/actualizar.py` | Descarga, valida y guarda los datos. Solo usa Python, sin dependencias |
| `tests/` | Pruebas automáticas del actualizador |
| `.github/workflows/tablero.yml` | Prueba, actualiza y publica |

## Puesta en marcha

1. **Settings → Secrets and variables → Actions → New repository secret**. Nombre: `BCCH_TOKEN`. Valor: tu token del Banco Central.
2. **Actions → Actualizar y publicar tablero → Run workflow**. Desde ahí los datos se actualizan solos cada día.

Con esto funciona en un repositorio privado. Para publicar el sitio hay dos caminos:

- **Cloudflare Pages** (gratis con repositorio privado): conecta el repositorio y usa `sitio` como directorio de salida, sin comando de compilación.
- **GitHub Pages** (requiere repositorio público o plan GitHub Pro): **Settings → Pages → Source: GitHub Actions**, y crea la variable `PUBLICAR_EN_PAGES` con valor `si` en **Settings → Secrets and variables → Actions → Variables**.

En ambos casos el sitio publicado es visible para quien tenga el link, aunque el código sea privado.

El token nunca va en un archivo: solo en el secreto `BCCH_TOKEN`.

## Mantenimiento

- **Actualizar ahora:** Actions → Actualizar y publicar tablero → Run workflow.
- **Si falla:** GitHub envía un correo y el sitio sigue mostrando los últimos datos buenos. Si pasan 3 días, el tablero muestra un aviso.
- **Token:** dura un año. Extiéndelo en la BDE (Mi Cuenta → Apikey Token) o reemplaza el secreto.
- **Cambiar la hora:** edita `cron` en `.github/workflows/tablero.yml`.
- **Volver atrás:** cada cambio de datos y de diseño queda en el historial de commits.

## Probar en tu computador

```bash
python3 -m unittest discover -s tests
python3 -m http.server 8000 --directory sitio
```

Luego abre http://localhost:8000

## Créditos

Datos: Base de Datos Estadísticos del Banco Central de Chile. Gráficos: [Chart.js](https://www.chartjs.org/) 4.4.1 (licencia MIT), incluido en `sitio/vendor/`.
