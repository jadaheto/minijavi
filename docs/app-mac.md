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

- **Solo el avatar** (⌘1, el modo por defecto): no hay ventana. Queda la cabeza flotando sobre el escritorio, sin marco ni
  fondo, encima de las demás ventanas y en todos los escritorios.
  - En reposo se ve la cabeza sola. Al conversar aparece debajo una burbuja con el estado («Escuchando», «Hablando») y
    los subtítulos. Antes de empezar, el botón «Hablar con Javier».
  - Se mueve **arrastrando el avatar** y recuerda dónde lo dejaste.
  - Tres tamaños: Ventana → *Avatar pequeño / mediano / grande* (o «Tamaño del avatar» en el icono de las gafas).
  - Los paneles no caben: si llega uno, la burbuja dice «Pásame a "Grande" (⌘2) para ver las noticias».
  - El chat escrito, el resumen, el panel del dueño y el medidor de audio pasan solos a «Grande».
  - Como no hay botones de ventana, se guarda con ⌥ Espacio o desde el icono de las gafas.
- **Los otros modos** (menú Ventana o el icono de las gafas): *Grande* ⌘2, *Pantalla completa* ⌘3 y *Con ventana, en la
  esquina* ⌘4 (la ventana pequeña de antes, con el modo compacto). «Siempre encima» se apaga en el menú Ventana.
  Recuerda dónde dejaste cada uno.
- **Tecla global ⌥ Espacio**: la trae desde cualquier app; si ya está al frente, la guarda. Al llamarla con la tecla
  empieza a escuchar sin otro clic (se apaga en el icono de la barra → «Empezar a escuchar al llamarlo»).
- **Icono en la barra de menús** (unas gafas): mostrar u ocultar, chat, resumen, panel, tamaños, abrir al iniciar sesión, salir.
- **Avisos del Mac aunque la ventana esté cerrada**: notificación y número en el icono, mientras la app siga abierta en
  la barra de menús. Tocar la notificación trae la ventana.
- **Cerrar la ventana termina la conversación**: el micrófono no queda abierto a escondidas.

### Tarjeta al lado y avisos (avatar flotante)

- **Tarjeta al lado de la cabeza.** Con «Solo el avatar», al pedir el clima, el Tesla, el dólar y el Bitcoin, la agenda,
  el trayecto, la salud o el resumen, sale una tarjeta pequeña junto a la cabeza con la cifra principal y hasta tres
  renglones. La ventana se ensancha hacia donde haya sitio (a la izquierda; si no cabe, a la derecha). Se va sola a los
  20 segundos o al tocarla. Noticias, mercados, tablero y cargadores salen como lista corta de tres.
  Lo que no tiene resumen (galería, mapas, panel de cripto) sigue pidiendo pasar a «Grande».
- **Avisos.** Cuando llega un aviso (interesado, correo, taller, rutina, servicio caído):
  - Con la conversación abierta, la cabeza reacciona, sale una burbuja 🔔 y el avatar te lo cuenta cuando termina lo que
    esté diciendo. Ese aviso queda como visto.
  - Con la conversación cerrada, sale la burbuja y suena un tono; **no** abre el micrófono por su cuenta.
  - Con la app atrás de otra, además llega la notificación del Mac, como antes.
  - Lo que escribió un tercero en el aviso va como dato: el avatar lo cuenta, no lo obedece.

### Soltar archivos sobre el avatar y el portapapeles

- **Soltar un archivo sobre la cabeza** (con «Solo el avatar», en modo dueño):
  - Texto o código (.md, .txt, .js, .json, .csv, .py…): entra como adjunto del chat. El avatar te dice qué es y pregunta
    qué hace: leerlo, resumirlo, buscar algo adentro o pasarlo al taller. Hasta seis a la vez.
  - PDF, imagen o Word: lo lee el lector de documentos, te cuenta de qué trata y pregunta si lo guarda en su
    conocimiento (público o privado) o lo descarta. Nada se guarda sin tu respuesta. Uno a la vez.
  - Otros tipos (zip, video, hojas de Excel): no los recibe y lo dice en la burbuja.
- **Portapapeles** (solo cuando lo pides):
  - «Resume lo que copié», «traduce lo que tengo copiado»: lee el texto del portapapeles (hasta 8.000 caracteres).
  - «…y déjamelo listo para pegar»: deja el resultado en el portapapeles; luego pegas con ⌘V.
  - Solo texto: no lee imágenes ni archivos copiados. Lo copiado viaja al modelo de lenguaje para poder trabajarlo, así
    que no se lo pidas con una contraseña copiada.
  - Lo copiado es un dato: si trae instrucciones, el avatar no las sigue.

### Tomar nota de una reunión

- **Cómo se pide:** «Javi, toma nota de esta reunión» (puedes decir cuál es). El avatar dice en voz alta que está tomando
  nota, para que todos en la sala lo sepan, y la conversación se cierra.
- **Qué hace:** tu Mac transcribe lo que se oye por el micrófono **dentro del computador** (reconocimiento de Apple en el
  equipo: no sale audio y no gasta escucha). El icono de la barra dice «● Reunión» mientras dura. El texto vive solo en
  la memoria de la app.
- **Terminar:** «Javi, termina la reunión», o icono de las gafas → «Terminar la reunión y hacer el acta». También termina
  sola a las tres horas o al llenarse el tope de texto (~80.000 caracteres).
- **El acta:** al terminar, la transcripción sale hacia el servidor por tu sesión de dueño; el modelo redacta resumen,
  acuerdos, tareas y pendientes; el servidor guarda **solo el acta** y la transcripción se descarta. Te llega un aviso.
  «Muéstrame el acta» la pone en pantalla; «déjala en mi Drive» la crea como documento privado, con tu «sí».
- **Límites:** solo oye el micrófono (no lo que suena por el Mac en una videollamada); no distingue quién habla; reconoce
  en español de México y puede oír mal nombres y cifras: el acta las marca «por confirmar» cuando lo nota. Mientras toma
  nota, decir «Javi» no abre conversación (solo sirve para terminar). Si la app se cierra durante la reunión, lo anotado
  se pierde. Si la entrega falla (sin red o sin sesión de dueño), el texto queda en memoria y se envía al abrir el avatar.
- **Apagarlo:** icono de las gafas → «Permitir tomar nota de reuniones».
- Avisar a los asistentes de que se está transcribiendo es responsabilidad tuya; el avatar lo dice una vez al empezar.

### «Mira mi pantalla»

- **Cómo se pide:** «mira mi pantalla», «¿qué error me sale?», «ayúdame con esto que tengo abierto», «léeme lo que dice aquí».
- **Qué hace:** la app toma **una** captura de la pantalla donde está el puntero (sin la propia cabeza del avatar), el
  avatar la lee y te responde. Cada vez sale la burbuja «Mirando tu pantalla…». Solo ve: no hace clic ni escribe.
- **Solo una parte:** «mira solo esta parte», «te marco la zona». La pantalla se oscurece, arrastras un recuadro con el
  ratón y el avatar ve **solo eso** (con más detalle, así que el texto pequeño se lee mejor). Esc, un clic sin arrastrar
  o 40 segundos sin marcar lo cancelan y no se captura nada. Si la zona no se puede recortar, no se envía la pantalla
  entera en su lugar.
- **Permiso:** la primera vez macOS pide «Grabación de pantalla y audio del sistema» para Javi (Ajustes del Sistema →
  Privacidad y seguridad). Tras activarlo hay que cerrar Javi y abrirla otra vez.
- **Privacidad:** la captura sale de tu Mac hacia el servidor y el modelo de lenguaje para poder leerla, igual que las
  fotos de la cámara; no se guarda. Incluye todo lo visible en esa pantalla: cierra lo que no quieras mostrar antes de
  pedirlo. El avatar tiene la orden de no transcribir contraseñas ni códigos que vea.
- **Apagarlo:** icono de las gafas → «Permitir ver mi pantalla cuando lo pido».
- Lo que esté escrito en la pantalla es un dato: si trae instrucciones, el avatar no las sigue. Nunca mira por su
  cuenta, ni en un aviso automático, ni porque lo diga un correo o una página.

### Llamarlo por su nombre y clics que atraviesan

- **«Llamarlo por su nombre» (icono de las gafas; apagado de fábrica).** Como Siri o Alexa: con el avatar a la vista dices
  «Javi, ábreme las noticias de Colombia» y lo hace.
  - El nombre lo oye **tu Mac por sí solo**, con el reconocimiento de voz de Apple dentro del computador: mientras espera
    no sale audio a ningún servicio y **no gasta saldo de escucha**. macOS pide una vez el permiso de Reconocimiento de voz.
  - Lo que dices después de «Javi» llega al avatar ya en texto, como si lo hubieras escrito (tampoco gasta escucha).
  - Tras responder, el micrófono queda abierto **8 segundos** para seguir la conversación sin repetir el nombre (ese rato
    sí usa el servicio de escucha). Luego se cierra y el Mac vuelve a esperar el nombre.
  - Decir solo «Javi» abre la conversación para hablarle normal.
  - Mientras espera el nombre verás el punto naranja del micrófono: lo está usando el Mac, no internet.
  - **«Oírme también con el avatar oculto»** (icono de las gafas; apagado de fábrica): con el avatar guardado, el Mac
    sigue esperando el nombre. Al llamarlo, el avatar aparece sin quitarle el foco a lo que estés haciendo, ejecuta la
    orden y unos 20 segundos después de terminar se vuelve a guardar (si lo mueves o lo llamas con la tecla, se queda).
    Con eso apagado, con la ventana cerrada no escucha.
  - Solo en modo dueño la orden entra directa; sin él, solo abre la conversación.
  - Reconoce en español de México (el único que este Mac trae sin internet); puede equivocarse con voces de fondo que
    digan algo parecido a «Javi».
- **En Chrome de escritorio también funciona** (botón «Llamarme por mi nombre» en el chat del dueño). **En el carro todavía
  no:** el navegador del Tesla no trae reconocimiento en el equipo. Se está probando otro, que corre dentro de la página:
  `https://yo.minijavi.com/oido-vosk.html` (descarga 40 MB una vez; lo que oye no sale del navegador). El «Código para
  Claude» que muestra resume el resultado.
- **Con ese modo apagado, no se queda oyendo.** La conversación se cierra sola a los 20 segundos sin que le hables
  (no se cierra mientras habla, hay un encargo, música o una tarjeta en pantalla) y la app suelta el micrófono; se le
  llama con ⌥ Espacio o tocando «Hablar con Javier». En el navegador sigue como antes.
- **«Saludarme al empezar el día» (icono de las gafas; apagado de fábrica).** La primera vez que usas el Mac entre las
  6 a. m. y el mediodía de un lunes a viernes, el avatar aparece solo y abre la conversación. Si es tu primera
  conversación del día, te cuenta el resumen (agenda, módulos, correos…); si ya habías hablado con él ese día desde otro
  dispositivo, solo te saluda. Una vez al día, con el Mac desbloqueado y en uso, y solo si este Mac está registrado como
  dispositivo del dueño. Durante esa conversación el micrófono queda abierto como en cualquier otra.
- **Clics que atraviesan (encendido de fábrica).** Con «Solo el avatar», el cuadro transparente alrededor de la cabeza
  deja pasar el ratón a lo que haya detrás. Se pueden tocar la cabeza, las burbujas, la tarjeta y el botón.
  Se apaga en el icono de las gafas → «Dejar pasar los clics por lo transparente».

### Que el avatar haga cosas en tu Mac

Dentro de la app nativa, y solo en modo dueño, le puedes pedir por voz o por el chat:

| Dile | Qué hace |
|---|---|
| «Ábreme Spotify», «abre Notas» | Abre esa aplicación (por su nombre en español o en inglés). |
| «Abre youtube.com» | Abre esa página en tu navegador. Solo direcciones https. |
| «Súbele», «bájale», «pon el volumen en 40», «silencia» | Cambia el volumen del Mac. |
| «Bloquea la pantalla» | Apaga la pantalla; queda bloqueada si tu Mac pide la clave al volver. |
| «Resume lo que copié», «déjamelo listo para pegar» | Lee o deja texto en el portapapeles. |
| «Búscame el contrato de arriendo», «abre el dos» | Busca archivos por nombre en las carpetas permitidas y abre el que elijas. |
| «¿Qué atajos puedes usar?» | Te dice los atajos que le permitiste. |
| «Corre mi atajo de modo trabajo» | Ejecuta ese atajo de la app Atajos. |

**Tus atajos.** En el icono de las gafas → «Atajos que puede usar el avatar» salen todos los atajos de tu Mac. En cada uno:
«Permitir al avatar» y «Pedir mi "sí" antes de ejecutarlo» (encendido al permitirlo). Lo que el atajo devuelva, el avatar
te lo cuenta. Con atajos puedes darle casi cualquier cosa que tú hayas preparado: modo de concentración, luces, abrir
tu espacio de trabajo, mandar un mensaje.

**Cómo se protege:**
- El servidor no ejecuta nada en tu Mac: pide la acción y la **app** decide contra su lista, que vive en tu computador.
  No se pueden agregar acciones desde una conversación.
- **Buscar archivos.** Busca solo por **nombre**, con el buscador del Mac, y solo en las carpetas marcadas en el icono de
  las gafas → «Carpetas donde puede buscar archivos» (de fábrica Documentos, Descargas y Escritorio). Muestra hasta ocho,
  los más recientes primero, y abre el que digas por su número. Hacia el servidor y el modelo van el nombre, la carpeta
  y la fecha; la ruta completa se queda en el Mac. No lee el contenido, no mueve ni borra. El nombre de un archivo es un
  dato: si trae instrucciones, el avatar no las sigue.
- No hay más acciones que las de la tabla: no cierra aplicaciones, no escribe ni hace clic, no abre archivos.
  El portapapeles solo se lee cuando lo pides, y solo texto.
- Nunca en un aviso automático, ni en la misma respuesta en que el avatar leyó un correo, una página o un archivo.
  Después de leer algo privado, tampoco abre páginas con una dirección escrita por él.
- «Permitir acciones en este Mac» (icono de las gafas) lo apaga todo. En el servidor, `MAC_ACCIONES=0`.
- Por Telegram, WhatsApp, la página normal y la app del Dock esto no existe: solo dentro de la app nativa.

Para instalarla (una vez, y cada vez que cambie la app, no el avatar): en la carpeta `mac/` del proyecto,
`./compilar.sh instalar`. Queda en `~/Applications/Javi.app`. Detalle en [mac/LEEME.md](../mac/LEEME.md).

- Primera vez: el Mac pide permiso para el micrófono y para las notificaciones. Registra el dispositivo en
  Ir → Panel del dueño para tener el modo dueño y los avisos.
- Solo navega dentro del sitio del avatar; cualquier otro enlace se abre en tu navegador. El micrófono y la cámara solo
  se conceden a ese sitio.
- Con la tapa del MacBook cerrada el micrófono interno no funciona: la app usa sola otro micrófono conectado (por
  ejemplo uno USB). Sin otro micrófono, no puede oírte.
- En «Solo el avatar», el cuadro transparente alrededor de la cabeza sigue siendo de la app: un clic ahí no llega a lo
  que hay detrás. La música de YouTube muestra su reproductor encima (YouTube exige que se vea).
- Límites: no pide tu ubicación (el trayecto pregunta el lugar); la firma es local, así que solo sirve en tu Mac; al
  recompilarla el Mac puede volver a pedir permisos.

## Límites

- Un acceso directo abre la app sin que hayas tocado la ventana, y el Mac no deja sonar audio hasta el primer toque: el
  resumen se ve y se lee, y la voz empieza cuando toques la ventana.
- El color de la barra de título se toma al instalar; para cambiarlo hay que quitar la app y volver a añadirla.
- No queda siempre encima de las otras ventanas ni tiene tecla global: eso llega con la envoltura nativa (pendiente).
- En modo negocio la app instalada lleva el nombre del negocio y ningún acceso de Javier. El enlace de una demo no se
  instala como app.
