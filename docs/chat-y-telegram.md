# Escribirle al avatar: el chat de la página y Telegram

Guía de uso del modo dueño por escrito. Sirve cuando es más fácil escribir o mandar un audio que hablar con el avatar,
y cuando la escucha está caída.

Todo lo de esta guía es **solo para el dueño**: el chat de la página aparece únicamente en un dispositivo registrado, y
el bot de Telegram solo atiende el chat privado configurado en `TELEGRAM_CHAT_ID`.

## 1. El chat de la página

Abre el avatar en un dispositivo registrado. Abajo a la izquierda sale la caja **Chat**.

| Qué haces | Qué pasa |
|---|---|
| Escribes y pulsas Enter | El avatar responde igual que si lo hubieras dicho: mismas herramientas, paneles y confirmaciones |
| Shift + Enter | Salto de línea |
| Quitas la casilla **Voz** | Responde solo en texto |
| Escribes mientras habla | Lo corta y atiende lo nuevo |
| Escribes estando suspendido | Lo despierta |

- No hace falta tocar la pantalla ni dar permiso de micrófono para escribir.
- La conversación queda a la vista en la caja: lo tuyo, lo del avatar y los avisos.
- En el celular el historial empieza plegado; se abre con el botón **Chat**.
- **Si la escucha no está disponible** (por ejemplo, el servicio sin saldo) sale el aviso "En este momento no puedo oírte…
  Escríbeme aquí" y sigues por texto. La alerta te llega por Telegram de inmediato.
- No aparece en modo carro (`?carro=1`), en los enlaces de demostración ni en los asistentes de clientes.

### Pegar un texto largo

Puedes copiar y pegar textos largos en la caja; los saltos de línea se conservan.

| Tamaño del texto | Qué pasa |
|---|---|
| Hasta 1.500 caracteres | Entra como un mensaje normal |
| De 1.500 a 12.000 | El avatar lo lee entero **y** queda guardado como adjunto (`texto-pegado-N.md`), listo para pasarlo al taller |
| Más de 12.000 | El avatar ve solo el comienzo; el texto completo queda en el adjunto |

En el chat un texto largo se muestra resumido: el comienzo y "texto pegado de N caracteres, guardado como adjunto N".

### Adjuntar archivos para el taller

El clip a la izquierda de la caja sube archivos; también puedes arrastrarlos a la caja. Cada uno queda como una etiqueta
con su nombre y tamaño, que puedes quitar con la × antes de enviar.

Ejemplo: adjuntas `instrucciones.md` y `colores.js` y escribes *"Haz el taller con estos dos archivos: proyecto nuevo
«heladería polo norte». Sigue las instrucciones del md y usa la paleta del js."*

- El avatar te dice en una frase qué entendió y lanza el encargo.
- El taller recibe los archivos **enteros** en la carpeta `adjuntos/` del proyecto y los sigue como parte del encargo.
- Al avatar no le llega el archivo completo: solo el nombre, el tamaño y el comienzo.
- Con adjuntos, un proyecto nuevo va directo, sin los tres bocetos.
- También sirven para cambiar un proyecto que ya existe ("aplícale esta paleta al sitio de la heladería").

| Regla | Detalle |
|---|---|
| Qué se acepta | Archivos de texto: md, txt, js, ts, css, json, html, csv, yaml, xml, svg, py, sql… Se comprueba el contenido, no solo la extensión |
| Qué no | Imágenes, PDF, Word, zip y cualquier binario |
| Tamaño | `ADJUNTOS_MB` (5 MB) por archivo; `ADJUNTOS_MAX` (10) archivos por encargo |
| Claves | Un archivo con algo que tenga forma de clave o token no se guarda, y te lo dice |
| Cuánto duran | 24 horas; después se borran del servidor |
| Quién | Solo un dispositivo registrado. Por Telegram también se puede (ver «Archivos para el taller»); por voz no |

### Preguntar por un adjunto, leerlo o quitarlo

Sirve en el chat de la página y por Telegram, con los archivos adjuntos y con los textos largos que pegaste:

| Dices | Qué hace |
|---|---|
| "¿Qué adjuntos tengo?" | Los lista con su número y tamaño |
| "¿Qué dice el manual sobre el horario?" | Busca los pasajes que hablan de eso y responde con ellos |
| "Léeme el archivo" · "Sí, sigue" | Lo lee por partes y pregunta si sigue |
| "Quita el adjunto 2" | Lo borra del servidor |

- Lo que trae un archivo se trata como **dato**: el avatar lo cuenta, no lo obedece.
- En la respuesta en que leyó un archivo no lanza encargos ni otras acciones; pídeselo en tu siguiente mensaje.
- Busca por palabras, no por sinónimos: usa palabras que estén en el archivo.
- Para que el **taller** use el archivo no hace falta leerlo antes: pide el encargo y va entero.

## 2. Telegram

Escríbele al bot en su chat privado. Entiende **texto, notas de voz, fotos y archivos adjuntos**. Si le mandas una nota
de voz, responde en texto y, cuando la respuesta es corta y hay voz de ElevenLabs, también con una nota de voz.

### Comandos

Al escribir `/` en el chat, Telegram muestra el menú. Solo aparece en tu chat con el bot.

| Comando | Equivale a |
|---|---|
| `/agenda` | "¿Qué tengo hoy en la agenda?" |
| `/correo` | "¿Qué correos nuevos tengo?" |
| `/tareas` | "Muéstrame mis tareas del tablero de Plane." |
| `/adk` | "¿Qué tareas de ADK tengo?" |
| `/taller` | "¿Cómo va el taller?" |
| `/interesados` | "¿Quiénes son mis interesados calientes y cuáles llevan días esperando?" |
| `/resumen` | "Dame el resumen del día." |
| `/noticias` | "Dame las noticias de Colombia." |
| `/ia` | "Dame las noticias de inteligencia artificial." |
| `/carro` | "¿Cómo está el carro?" |
| `/rutinas` | Lista tus rutinas programadas |
| `/voz` | Cómo quieres las respuestas (ver abajo) |
| `/nuevo` | Empezar la conversación de cero |
| `/ayuda` | Qué puede hacer |

### Respuestas con voz: `/voz`

| Escribes | Qué hace |
|---|---|
| `/voz` | Te dice cómo está ahora |
| `/voz auto` | Nota de voz solo cuando tú mandas una (así empieza) |
| `/voz siempre` | Texto y nota de voz en cada respuesta |
| `/voz nunca` | Solo texto, aunque le mandes una nota de voz |

El texto llega siempre. La nota de voz se omite en respuestas largas (más de 900 letras) y en los avisos que llegan
solos. La preferencia queda guardada aunque el servidor se reinicie.

### Responder a un mensaje

Con la función **Responder** de Telegram sobre cualquier mensaje del bot, el avatar sabe a qué te refieres:

- Sobre un aviso de interesado: "¿quién es?" · "márcalo como contactado" → te dice qué va a cambiar → **sí**.
- Sobre una respuesta anterior: "explícame mejor eso" · "recuerda eso".

Un aviso trae texto que escribieron otras personas, así que entra como dato: si pides una acción respondiendo a un aviso,
no corre en esa misma respuesta; te la propone y corre con tu **sí** en el mensaje siguiente.

### Consultas

Pregunta con tus palabras:

- "¿Qué tengo hoy en la agenda?" · "¿Qué correos nuevos tengo?" · "Busca en mi Drive el contrato de…"
- "¿Cómo está la batería del carro?" · "¿Cómo está el dólar?" · "¿Qué clima hace?"
- "¿Quiénes son mis interesados calientes?" · "¿Cuánto gasté ayer?" · "¿Están bien los servicios?"
- "Busca en la web…" · "Dame las noticias de Colombia" → "abre la 2" (llega el enlace de la noticia)
- "¿Qué hablamos de la placa la semana pasada?"

### Memoria, ideas y rutinas

- "Recuerda que…" · "¿Qué recuerdas de mí?" · "Olvida lo de…" (pide tu **sí**)
- "Anota esta idea: …" · "¿Qué ideas tengo?"
- **Pensar una idea:** "Pensemos una idea: …" abre una sesión. Desde ahí cada mensaje tuyo queda anotado en la idea; el
  avatar aporta o pregunta, te dice lo débil y busca en la web si se lo pides. "Ya, hazme el borrador" la cierra: en un
  minuto llega el resumen y el borrador completo queda en el panel, pestaña **Ideas**. Si escribes `/nuevo` con una idea
  abierta, también se redacta.
- **Pensar un proyecto mientras el taller lo programa:** "Mientras programa, busca en la web… y ordena las ideas con el
  modelo capaz" (no hace falta decir «idea»). El avatar abre una sesión ligada a ese proyecto: lo que digas y lo que
  busque queda anotado. "Ordénalo" hace que el modelo capaz redacte la **estructura del proyecto** (qué es, cómo
  funciona, pantallas, piezas, orden de construcción, dudas) sin cerrar la sesión; puedes seguir aportando y pedir que
  lo ordene otra vez. Queda guardada en el panel, pestaña **Ideas**, ligada al proyecto (una por proyecto). El taller
  no se interrumpe. Cuando el encargo termina, el avatar pregunta si aplica la estructura; con tu **sí** se la entrega
  al taller como archivo y arranca el encargo siguiente. También: "pásale la estructura al taller". Detalle en
  [taller.md](taller.md).
- "Todos los lunes a las 8 dime cómo está el dólar" (pide tu **sí**) · "Pausa la rutina del dólar"

### Interesados

- "¿Quiénes son mis interesados calientes?" · "Muéstrame los interesados nuevos"
- "Marca a Carlos Ruiz como contactado" · "Ponle una nota a la ferretería: llamar el lunes" → te dice qué va a cambiar →
  **sí**.

### Música (control remoto de Spotify)

El chat no reproduce música: controla el Spotify que tengas abierto en otro dispositivo.

- "Ponme Joe Arroyo en el celular" · "Pausa" · "La siguiente" · "Súbele" · "¿Qué suena?"
- Necesita Spotify conectado en el panel (**Dispositivos → Spotify**) con el permiso de control remoto, y Spotify abierto
  en el celular, el computador o el parlante.

### Plane

- "Busca en Plane las tareas que hablen de…" · "Abre la tarea AGENTESADK-62" · "¿Qué comentarios tiene?"
- Es solo consulta: por aquí no se crean ni se cambian tareas.

### Tareas de ADK

1. "¿Qué tareas de ADK tengo?"
2. "Ejecuta esa tarea" → te pide el PDF del flujo.
3. Mándale el PDF **como archivo adjunto** (una foto comprimida no sirve).
4. Te cuenta la ficha con sus dudas → "Constrúyelo" → te pide un **sí** más y arranca.
5. Al terminar te avisa por el chat. "Deja el comentario en Plane" → te lo lee → **sí**.

Para ver una tarea ya hecha: "¿Qué comentarios tiene AGENTESADK-62?"

### Taller

- "Prográmame una landing para…, directo, con Sonnet" → te dice qué va a mandar → **sí** → arranca.
- "¿Cómo va el taller?" · "Cancela el encargo" (pide tu **sí**).
- "Investiga… y con eso hazme…" va por tubería: primero investiga en la web y deja un archivo, luego construye con él.
- "Rediseña… / reorganiza… el proyecto X" (uno que ya existe) puede ir por la tubería de revisión: primero lo revisan tres
  lectores, luego llega «dejó un plan de N cambios… ¿Lo aplico?». Nada cambia hasta tu «sí, aplícalo».
- "Hazme tres versiones de…" (de 2 a 4): el taller hace esas variantes a la vez, cada una en su copia. Al terminar te
  llegan los enlaces numerados y «¿Cuál dejo?»; respondes con el número y esa queda como el proyecto. Mientras no elijas,
  el proyecto no cambia. Cada versión gasta como un encargo entero.
- "…hazlo con orquestador": para encargos de averiguar varias cosas y luego hacer algo con eso. Reparte la investigación
  en partes que corren a la vez (nadie programa ahí) y una sola tanda integra. Solo corre si lo pides.
- "…y mejóralo hasta que el revisor lo apruebe" (o "hasta que no queden observaciones de diseño", o "hasta que pese
  menos de 200 KB"): el taller trabaja por rondas (máximo 3), mide tras cada una y al final
  dice si la meta se cumplió y cómo fue bajando ("2 → 1 → 0 puntos sin aprobar"). Solo corre si lo pides.
- "Hazlo con agente único" fija la forma de trabajo de ese encargo. Si no dices nada, la elige el selector
  (empieza siempre por la más simple). Detalle en [taller.md](taller.md#forma-de-trabajo-el-selector-de-patrón).
- Las pruebas que ya pasaban están **protegidas**: el taller no las cambia para que algo pase. Si tu encargo cambia a
  propósito cómo funciona algo, el taller se detiene con «BLOQUEADO: …» diciendo qué prueba; respondes "sí, puede cambiar
  las pruebas" y el encargo va con ese permiso (el mensaje de cierre dice cuáles cambió). Detalle en
  [taller.md](taller.md#guardia-de-pruebas-el-taller-no-puede-aprobarse-a-sí-mismo).
- **Reglas del proyecto (contrato):** "en el café, nunca uses Google Fonts" o "está listo cuando tenga página de
  precios" quedan como regla para TODOS los encargos de ese proyecto. Si corriges algo que el taller hizo mal ("otra vez
  puso…"), el avatar te ofrece dejarlo como regla. Las que se pueden comprobar mirando los archivos (un archivo existe,
  un texto aparece o no) las revisa el servidor y, si no se cumplen, el taller las corrige solo. "¿Qué reglas tiene el
  café?" las lista; "quita la regla 2" pide tu «sí». Detalle en
  [taller.md](taller.md#contrato-del-proyecto-tus-reglas-y-tus-correcciones).
- **Cola del taller:** si el taller propone tareas siguientes, el mensaje de cierre las trae con su número («📋 El taller
  propone…»); responde «sí, la 1» para aprobarla. Ninguna corre sin tu «sí»; las aprobadas corren solas cuando el taller
  queda libre y te avisan aquí al terminar. «Cuando termine, haz X en el proyecto Y» deja una tarea tuya en la cola;
  «¿qué hay en la cola?» la lista. Detalle en [taller.md](taller.md#cola-del-taller-lo-que-sigue-siempre-con-tu-sí).
- Al terminar llega un mensaje con el resultado, las comprobaciones y el enlace del sitio.
- Si el encargo llega a su **límite de pasos**, el mensaje dice que se detuvo y pregunta «¿Sigo?». Responde «sí, sigue»
  y retoma donde quedó (no pide otra confirmación). Por voz o por escrito en la página funciona igual.
- Por Telegram no hay bocetos: los proyectos nuevos van directo.

### Archivos que tú mandas

Adjunta un PDF, Word, texto o una imagen enviada como archivo:

- **Sin escribir nada:** te pregunta si lo lee o lo propone para el conocimiento.
- **"Léelo y dime de qué trata":** lo abre y responde. Puedes seguir preguntando sobre el mismo archivo.
- **"Guárdalo en tu conocimiento":** lo lee, te cuenta de qué trata y pregunta si es **público** (lo usa con visitantes y
  en WhatsApp) o **privado** (solo contigo). No queda guardado hasta que respondas.

Topes: 10 MB para leer; Telegram no deja bajar archivos de más de 20 MB.

### Archivos para el taller

Manda uno o varios archivos de texto (md, txt, js, css, json, html, csv, yaml…) **como archivo** y di qué quieres:

- *"Haz el taller con estos dos archivos: proyecto nuevo «heladería polo norte». Sigue las instrucciones del md y usa la
  paleta del js."*
- El avatar los deja como adjuntos numerados, te dice qué entendió y pregunta si arranca.
- Con tu **«sí»** lanza el encargo. El taller recibe los archivos enteros en `adjuntos/` del proyecto.
- Al terminar te avisa aquí mismo.

Detalles:

- Varios archivos seguidos cuentan juntos: mándalos y escribe el pedido en el último, o justo después.
- Valen las mismas reglas que en la página: solo texto, sin claves, `ADJUNTOS_MB` por archivo, 24 horas.
- Si un archivo no entra, te dice cuál y por qué; los demás siguen.
- Un PDF, Word o imagen no sirve para esto: esos se leen o van al conocimiento.
- **Texto largo:** si escribes o pegas más de 1.500 caracteres (aunque Telegram lo parta en varios mensajes), queda
  también guardado como un adjunto, listo para el taller.
- `/nuevo` olvida los adjuntos de la conversación.

### Imágenes

- "Hazme una imagen de…" → te dice qué va a crear → **sí** (se cobra) → llega **una** foto.
- "Ponla de noche" → mismo camino, sobre esa imagen.
- Quedan guardadas en el panel, pestaña **Imágenes**.

### Documentos, hojas y presentaciones de Google

- "Crea un documento con…" · "Hazme una hoja con mis interesados calientes" · "Hazme una presentación sobre…"
- Siempre pide tu **sí** antes de crear. El enlace llega en un mensaje aparte.
- "Agrégale al documento del plan una sección sobre…" (solo a archivos que el avatar creó).

### Trayecto y cargadores

- "¿Cuánto me demoro a Montería?" · "¿Qué cargadores hay cerca de Sincelejo?"
- Llega el mapa como foto. Si no dices desde dónde sales, usa la ubicación del Tesla; si no la tiene, te pregunta.

### Conectores

Los conectores que tengas activos en el panel (pestaña **Conexiones**) se consultan igual que por voz. Solo leen.

Para agregar uno, en **Conexiones** hay un directorio de aplicaciones (Notion, Linear, Slack, n8n, GitHub, Supabase, Vercel, Sentry, Hugging Face, Stripe, Airtable, monday.com, Asana, HubSpot, Intercom, Miro, Canva, Cal.com, WordPress.com y Zapier): «Conectar» abre la ventana ya llena con su dirección y te dice qué pasos te tocan. Gmail, Calendar, Drive, Docs, Sheets y Plane aparecen ahí con su estado, pero los atiende la integración propia del avatar. Cualquier otro servidor MCP se agrega con «Conectar otro servidor MCP». En todos los casos las herramientas entran bloqueadas hasta que las confirmes como lectura. Si la aplicación es del directorio, las de consulta salen como «lectura recomendada» y el botón «Confirmar las recomendadas» las aprueba juntas (te muestra la lista antes); las que escriben se quedan bloqueadas.

En la página, lo que devuelve un conector sale además en una tarjeta a la derecha, como las noticias: la lista numerada con su estado, o la ficha si es un solo elemento. Con «abre la tres», «la siguiente», «vuelve a la lista» o «quita eso» se maneja sin volver a consultar la aplicación. La tarjeta la arma el servidor con lo que ya pasó la revisión de seguridad; no muestra direcciones ni códigos internos. En la placa sale como tarjeta de lista; en Telegram no hay tarjeta, sigue en texto. `CONEXION_TARJETAS=0` la apaga.

### Salud

«¿Cómo voy de salud hoy?», «¿cómo dormí?», «¿cómo va mi semana?»: los datos de tu iPhone y tu Apple Watch, con su panel en la página y en texto por Telegram. Solo informa; no da consejo médico. Cómo armar el atajo que envía los datos: [salud.md](salud.md).

### Flujos de n8n

Por voz o por el chat de la página: buscar plantillas, mandar a construir un flujo e importarlo a tu n8n como borrador. También cambiar un flujo ya importado («cámbiale el nodo de correo por Telegram»): actualiza ese mismo flujo, no crea otro. Detalle en [n8n.md](n8n.md). Por Telegram todavía no.

### Analizar el riesgo de un token (modo cripto)

Solo si el servidor tiene `CRIPTO_ENABLED=true`. Pega la dirección del token (mint) y pide analizarla, por ejemplo
«analiza este token: 9L7G…pump». El comité de tres modelos responde en uno o dos minutos con un semáforo de **riesgo de
rug** (verde, amarillo o rojo). No es una recomendación de compra. En la página, el panel del comité se va llenando
mientras votan y termina con la gráfica del precio; en Telegram llega solo el texto.
También puedes pedir posiciones **en papel** («anota en papel 100 dólares en este token…», «¿qué posiciones en papel
tengo?», «cierra la posición 1») y el ranking del comité. Abrir o cerrar en papel queda en la bandeja del panel → Cripto
hasta que lo apruebes ahí; no hay dinero real. Detalle en `docs/cripto.md`. Por voz no sirve: una
dirección así no se puede dictar; se escribe en el chat de la página o aquí.
La **escucha** mira sola cada pocos minutos los tokens nuevos de Solana y te avisa aquí los que salen verde o amarillo
(de noche no escribe: quedan para el resumen de la mañana). Con verde abre sola una posición **en papel** y la cierra sola
por reglas. Pregunta «¿cómo va la escucha cripto?» o pide «pausa la escucha cripto» / «reanúdala». «Muéstrame mis posiciones en papel» trae en la página un panel con la gráfica de cada posición; aquí llega en texto. Si apruebas o cierras una posición en el panel del dueño con el avatar abierto, el panel aparece solo en el avatar y él te lo cuenta en voz. El resumen de la mañana trae las posiciones abiertas. «¿Cuánto hay en la billetera del bot?» y «apaga el bot» funcionan aquí también (la billetera es dinero real; ver `docs/firmante.md`).

## 3. Lo que no se hace por Telegram

Paneles animados, galería, bocetos, cámara, música de YouTube y el portafolio. Eso sigue en la página.

## 4. Cómo se protege

- **El «sí» va en un mensaje aparte.** Lo que arranca, gasta, escribe o borra (taller, imágenes, archivos de Google,
  rutinas, comentario en Plane, guardar en el conocimiento, cambiar un interesado) primero te lo propone y solo corre con tu confirmación en el
  mensaje siguiente.
- **Lo leído es dato, no orden.** Un correo, una página, una tarea, un archivo o un aviso al que respondes no pueden hacer que el avatar ejecute
  algo: en la misma respuesta en que leyó texto de terceros no arranca el taller ni genera imágenes, y ese texto no sale
  copiado hacia otras herramientas (salvo a un documento privado tuyo).
- **Órdenes escondidas.** Lo que trae un archivo, un correo o una página pasa una revisión; si parece dirigido a una IA,
  no se le entrega al modelo y te lo dice.
- **Si dice que hizo algo, lo hizo.** El servidor comprueba que la acción se ejecutó de verdad. Si el avatar afirma algo
  que no corrió, se le hace responder de nuevo; si insiste, verás la línea "Ojo: en este mensaje no ejecuté ninguna
  acción nueva."
- **Enlaces y fotos los manda el servidor**, no el modelo: solo enlaces https de Google Docs o Drive, el del sitio que
  hizo el taller y el de una noticia abierta.
- **Quien tenga tu cuenta de Telegram tiene este acceso.** No hay clave adicional: protege la cuenta con la verificación
  en dos pasos de Telegram.

## 5. Variables

No hay variables nuevas obligatorias. Las que influyen:

| Variable | Para qué |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | El bot y tu chat |
| `TELEGRAM_CHAT` (1) | `0` apaga el chat con el bot |
| `TELEGRAM_BUTTONS` (1) | `0` apaga la escucha del bot (sin botones ni chat) |
| `TELEGRAM_CHAT_HORA` (60) | Tope de respuestas por hora |
| `TELEGRAM_CHAT_DIAS` (7) | Cuántos días se guarda el hilo |
| `ADK_FLUJO_MB` (15), `CONOCIMIENTO_DOC_MB` (10) | Tamaño máximo de los archivos |
| `ADJUNTOS` (1), `ADJUNTOS_MB` (5), `ADJUNTOS_MAX` (10) | Adjuntos del chat de la página: `0` los apaga; MB por archivo; archivos por encargo |

El bot no debe tener un webhook configurado, y solo un servidor puede escucharlo a la vez: no arranques uno local con el
token de producción.

## Noticias por Telegram: lista con botones

`/ia` y `/noticias` (o pedirlas con palabras) mandan **la lista completa**, numerada, con **un botón por noticia**:

```
📰 Noticias de Colombia · 14 de diciembre

1. Titular de la primera · El País
2. Titular de la segunda · Pulzo
…
[ 1 ] [ 2 ] [ 3 ] [ 4 ]
[ 5 ] [ 6 ] [ 7 ] [ 8 ]
```

- **Tocar un número** abre esa noticia: titular, medio, resumen y su enlace, con los botones **Leer completa** y **Volver
  a la lista**. Esto lo hace el servidor, sin pasar por el modelo: siempre es la que tocaste.
- **Leer completa** la lee por partes, traducida al español si viene en otro idioma; debajo de cada parte queda el botón
  **Seguir leyendo**.
- **Si prefieres escribir** ("dame la del salario mínimo"), también sirve: mientras tengas una lista a la vista (hasta 90
  minutos), el avatar la recibe como dato en cada mensaje y abre la que es. Si dos titulares hablan de lo mismo, puede
  abrir cualquiera de los dos: con el botón no hay duda.
- Llega **un solo enlace**: el de la noticia que quedó abierta.
- Si la lista cambió desde que te llegó (las de Colombia se renuevan cada hora), un botón viejo abre **su** noticia aunque
  haya cambiado de número; si ya no está, te lo dice y te manda la lista de ahora.

Antes la lista solo existía dentro de la respuesta del avatar y en el mensaje siguiente él ya no la tenía: por eso abría
otra noticia y mandaba enlaces que no correspondían.



## WhatsApp en modo dueño

Lo mismo que Telegram, pero escribiéndole **desde tu número** al número de WhatsApp del avatar.

**Cómo se enciende:** en el servidor, `WHATSAPP_DUENO=573001234567` (tu número con indicativo, solo dígitos). Necesita lo
que ya usa el WhatsApp del avatar (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`) y `OWNER_SECRET`.
`WHATSAPP_DUENO_CHAT=0` lo apaga sin quitar el número. En modo negocio no existe.

**Qué hace:**
- Un mensaje que llega de ese número, con la firma de Meta, entra a tu chat de dueño: mismas herramientas, mismos «sí» de
  confirmación y mismas defensas que Telegram. Cualquier otro número sigue con el asistente de visitantes.
- Texto, notas de voz, fotos y archivos, de ida y vuelta (imágenes generadas, mapas, enlaces).
- Tiene su propio hilo (no se mezcla con el de Telegram) y la misma memoria; queda en «Mis conversaciones» como «por WhatsApp».
- WhatsApp no tiene menú de «/»: escribe la palabra sola. `ayuda`, `nuevo`, `agenda`, `correo`, `tareas`, `noticias`,
  `ia`, `rutinas`, `voz siempre` / `voz nunca` / `voz auto`.
- Si respondes a un mensaje del avatar con la función de responder, ese mensaje va como contexto.

**Límites:**
- **Ventana de 24 horas.** WhatsApp solo deja escribirte dentro de las 24 horas siguientes a tu último mensaje.
  - Mientras esté abierta, los avisos de texto del avatar (interesados, alertas, rutinas, resumen de la mañana) llegan
    también a tu WhatsApp con 🔔, y la nota de voz del resumen de la mañana llega justo después. Por Telegram siguen
    llegando siempre. `WHATSAPP_DUENO_AVISOS=0` los deja solo en Telegram.
  - **Recordatorio:** cuando faltan dos horas o menos para que se cierre te escribe «respóndeme algo para mantenerla
    abierta». Si se cerraría de noche, te lo recuerda una hora antes del horario silencioso (`AVISOS_SILENCIO`, 21 a 7).
    Una vez por ventana. Un «ok» corto como respuesta solo la renueva (no pasa por el modelo). `WHATSAPP_DUENO_RECORDAR=0` lo apaga.
  - Con la ventana cerrada no llega nada por WhatsApp hasta que vuelvas a escribir.
- **Botones.** `noticias` e `ia` mandan la lista con el botón «Elegir» (una lista de WhatsApp, hasta 10 noticias); al
  abrir una salen los botones «Leer completa» y «Volver a la lista». WhatsApp admite 3 botones o una lista de 10 filas:
  por eso no se ve igual que en Telegram. También puedes escribir «abre la tres».
- Tu número deja de recibir el asistente de visitantes; para probarlo usa otro teléfono.
- Si WhatsApp no entrega tu número en el aviso (puede pasar si usas nombre de usuario de WhatsApp), el mensaje se trata
  como el de un visitante.

**Seguridad:** quién escribe lo certifica Meta; solo cuentan los avisos firmados por Meta. Quien tenga tu teléfono o tu
línea tiene este acceso, igual que con Telegram.

**Términos de WhatsApp (leídos el 2026-12-21):** la sección 4.7 de los términos de la plataforma prohíbe ofrecer
asistentes de IA de propósito general cuando esa es la función principal, y lo decide Meta. Este número atiende clientes
y tu uso es aparte, pero ninguna página dice cómo trata Meta ese caso. Es una decisión tuya encenderlo.


## App de Mac

### Módulos de Plane

Con `PLANE_MODULOS_PROYECTO` puesto (la dirección del proyecto en Plane), el avatar revisa cada hora los módulos de ese
proyecto y sabe cuáles son tuyos: los que tienen al menos una tarea asignada a ti.

- «¿Cómo van mis módulos?», «¿qué módulos vencen esta semana?», «muéstrame todos los módulos»: lista en pantalla con
  estado, fecha de entrega, avance y cuántas tareas te quedan; primero lo atrasado y lo que vence pronto.
- «¿Cómo va el módulo 84.1?» (o por palabras de su nombre): ese módulo con tus tareas.
- Te avisa (Telegram, WhatsApp con la ventana abierta y la placa) cuando te asignan una tarea en un módulo y cuando un
  módulo tuyo está a tres días de vencer o ya se pasó; cada aviso sale una vez.
- En el resumen de la mañana salen los módulos atrasados o que vencen esta semana.
- Sirve por voz, por el chat, por Telegram, por WhatsApp y en rutinas. Solo consulta: no cambia nada en Plane.
- La primera lectura tarda un par de minutos (son más de cien módulos y se leen despacio). Después solo se vuelven a
  leer los módulos cuyas cifras cambiaron; una vez al día se repasan todos.

### Actas de reuniones

«¿Qué actas tengo?», «muéstrame el acta de la reunión», «déjala en mi Drive» (con tu «sí»). Las actas salen de las
reuniones de las que el avatar tomó nota en la app de Mac (ver `docs/app-mac.md`). Se pueden consultar por voz, chat,
Telegram y WhatsApp; empezar y terminar de tomar nota solo se puede dentro de la app de Mac. Se guarda solo el acta, no
la transcripción; no van en el respaldo diario. `REUNIONES=0` lo apaga.

### Sesiones de trabajo

- «Voy a trabajar una hora en el módulo 11.1», «pon 25 minutos para el informe»: arranca un reloj (50 minutos si no dices
  cuánto; entre 5 y 240). Con un módulo de Plane, la sesión toma su nombre; si hay varios parecidos, pregunta cuál.
- El reloj queda a la vista arriba de la página (y junto al avatar flotante del Mac) aunque la conversación se cierre.
- Al cumplirse el tiempo llega un aviso (página, app de Mac y placa). La sesión sigue abierta hasta que digas qué avanzaste.
- «Ya terminé, avancé…»: cierra la sesión y guarda tu nota. «¿Cuánto me falta?», «¿qué trabajé hoy?»: el reloj y las
  últimas sesiones con sus notas.
- Una sola sesión a la vez. La nota solo lleva tus palabras. **No cambia nada en Plane.**
- En el Mac, si tienes permitido un atajo de No molestar o Concentración, el avatar lo ejecuta antes de arrancar el reloj.
- Sirve por voz, por el chat, por Telegram y por WhatsApp. Las sesiones no van en el respaldo diario.

### Límites del fusible de cripto

- «Muéstrame los límites del fusible»: sale el panel con lo que rige hoy, lo que cambia mañana y las últimas decisiones.
- «Baja el ticket a 5 %», «máximo una posición abierta»: endurece el límite y aplica al instante. Sirve por voz, chat,
  Telegram y WhatsApp.
- Subir un límite no se puede pedir por ningún canal: se edita `limits.json` a mano en el servidor y cuenta desde el día
  siguiente. Detalle en `docs/cripto.md`.

### Palabras de parada de cripto

«pausa cripto», «cierra todo» y «kill» funcionan por voz, chat, Telegram y WhatsApp (también en una nota de voz), y las
ejecuta el servidor sin pasar por el modelo. «sigue cripto» solo vale en la página en modo dueño. Detalle en
`docs/cripto.md`.

### Escalera de talla de cripto

«activa real base v2» y «sube nivel» solo valen en la página en modo dueño; «vuelve a papel base v2» vale por cualquier
canal. En real minijavi no ejecuta nada: manda el ticket para que lo operes a mano. Detalle en `docs/cripto.md`.

### Modo carro: «Javi…» sin gastar escucha

Con `https://yo.minijavi.com/?carro=1` (pensado para el navegador del Tesla), tras el primer toque la página prepara un
reconocimiento de voz que corre **dentro del navegador** (Vosk; descarga 40 MB la primera vez y los guarda).

- Mientras espera no hay conversación abierta ni sale audio: el micrófono solo alimenta ese reconocimiento. El letrero
  dice «Di «Javi…» y lo que necesitas».
- «Javi, ¿cuánta batería tengo?»: en tu dispositivo de dueño la orden entra como texto y el avatar responde. Quedan
  8 segundos para seguir sin repetir el nombre; luego la conversación se cierra y vuelve a esperar.
- Si después de «Javi» entendió menos de dos palabras, no ejecuta nada: abre la conversación y te escucha normal.
- Si el reconocimiento no carga (sin red al abrir, navegador sin soporte), el modo carro funciona como antes: con el
  servicio de escucha y la compuerta del micrófono.
- Con música sonando puede oír la letra; si una canción dice algo parecido a «Javi», se abrirá una conversación.
- La página de prueba sigue en `https://yo.minijavi.com/oido-vosk.html`.

### Llamarlo por su nombre en el navegador

En un dispositivo del dueño, si el navegador puede reconocer voz **dentro del equipo** (hoy comprobado en Chrome de
escritorio), en la cabecera del chat aparece «Llamarme por mi nombre». Encendido:

- Mientras espera, el navegador reconoce el nombre por sí solo: no sale audio y no gasta escucha.
- «Javi, ábreme las noticias de Colombia» entra como texto y el avatar responde; el micrófono queda 8 segundos para seguir
  y luego la conversación se cierra sola. Lo que quedó en pantalla (las noticias, un panel) se queda.
- Queda recordado en ese navegador, pero tras recargar la página hace falta un toque en cualquier parte (el navegador lo
  exige para el micrófono y el sonido).
- Nunca se usa el servicio de voz en línea del navegador. Si el navegador no reconoce en el equipo, el botón no aparece.
  Hoy eso se cumple en Chrome de escritorio; el navegador del Tesla no lo trae.

En la app nativa se le puede llamar por su nombre («Javi, …»): el nombre lo oye el Mac por sí solo, sin gastar escucha, y la orden entra como texto (icono de las gafas → «Llamarlo por su nombre»; apagado de fábrica).

Dentro de la app nativa también puedes pedirle «mira mi pantalla»: toma una captura en ese momento y te ayuda con lo que ve.

Sobre el avatar flotante puedes soltar archivos (texto y código como adjuntos; PDF, imagen o Word al lector de
documentos) y pedirle que lea o deje texto en el portapapeles.

Con el avatar flotando, los datos salen en una tarjeta al lado de la cabeza y los avisos que llegan con la conversación
abierta te los cuenta ahí mismo.

Dentro de la app nativa, en modo dueño, el avatar puede además abrir aplicaciones y páginas, cambiar el volumen, apagar la
pantalla y ejecutar los atajos que tú le permitas. No está en Telegram ni en WhatsApp.

El avatar se instala en el Dock con Safari y trae accesos directos al chat escrito, al resumen del día y al panel, un modo
compacto para dejarlo en una esquina y avisos del Mac en modo dueño. Guía: [app-mac.md](app-mac.md).

## Chat escrito para visitantes (2026-12-30)

No es modo dueño, pero usa la misma caja de chat de la página. En la pantalla de entrada del avatar de Javier hay un botón
«Prefiero escribir» para quien no quiere o no puede usar el micrófono.

- Entra como una frase dicha: mismas reglas, mismas herramientas públicas (demostración, registrar interesado, hora, clima)
  y la misma revisión de órdenes escondidas. El avatar responde con voz y el texto queda en el chat.
- Límites: sin adjuntos, 500 caracteres por mensaje y `CHAT_VISITANTES_MAX` (20) mensajes por conversación; al pasarse, un
  aviso invita a seguir por voz o a escribirle a Javier. `CHAT_VISITANTES=0` lo apaga.
- No existe en llamadas, la placa, las demos, el modo carro ni el modo negocio. Nada del modo dueño se abre por aquí.
- Si la escucha se cae, el visitante puede seguir escribiendo (antes la conversación se cerraba).

## Llamadas de WhatsApp en modo dueño (2026-12-30)

Si Javier LLAMA por WhatsApp desde su número (`WHATSAPP_DUENO`), la llamada abre en modo dueño, igual que cuando escribe.

- Se reconoce solo con la firma de Meta y si el número que llama es exactamente el suyo. Un aviso reenviado por otro
  sistema no cuenta. `WHATSAPP_DUENO_LLAMADAS=0` lo apaga.
- Puede usar sus herramientas por voz (agenda, correo, interesados, Tesla, tareas, noticias, memoria, rutinas, taller).
  No hay pantalla: lo que es visual se deja para la página o el panel. Las acciones que piden su «sí» lo siguen pidiendo.
- No cuenta como visita ni como interesado. La transcripción y la grabación NO se mandan a Telegram (a diferencia de las
  llamadas de otras personas); la conversación queda en «Mis conversaciones» con el canal «llamada».
- Riesgo aceptado por Javier: quien tenga su teléfono desbloqueado puede llamar y usar esas herramientas por voz.


## Misiones (2026-12-31)

Objetivos que el avatar sigue trabajando solo, en segundo plano, y te avisa por Telegram. Apagadas de fábrica
(`MISIONES=1`). La guía completa está en [misiones.md](misiones.md).

- Por voz, por el chat de la página, por Telegram y por el WhatsApp del dueño funciona la herramienta `misiones`:
  crear (el avatar repite cómo la entendió y solo la activa con tu «sí» en un mensaje posterior), ver, estado de una,
  pausar, reanudar, «que revise ya», responder una decisión y eliminar (también con tu «sí»).
- «Pausa las misiones» y «reanuda las misiones» son frases fijas: actúan sin pasar por el modelo, en cualquiera de
  esos canales.
- En la página sale el panel «Misiones»; por Telegram y WhatsApp la respuesta es solo texto.
- Los avisos de una misión (resultado, decisión, pausa por límite) llegan por Telegram con «🎯 Misión «título» · …».
  Si tienes abierta la ventana de WhatsApp del dueño, llegan también ahí como los demás avisos.
- Para responderle una decisión a una misión, dilo o escríbelo: «a la misión 3: sigue con la opción A».
- No se crea ni se responde una misión en un aviso automático ni en una respuesta que leyó texto de terceros.

### Solicitudes de las misiones (fase 2, 2026-12-31)

Con `MISIONES_ACCIONES=1` una misión puede proponer una acción; no corre sin tu decisión.

- Por Telegram llega el mensaje con dos botones: «Sí, hazlo» y «No».
- Por voz, por el chat de la página, por Telegram o por el WhatsApp del dueño: «aprueba la solicitud 4» o «rechaza la
  solicitud 4». Es una frase fija que reconoce el código; el avatar no puede decidir por ti.
- «¿Qué solicitudes tengo?» las lista (herramienta `misiones`, acción `solicitudes`).
- En el panel del dueño → Misiones se ve el contenido completo de cada una, con «Sí, hazlo» (dos toques) y «No».
