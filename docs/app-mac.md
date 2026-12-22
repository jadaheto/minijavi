# El avatar como app de Mac

El avatar se puede instalar en el Mac como una app con su icono en el Dock. Sigue siendo la página de siempre: todo
corre en el servidor y cada despliegue ya es la versión nueva.

## Instalarla

1. Abre `https://yo.minijavi.com` en **Safari** (macOS Sonoma 14 o posterior).
2. Archivo → **Añadir al Dock**.
3. Abre la app «Javi», tócala una vez y háblale. La primera vez el Mac pide permiso para el micrófono (y la cámara si
   la enciendes).

Si ya la tenías instalada de antes, quítala (arrástrala a la papelera desde `~/Applications`) y vuelve a añadirla para
que tome el nombre, el icono y los accesos nuevos.

## Qué trae

- Nombre «Javi», icono con la cara del avatar y ventana sin la barra del navegador.
- **Accesos directos** (clic derecho en el icono del Dock, o menú Archivo):
  - **Chat escrito**: abre con el cursor en la caja para escribirle.
  - **Resumen del día**: abre y pide el resumen (sale el panel y el texto en el chat).
  - **Panel del dueño**: abre el panel dentro de la misma app.
- Los dos primeros solo actúan en un **dispositivo registrado del dueño**; para cualquier otra persona la app abre como
  la página normal.
- Pantalla completa: el botón verde de la ventana.

## En una esquina: modo compacto

Achica la ventana (hasta unos 520 × 620 puntos) y quedan solo la cara, el estado y los subtítulos; el chat, los botones de
la llamada y los paneles se ocultan. Sigue oyéndote y respondiendo igual. Si llega un panel (noticias, Tesla, salud…)
sale un aviso corto: «Agranda la ventana para ver las noticias». Al agrandar vuelve todo.

- Solo aplica con ratón o trackpad: un teléfono conserva la página completa.
- La ventana no queda encima de las demás: si abres otra app, la tapa.
- El reproductor de YouTube no se oculta (YouTube exige que esté a la vista); el de Spotify sí.
- `?compacto=1` lo fuerza para probar.

## Avisos del Mac

En la app instalada y en modo dueño, los avisos del avatar (interesados, encargos del taller, correo, alertas) llegan
también al Mac **mientras la ventana no está al frente**:

- una **notificación** del sistema con el título y el detalle;
- un **número en el icono del Dock** con los que no has visto; se borra al volver a la ventana.

Para activarlos: en la cabecera del chat, botón **Activar avisos** (el Mac pregunta una sola vez). Si los niegas, se
cambia en Ajustes del Sistema → Notificaciones → Javi.

- Solo con la app **abierta**. Cerrada no llega nada: para eso siguen Telegram y WhatsApp.
- En el horario silencioso (`AVISOS_SILENCIO`) no llegan; salen al terminar.
- No marca nada como visto ni aprueba nada: solo muestra.

## Modo dueño dentro de la app

La app guarda su propia sesión, aparte de Safari. Si no ves «Modo Javier», abre el acceso «Panel del dueño» y registra
el dispositivo una vez ahí.

## App nativa (la que queda en una esquina, siempre encima)

Además de la app del Dock de Safari hay una app nativa pequeña. Muestra la misma página y agrega:

- **Tres tamaños** (menú Ventana o el icono de la barra de menús): *En la esquina* ⌘1, *Grande* ⌘2 y *Pantalla completa* ⌘3.
  En la esquina queda **encima de las demás ventanas** y en todos los escritorios (se apaga en Ventana → «Siempre encima»),
  y usa el modo compacto. Recuerda dónde la dejaste.
- **Tecla global ⌥ Espacio**: la trae desde cualquier app; si ya está al frente, la guarda. Al llamarla con la tecla
  empieza a escuchar sin otro clic (se apaga en el icono de la barra → «Empezar a escuchar al llamarlo»).
- **Icono en la barra de menús** (unas gafas): mostrar u ocultar, chat, resumen, panel, tamaños, abrir al iniciar sesión, salir.
- **Avisos del Mac aunque la ventana esté cerrada**: notificación y número en el icono, mientras la app siga abierta en
  la barra de menús. Tocar la notificación trae la ventana.
- **Cerrar la ventana termina la conversación**: el micrófono no queda abierto a escondidas.

Para instalarla (una vez, y cada vez que cambie la app, no el avatar): en la carpeta `mac/` del proyecto,
`./compilar.sh instalar`. Queda en `~/Applications/Javi.app`. Detalle en [mac/LEEME.md](../mac/LEEME.md).

- Primera vez: el Mac pide permiso para el micrófono y para las notificaciones. Registra el dispositivo en
  Ir → Panel del dueño para tener el modo dueño y los avisos.
- Solo navega dentro del sitio del avatar; cualquier otro enlace se abre en tu navegador. El micrófono y la cámara solo
  se conceden a ese sitio.
- Con la tapa del MacBook cerrada el micrófono interno no funciona: la app usa sola otro micrófono conectado (por
  ejemplo uno USB). Sin otro micrófono, no puede oírte.
- Límites: no pide tu ubicación (el trayecto pregunta el lugar); la firma es local, así que solo sirve en tu Mac; al
  recompilarla el Mac puede volver a pedir permisos.

## Límites

- Un acceso directo abre la app sin que hayas tocado la ventana, y el Mac no deja sonar audio hasta el primer toque: el
  resumen se ve y se lee, y la voz empieza cuando toques la ventana.
- El color de la barra de título se toma al instalar; para cambiarlo hay que quitar la app y volver a añadirla.
- No queda siempre encima de las otras ventanas ni tiene tecla global: eso llega con la envoltura nativa (pendiente).
- En modo negocio la app instalada lleva el nombre del negocio y ningún acceso de Javier. El enlace de una demo no se
  instala como app.
