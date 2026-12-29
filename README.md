# Enfocador

Apilado de foco (*focus stacking*) en el navegador, para teléfono y PC.
Se abre en https://juangithub123.github.io/enfocador/ y se puede instalar desde el menú de Chrome.

Las fotos se procesan en el dispositivo: no se suben a ningún lado.

## Qué hace

- **Fotos**: alinea la serie (desplazamiento, giro y cambio de escala), empareja el brillo y recorta los bordes.
- **Apilar**: tres métodos. *Superficies* (mapa de profundidad), *Detalle* (pirámide) y *Automático*, que combina los dos.
- **Foco**: deja en foco una o dos distancias, invierte la zona o pinta el foco a mano, con el desenfoque real de las fotos.
- **Retoque**: pincel para copiar desde una foto puntual o desde otro método.
- **Guardar**: JPG o PNG hasta el tamaño original, mapa de profundidad PNG de 16 bits y video en loop del foco recorriendo la escena.

Acepta JPG, PNG y WebP, hasta 64 fotos por serie. Con la app instalada en Android, también recibe fotos desde **Compartir** en la galería.

## Archivos

| Archivo | Qué tiene |
|---|---|
| `js/motor.js` | Motor de apilado en WebGL2 |
| `js/alinear.js` | Alineación entre fotos (worker) |
| `js/app.js` | Interfaz, vista previa, pinceles y exportación |
| `js/png16.js` | PNG de 16 bits |
| `sw.js` | Uso sin conexión y recepción de fotos compartidas |
| `demo/` | Serie de ejemplo, generada por computadora |

No tiene dependencias ni paso de compilación. Para probar en la PC: `python -m http.server` en esta carpeta.
Al cambiar archivos conviene subir el número de versión en la primera línea de `sw.js`.

Tipografía: Barlow Semi Condensed (licencia OFL, en `fonts/OFL.txt`).
