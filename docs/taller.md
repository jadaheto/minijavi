# El taller (modo dueño)

El taller es donde el avatar le encarga programación a Claude Code. Es exclusivo del modo dueño. Esta guía se va
ampliando con cada etapa de la mejora por patrones de agentes.

Guías relacionadas: [la franja de trabajo](franja-de-trabajo.md) · [chat y Telegram](chat-y-telegram.md).

## Forma de trabajo: el selector de patrón

Antes de cada encargo el taller elige **cómo** hacerlo. La regla es empezar siempre por lo más simple —un solo agente— y
subir solo cuando haga falta, dejando escrito el motivo.

| Patrón | Para qué | Estado |
|---|---|---|
| Agente único | Un agente lo hace de principio a fin | **Disponible** |
| Tubería | Pasos fijos en orden; la salida de uno es la entrada del siguiente | **Disponible** (investigar → construir · auditar → plan → aplicar) |
| Paralelo | Varias versiones completas del mismo encargo, a la vez, para que elijas una | **Disponible, solo a pedido** (variantes) |
| Orquestador | Hay que averiguar varias cosas independientes antes de hacer el trabajo | **Disponible, solo a pedido** (solo lectura) |
| Evaluador-optimizador | Seguir mejorando hasta cumplir una meta que el servidor puede comprobar | **Disponible, solo a pedido** (meta: revisor) |

**Hoy se ejecutan el agente único y la tubería.** Si el selector cree que otro patrón (paralelo, orquestador, evaluador) serviría mejor, lo deja anotado como
*recomendado* y el avatar te lo dice al terminar; no cambia de patrón por su cuenta.

Quién decide, en este orden:

1. **Tú, en el encargo.** "Hazlo con agente único" (por voz, por escrito o por Telegram). Queda marcado como *forzado*.
2. **El patrón fijo del proyecto.** Panel → Taller → en el proyecto, «Forma de trabajo». Vale para sus encargos
   siguientes hasta que lo devuelvas a «La elige el selector».
3. **Reglas fijas.** Los bocetos y los agentes ADK ya tienen su forma.
4. **El selector.** La capa de decisiones responde dos preguntas: qué forma y de qué tamaño es el encargo (pequeño,
   normal o exigente). Si nadie responde, va un solo agente de tamaño normal.

Si pides un patrón que todavía no existe, el taller te lo dice al arrancar, trabaja con un solo agente y lo deja anotado.

El selector pregunta **en segundo plano**: el avatar te contesta "ya empezó" sin esperarlo y la primera pasada arranca
cuando el selector responde (menos de un segundo con Jev; tiene hasta 4 s). Si le dijiste "elige tú el modelo", esa
pregunta viaja en la misma consulta.

Dónde se ve: en el panel, bajo el resultado de cada proyecto ("Forma de trabajo: Agente único · lo eligió el selector ·
tamaño pequeño. Motivo…"), en el registro de ejecuciones (columna Patrón) y en panel → Decisiones (tipo «Forma de trabajo
de un encargo del taller», con cómo le fue a cada uno). `TALLER_SELECTOR=0` lo apaga.

## Tuberías: pasos fijos con una compuerta entre uno y otro

Una tubería es una lista de pasos **escrita en código** (`src/workshop/pipelines.ts`), no algo que el modelo decide sobre
la marcha. Cada paso es una tanda de Claude Code con su encargo, sus herramientas y su cupo de pasos. Al terminar un paso,
el **servidor** comprueba una compuerta: si no dejó lo que debía, la tubería no avanza.

### «Investigar → construir»

Es la que elige el selector cuando el encargo pide averiguar algo fuera del proyecto ("investiga…", "averigua cuánto
cobran…", "busca la documentación de…") y con eso construir. También la puedes pedir: "hazlo con tubería".

| | Paso 1: Investigar | Paso 2: Construir |
|---|---|---|
| Qué hace | Busca en la web y escribe `docs/investigacion.md` | Lee ese archivo y construye |
| Web | Sí (con el cupo de consultas del encargo) | **No** |
| Qué puede escribir | **Solo** `docs/investigacion.md` | El proyecto |
| Comandos (Bash) | No | Sí |
| Memoria | Sesión propia: no ve la conversación del proyecto | La sesión del proyecto, como siempre |
| Cupo de pasos | 20 | El del tamaño del encargo |

**La compuerta de «Investigar»** exige que el archivo exista, tenga contenido (entre 300 y 60 mil caracteres), una
sección «Fuentes» con al menos dos direcciones https, y que no traiga texto con forma de órdenes para una IA. Si falla,
el paso se repite **una vez** con el motivo; si vuelve a fallar, la tubería se detiene y no se construye nada.

Por qué así: lo que se lee en internet es dato. Quien navega no puede tocar el código ni ejecutar nada, y quien
construye no navega: recibe un archivo marcado como material de terceros, no la conversación de quien lo reunió.

El último paso pasa por lo de siempre: comprobaciones del proyecto, correcciones y revisor. El límite de pasos también
vale dentro de la tubería, y «sí, sigue» retoma en el paso donde quedó.

Medido el 2026-12-13 con Haiku ("investiga cafés de especialidad colombianos y haz una página comparativa"): investigó
en 63 s (4 búsquedas, 2 páginas, 8 fuentes), construyó en 55 s, cerró verificado; lo que la investigación no confirmó
quedó marcado en la página como "por completar". La comparación contra un solo agente se hace al cierre de la etapa C.

### «Auditar → plan → aplicar»

Para un **cambio grande sobre un proyecto que ya existe**: rediseñar, reorganizar, migrar o corregir varios problemas a la
vez. La elige el selector, o tú con "hazlo con tubería" (si el encargo dice "rediseña", "reorganiza", "migra"… va esta; si
dice "investiga", la otra).

| | Paso 1: Auditar | Paso 2: Plan | **Pausa** | Paso 3: Aplicar |
|---|---|---|---|---|
| Quién | Tres lectores de solo lectura, en paralelo (los de «auditar proyecto») | Una tanda de Claude Code | Tú | Una tanda de Claude Code |
| Qué deja | `AUDITORIA.md`, escrito por el **servidor** con los hallazgos validados | `docs/plan.md` | Tu «sí» | Los cambios del plan |
| Qué puede tocar | Nada | **Solo** `docs/plan.md` | — | El proyecto |
| Web | No | No | — | No |

- **Compuerta de «Auditar»:** al menos un lector entregó resultado.
- **Compuerta de «Plan»:** el archivo existe, tiene una sección «Cambios» con entre 1 y 15 cambios numerados y una sección
  «No se toca», y no trae texto con forma de órdenes para una IA.
- **La pausa es obligatoria.** Tras el plan el encargo se detiene: **no ha cambiado nada del proyecto**. El avatar te cuenta
  el plan (por Telegram llega el número de cambios; el plan completo está en el panel) y pregunta si lo aplica. Con tu
  «sí, aplícalo» corre el paso 3, que aplica **solo** lo que dice el plan. Si no dices nada, queda ahí.
- Si quieres otro plan, dile qué cambiar y lo manda como encargo nuevo.
- Sobre un proyecto vacío no hay qué auditar: se trabaja con un solo agente y queda anotado.

Medido el 2026-12-13 con Haiku (una página de ferretería con defectos puestos a propósito): los tres lectores tardaron
13 s y dejaron 16 hallazgos; el plan, 30 s y 10 cambios; el sitio no cambió hasta el «sí»; aplicar tomó 31 s y cerró
verificado. Costo equivalente total: unos 0,03 USD.

### ¿Ganan las tuberías? Comparación real (2026-12-13)

El mismo encargo, dos veces con un solo agente y dos con tubería, alternando (Sonnet 5.5, sin revisor, forma forzada).
Son solo dos corridas por lado: sirve para ver diferencias grandes, no pequeñas.

| Encargo | Forma | Tiempo | Tokens (entrada + salida) | Costo equivalente | Resultado |
|---|---|---|---|---|---|
| Investigar fiestas de Sucre y hacer la página | Un agente | 90 s y 146 s | 38 mil y 62 mil | 0,38 y 0,65 USD | verificado; 7–8 consultas web; 8 y 14 sitios citados |
| | Tubería | 74 s y 113 s | 40 mil y 55 mil | 0,33 y 0,44 USD | verificado; 2 consultas web; 10 y 9 sitios citados |
| Rediseñar una página con defectos | Un agente | 44 s y 63 s | 23 mil y 30 mil | 0,14 y 0,37 USD | verificado; 9 de 10 defectos (dejó tipografías de otro servidor, que el encargo prohibía); página nueva con secciones de ejemplo |
| | Tubería | 57 s y 66 s (sin contar tu «sí») | 57 mil y 52 mil | 0,29 y 0,30 USD | verificado; 10 de 10; cambió solo lo del plan, sin contenido inventado |

Lectura: en **investigar** no hay diferencia clara (la tubería consultó menos la web y costó algo menos, dentro de la
variación). En **rediseñar**, la tubería gasta cerca del doble de tokens (tres lectores más el plan) y a cambio cumple el
encargo completo, no agrega nada que no se pidió y te deja aprobar antes de tocar. Un solo agente entrega una página
más vistosa y más rápida, pero se toma libertades.

**Decisión (2026-12-13):** «investigar → construir» queda **solo a pedido**: el selector ya no la elige por su cuenta (lo
anota como recomendada y trabaja un solo agente); corre cuando dices "hazlo con tubería". «Auditar → plan → aplicar»
sí la puede elegir el selector. Se cambia con `TALLER_TUBERIAS_A_PEDIDO`.

Las cifras de tus encargos reales salen en el panel → Taller → «Por forma de trabajo» (tiempo, tokens y, por tubería,
cuántos terminaron, cuántos planes se presentaron y cuántos se detuvieron en un paso).

`TALLER_TUBERIAS=0` las apaga: aunque se pida tubería, se trabaja con un solo agente y queda anotado.

## Variantes en paralelo: "hazme tres versiones"

Cuando pides **varias versiones completas** de lo mismo para comparar. Solo corre si lo pides ("hazme tres versiones de…",
o "hazlo en paralelo"): el selector nunca lo lanza por su cuenta, porque **cada variante gasta como un encargo entero**.

1. El servidor hace una **copia del proyecto por variante** (2 a 4; 3 si no dices cuántas). Cada una trabaja en su copia,
   en su propia conversación de Claude Code, sin ver a las demás y sin subagentes. Cada una recibe una dirección distinta
   (sobria, atrevida, cálida, técnica) para que no salgan iguales. Corren hasta 3 a la vez.
2. Al terminar cada una, el servidor le pasa **las mismas comprobaciones de siempre** (sitio, pruebas, diseño…). La que
   falla, se queda sin pasos o sin tiempo se **descarta** y su copia se borra.
3. **El proyecto no cambia.** El encargo queda esperando tu elección: en la página ves las variantes en la galería (cada
   una es una página en vivo, en `/p/<proyecto>--v<n>/`), por Telegram llegan los enlaces, y en el panel → Taller están con
   un botón «Elegir esta».
4. Eliges una ("me quedo con la dos", el número por Telegram, o el botón). Esa copia **pasa a ser el proyecto**, con su
   conversación (los cambios que pidas después siguen sobre ella), y las demás se borran.

- Si ninguna pasa las comprobaciones, el encargo cierra diciéndolo y el proyecto sigue como estaba.
- Si no eliges, las variantes se borran solas a los 7 días. Un encargo nuevo sobre ese proyecto también las descarta.
- En las variantes no hay pasadas de corrección ni revisor: una variante que no pasa a la primera se descarta.
- No aplica a agentes ADK. Los bocetos (tres portadas rápidas hechas por un solo agente) siguen igual: las variantes son
  para versiones **completas**.

Medido el 2026-12-13 con Haiku (landing de una panadería, proyecto nuevo, 3 variantes): las tres listas en 81 s en total
(45, 50 y 81 s cada una), las tres pasaron sitio y diseño y salieron claramente distintas; unos 0,04 USD equivalentes entre
las tres (cerca de tres veces un encargo normal).

## Orquestador de solo lectura: "repártelo"

Para encargos donde primero hay que **averiguar varias cosas independientes** (varios competidores, varios temas, muchos
archivos que leer) y después hacer algo con eso. Solo corre si lo pides ("hazlo con orquestador"): el selector lo anota
como recomendado y no lo lanza.

| | Paso 1: Repartir | Paso 2: Partes | Paso 3: Integrar |
|---|---|---|---|
| Quién | Un planificador (una tanda) | Un trabajador por parte, hasta 3 a la vez | Un solo agente |
| Qué deja | `docs/partes/reparto.json`: de 2 a 4 partes | `docs/partes/parte-N.md` cada uno; el **servidor** escribe `PARTES.md` | El trabajo pedido |
| Qué puede escribir | **Solo** el reparto | **Solo** su informe | El proyecto |
| Comandos | No | No | Sí |
| Web | No | Solo las partes que el reparto marca | No |

- **Nadie programa en paralelo.** Los trabajadores no ejecutan comandos y cada uno solo puede escribir su propio informe
  (lo impone el gancho). El único que toca el proyecto es quien integra, y pasa por las comprobaciones, las correcciones y
  el revisor de siempre.
- **El servidor valida el reparto** (2 a `TALLER_MAX_PARTES` partes, cada una con título y un encargo de 20 a 1.200
  caracteres, sin texto con forma de órdenes) y **cada informe** (existe, tiene contenido, sin órdenes).
- Una parte que no deja su informe se **reintenta una vez**. Si sigue sin resultado, se continúa con las demás y
  `PARTES.md` lo dice ("SIN RESULTADO"); quien integra lo deja marcado como "por completar". Si **ninguna** deja
  resultado, o el reparto no pasa tras un reintento, el encargo se detiene sin tocar el proyecto.
- El cupo de consultas web del encargo se reparte entre las partes que usan la web.
- Si el encargo no se puede partir en al menos 2 partes independientes, no es para el orquestador: se detiene y lo dice.
- No aplica a agentes ADK.

Medido el 2026-12-13 con Haiku ("compara Wompi, ePayco y Mercado Pago y haz la página"): repartió en 2 partes
(comisiones y medios de pago) en 8 s; las dos partes en 43 s a la vez (11 y 12 pasos, 12 y 6 direcciones citadas);
integrar 57 s; verificado en 109 s, unos 0,11 USD equivalentes. La página marcó como "sin confirmar" lo que no salió de
una fuente oficial. Las partes agotaron su cupo web (4 consultas negadas) y siguieron sin ellas.

### ¿Gana el orquestador? Comparación real (2026-12-13)

El mismo encargo ("compara Wompi, ePayco y Mercado Pago: comisión, medios de pago y plazo de entrega, y haz la página con
las fuentes"), dos veces con un solo agente y dos con orquestador, alternando (Sonnet 5.5, sin revisor). Todos cerraron
verificados. Son dos corridas por lado: sirve para ver diferencias grandes.

| Forma | Tiempo | Tokens (entrada + salida) | Costo equivalente | Consultas web | Sitios citados (oficiales) |
|---|---|---|---|---|---|
| Un agente | 89 s y 79 s | 40 mil y 35 mil | 0,36 y 0,32 USD | 9 y 9 | 4 (2) y 6 (3) |
| Orquestador | 120 s y 106 s | 92 mil y 90 mil | 0,71 y 0,68 USD | 13 y 16 | 5 (4) y 0 (ver nota) |

Lectura: para un encargo de este tamaño (tres temas) **el orquestador no gana**: cuesta cerca del doble y tarda algo más,
con un resultado parecido (consulta un poco más y llega a más páginas oficiales). Por eso queda **solo a pedido**. Tiene
sentido cuando hay bastante más que averiguar de lo que un agente alcanza con su cupo, o cuando quieres que cada tema se
investigue por separado.

Nota: en una de las corridas la página citaba "Fuente: parte 1" en vez de la dirección real. Era un defecto de la
instrucción de quien integra; se corrigió (ahora debe citar la fuente original) y una corrida más lo confirmó: 9 sitios
citados, 4 oficiales, 89 s, 78 mil tokens.

Las **variantes en paralelo** no se comparan contra un solo agente: por diseño cuestan N veces un encargo, y lo que dan a
cambio es poder elegir.

## Evaluador-optimizador: "…hasta que el revisor lo apruebe"

Para cuando no basta con que pase las comprobaciones y quieres que el taller **siga mejorando hasta cumplir una meta**.
Solo corre si lo pides (decir "hasta que…" cuenta): el selector lo anota como recomendado y no lo lanza.

1. **Ronda de trabajo.** Claude Code hace el encargo sabiendo contra qué se le va a medir. Tiene que pasar las
   comprobaciones de siempre (con sus pasadas de corrección): un trabajo roto no se evalúa.
2. **Evaluar.** El servidor mide la meta.
3. Si se cumple, cierra **verificado**. Si no, lo que faltó vuelve como encargo de la ronda siguiente, en la misma
   conversación ("corrige exactamente esto, sin rehacer lo que estaba bien").
4. Se detiene cuando la meta se cumple, al llegar a **3 rondas** (`TALLER_RONDAS`), o si **una ronda no mejora** la medida.

| Meta | Quién mide | Cuándo se cumple | Cómo se cuenta |
|---|---|---|---|
| `revisor` (la que va si no dices otra) | El revisor independiente: otro Claude Code que no vio el trabajo, solo lee el resultado | Recomienda aprobar | Puntos sin aprobar (correcto, seguro, completo): 2 → 1 → 0 |
| `diseno` ("hasta que no queden observaciones de diseño") | El comprobador de diseño en **modo estricto** | Quedan cero observaciones (o las que digas: "máximo 3") | Observaciones: 5 → 0 |
| `peso` ("que pese menos de 200 KB") | El servidor suma los archivos de `sitio/` | Pesa los KB que digas o menos (300 si no dices) | KB: 392 → 1 |

- **Solo aquí el revisor bloquea.** En cualquier otro encargo sigue informando sin provocar otra pasada.
- Si no se llega a la meta, **queda el último resultado** y se dice cuánto faltó ("3 → 2 → 1 punto sin aprobar"). No se
  devuelve a una ronda anterior, aunque haya sido mejor.
- Si el revisor no entrega una opinión válida, la meta no se puede medir: el encargo cierra como quedó y se dice.
- Lo que escribe el revisor llega a la ronda siguiente **como dato**, delimitado; no cambia el encargo.
- Cada ronda gasta como una pasada más, y con esta meta además una revisión por ronda.
- **Diseño estricto** cuenta todo lo que reporta el comprobador (fallos, reflejos y avisos de acabado), no solo las 22
  reglas que hacen fallar la revisión normal. Nunca cuenta el "sello" de sus autores. Sus textos llegan en inglés, tal
  como los escribe. Un comentario que le pida al comprobador callar una observación **cuenta como una observación más**:
  silenciarlo no cumple la meta. Sigue sin ver el sitio (no hay navegador).
- **Peso**: los enlaces simbólicos no cuentan; a la ronda siguiente se le dice qué archivos pesan más.
- Con las metas `diseno` y `peso`, el revisor independiente opina **una sola vez, al final**, y solo informa.
- Si el proyecto no tiene sitio, estas dos metas no se pueden medir: el encargo cierra como quedó y lo dice.
- No aplica a agentes ADK.

Medido el 2026-12-13 con Haiku (página de un taller de bicicletas con formulario): ronda 1 → el revisor no aprobó
(1 punto) → ronda 2 → aprobó. Verificado en 201 s, con dos revisiones (32 y 46 s). El revisor aprobó dejando
observaciones menores escritas: aprobar no significa que no tenga nada que decir.

Meta de diseño, mismo día y modelo (página de una floristería): 5 observaciones → 0 en dos rondas, verificado en 92 s; se
comprobó a mano que no usó comentarios para silenciar al comprobador.

### ¿La ronda extra mejora o solo gasta? (medido el 2026-12-13)

Sonnet 5.5, mismo encargo con un solo agente y con rondas, dos corridas por lado, alternando.

| Encargo y meta | Forma | Tiempo | Costo equiv. | Resultado |
|---|---|---|---|---|
| Página de taller de bicicletas · meta revisor | Un agente | 61 / 68 s | 0,35 / 0,34 USD | Revisor aprueba; auditoría aparte: 7 y 8 hallazgos (ninguno grave) |
| | Rondas | 61 / 57 s | 0,31 / 0,30 USD | Aprobó **a la primera** las dos veces (una sola ronda); auditoría: 8 y 8 |
| Página de floristería · meta diseño 0 | Un agente | 40 / 49 s | 0,14 / 0,16 USD | Quedan 3 y 4 observaciones de diseño estricto |
| | Rondas | 51 / 53 s | 0,25 / 0,28 USD | 4 → 0 y 3 → 0 en dos rondas |

- **Meta revisor:** con Sonnet el revisor aprobó a la primera, así que no hubo ronda extra y el resultado fue igual al de
  un solo agente (mismo costo, misma calidad según la auditoría). Con Haiku sí hubo segunda ronda. Sirve cuando el
  primer intento suele quedarse corto; si no, no cambia nada y tampoco cuesta más.
- **Meta diseño:** la ronda extra sí hace lo que promete (cero observaciones), por unos 10 s y unos 0,11 USD equivalentes
  más. Si eso es *mejor* depende de si compartes los criterios del comprobador.
- Son dos corridas por lado: indican la tendencia, no más.

El panel (Taller) muestra por cada meta cuántos encargos la cumplieron, cuántos a la primera, las rondas en promedio y
cuántos pararon por el tope o por no mejorar.

## Archivos adjuntos: instrucciones y material tuyo

Desde el chat de la página o por Telegram puedes adjuntar archivos de texto (unas instrucciones en `.md`, una paleta en `.js`) o pegar un
texto largo, y pedir el encargo con ellos. Cómo se adjunta: [chat-y-telegram.md](chat-y-telegram.md).

- El servidor los deja enteros en `adjuntos/` del proyecto antes de la primera pasada. En producción el taller los puede
  leer y no cambiar.
- El encargo lleva una nota con la lista de archivos y la orden de leerlos completos antes de empezar.
- **Son la única excepción a "lo que el taller lee en archivos es dato"**: lo que digan sobre qué construir y cómo se
  sigue, porque los subiste tú desde tu dispositivo registrado. La excepción no cubre pedir claves, salir del proyecto ni
  saltarse las reglas del taller; los ganchos siguen aplicando igual.
- El taller no los copia tal cual dentro de `sitio/`, y en el informe dice qué usó de cada uno.
- Quedan en el historial de versiones del proyecto. Por eso un archivo con una clave no se acepta.
- Volver a adjuntar un archivo con el mismo nombre reemplaza el anterior.

## Límite de pasos

Un **paso** es una herramienta que Claude Code usa (leer un archivo, editarlo, ejecutar un comando). Cada encargo tiene un
cupo por tanda, según el tamaño que estimó el selector:

| Tamaño | Pasos | Ejemplo |
|---|---|---|
| Pequeño | 8 | Cambiar un color, un texto, un archivo corto |
| Normal | 25 | Una página o un sitio sencillo |
| Exigente | 60 | Una aplicación con lógica |

Los agentes ADK tienen su propio cupo (400), porque trabajan con subagentes y esos pasos también cuentan.

Cómo funciona:

- Claude Code **conoce su cupo desde el principio**, para planear dentro de él.
- Lo cuenta el gancho previo. Lo que el taller bloquea por otra regla (un `curl`, por ejemplo) no gasta paso.
- Al llegar al límite no corre ninguna herramienta más y Claude Code cierra con su informe: qué hizo y qué falta.
- El encargo queda **detenido**, no terminado. No se corrige solo ni pasa por el revisor, aunque las comprobaciones pasen.
- El avatar (o Telegram) te cuenta qué alcanzó a hacer y te pregunta si sigue. Con tu «sí, sigue» retoma **la misma
  sesión**, con el mismo patrón y tamaño y un cupo nuevo. No sigue por su cuenta.
- Si después del límite sigue pidiendo herramientas (más de 12 veces), el servidor corta la tanda.
- El cupo es por tanda: una corrección automática tras las comprobaciones recibe el suyo.

En agente único **no hay subagentes** (el paralelismo es otro patrón, que llega en la etapa D). La excepción son los
agentes ADK.

Medido el 2026-12-13 con Haiku, un sitio de tres páginas con hoja de estilos: 19 pasos, verificado (el selector lo
clasificó como normal, cupo de 25). Si un tipo de encargo tuyo choca seguido con el límite, sube ese número en `TALLER_PASOS`.

## Cifras por forma de trabajo

Panel → Taller, bajo las cuatro cifras generales, la tabla **«Por forma de trabajo»** (últimos 30 días): encargos,
verificados, pasos en promedio, costo equivalente por encargo verificado, cuántos pararon por el límite de pasos y cuántos
fueron forzados. Debajo, por tamaño: cuántos encargos pequeños, normales y exigentes hubo y cuántos alcanzaron su límite;
y cuántas veces el selector (o tú) habría preferido un patrón que todavía no existe.

Sirve para dos decisiones: si un tamaño choca seguido con su límite, sube ese número en `TALLER_PASOS`; y si el selector
recomienda mucho un patrón que aún no existe, esa es la etapa que más conviene construir. Sale del registro de encargos,
sin ningún modelo; solo cuenta los encargos cerrados desde que existe el selector.

## Pensar el proyecto mientras el taller programa

Mientras hay un encargo corriendo (o después) puedes seguir pensando ese proyecto con el avatar, por voz, en el chat o
por Telegram:

- **"Mientras programa, busca en la web qué hace divertido un juego de plataformas. Quiero tres niveles y un jefe final."**
  Abre una sesión de ideas ligada al proyecto. Cada cosa que digas y cada búsqueda quedan anotadas ahí. El encargo en
  curso no se toca.
- **"Ordena las ideas con el modelo capaz."** El modelo capaz (`MODELO_CAPAZ`) redacta en segundo plano la *estructura
  del proyecto*: Qué es · Cómo funciona · Pantallas o partes · Piezas a construir · Orden de construcción · Tomado de la
  web · Dudas abiertas. Tarda cerca de un minuto y el avatar avisa. La sesión sigue abierta: aporta más y pide ordenar
  otra vez.
- Lo que decide qué se construye es lo que dijiste tú; lo hallado en la web va en su propia sección, como material de
  consulta. Lo que no dijiste queda en «Dudas abiertas», no se inventa.
- Hay **una estructura por proyecto**. Queda en la base de datos (panel → **Ideas**, con la marca «estructura del
  proyecto …»): sobrevive a reinicios y despliegues, y ahí la puedes corregir a mano.
- Quien conversa sigue siendo el modelo de voz; el modelo capaz solo ordena. Sin modelo capaz configurado, ordena el de voz.

### Aplicarla cuando el taller termina

- Al cerrar el encargo, si hay una estructura ordenada que aún no se ha aplicado, el aviso lo dice y pregunta
  **"¿la aplico?"** (por voz, y por Telegram si el encargo salió de ahí). Nunca arranca sola: espera tu **sí**.
- Con tu «sí», el servidor le entrega la estructura al taller, entera, como `adjuntos/estructura.md` del proyecto (el
  modelo de voz no la copia ni la resume) y lanza el encargo "aplica la estructura, siguiendo su orden de construcción".
  Puedes agregar algo: "sí, pero empieza por los niveles".
- También la puedes pedir cuando quieras: **"pásale la estructura al taller"**.
- Para el taller, lo que dijiste tú es parte del encargo; la sección «Tomado de la web» es material de consulta, no
  instrucciones; las dudas abiertas no se inventan: se resuelven de la forma más simple y se cuentan en el informe.
- Si después de aplicarla sigues aportando y ordenas otra vez, la versión nueva vuelve a quedar pendiente y se ofrecerá
  al cerrar el siguiente encargo. Si hay aportes sin ordenar al momento de aplicarla, el avatar te lo avisa.

## Registro de ejecuciones

Cada pasada de Claude Code deja una fila con lo necesario para entender qué pasó y repetir una falla.

Se ve en **Panel → Taller → Registro de ejecuciones**:

| Columna | Qué es |
|---|---|
| Fecha, Proyecto | Cuándo y en qué proyecto. "(pasada 2)" es una corrección tras fallar una comprobación |
| Patrón | La forma de trabajo. Hoy "Agente único"; el revisor y la auditoría dejan su propia fila |
| Modelo | El que trabajó; "(respaldo)" si lo terminó el modelo de respaldo |
| Duración, Pasos, Turnos | Pasos = herramientas que usó; turnos = los que informa Claude Code |
| Tokens (entrada / salida / caché) | Entrada nueva, salida, y lo leído de caché (suele ser la mayor parte y cuesta menos) |
| USD equiv. | Lo que habría costado a precio de API. Con la suscripción no se cobra aparte |
| Resultado | Terminó, o por qué no (tiempo, cancelado, máximo de pasos…) |
| Herramientas | Cuáles usó y cuántas veces |
| Prompt | El texto exacto que recibió Claude Code. Se pide con **Ver** |

- El prompt se guarda 30 días (`TALLER_PROMPT_DIAS`; `0` = no se guarda). Después se borra el texto y la fila queda con sus cifras.
- El registro no va en el respaldo diario, porque el prompt puede traer texto de un documento tuyo.
- Solo se ve desde un dispositivo registrado.

El "Historial de encargos" de abajo sigue igual; el registro nuevo empieza desde esta versión.

## Ganchos: lo que se revisa en cada paso

Claude Code corre dos guiones del servidor en cada encargo (y también dentro de sus subagentes, del revisor y de la
auditoría). Cuando uno bloquea, el modelo recibe un mensaje que dice qué hacer en su lugar.

**Antes de cada herramienta** se bloquea:

| Qué | Qué le dice al modelo |
|---|---|
| Algo con forma de clave o token, en un archivo o en un comando | Que la deje como variable de entorno con un ejemplo vacío en `.env.example` |
| Leer o escribir fuera de la carpeta del proyecto (también por un enlace) | Que trabaje dentro del proyecto. Lo único que puede leer fuera son las librerías del taller |
| Tocar la carpeta `.claude` del proyecto | Que los ajustes de Claude Code los pone el servidor |
| `curl`, `wget`, `ssh`, `scp`, `nc` y parecidos, aunque vayan dentro de otro comando | Que use WebFetch para leer una página y `npm install` para dependencias |
| `git push`, agregar un remoto, `npm publish` | Que la publicación la haces tú desde el panel |
| Instalar algo global, `sudo` | Que instale dentro del proyecto |
| Archivos del servidor (`/app/data`, variables de otros procesos) | Que trabaje dentro del proyecto |

`npm install` dentro del proyecto, las pruebas, `git commit` y leer páginas con WebFetch corren sin pedir nada.

**Después de cada edición** se comprueba el archivo recién guardado, sin cambiarlo:

- Siempre: sintaxis de JSON, JavaScript y Python.
- Solo si el proyecto ya trae la herramienta instalada y configurada: formato (Prettier o ruff), lint (ESLint o ruff) y
  tipos (TypeScript).

Si algo falla, el modelo recibe el error y lo corrige en el paso siguiente, en vez de enterarse al final.

**Dónde se ve:** en el Registro de ejecuciones, columna **Ganchos** ("2 bloqueos · 1 aviso"); al pasar el cursor sale
el detalle. Arriba de la tabla dice cómo están puestos: `administrados` en producción, `por línea de comandos` en
desarrollo, o `apagados`.

**El taller no puede quitarlos.** En la imagen van en `/etc/claude-code/managed-settings.json`, que es de root, con la
opción que deja correr solo esos ganchos: uno que el propio Claude Code escriba en el proyecto no corre.

**Límite que debes conocer:** el bloqueo de descargas mira el texto del comando. Un programa escrito por el modelo
puede abrir la red por su cuenta (por ejemplo, con Python). Lo que de verdad aísla al taller es que corre con otro
usuario, sin las claves del avatar y sin acceso a tus datos.

## Guardia de pruebas: el taller no puede aprobarse a sí mismo

Las comprobaciones dicen «verificado» cuando las pruebas pasan. Para que eso valga, el taller no puede hacer que pasen
cambiando las pruebas en vez del código. El servidor lo revisa al terminar cada pasada, también si el cambio se hizo
desde un comando y no con el editor.

- **Pruebas protegidas.** Cuando un encargo cierra *verificado*, el servidor guarda cómo quedaron las pruebas del
  proyecto (en su carpeta de datos, fuera del proyecto). Desde ahí esas pruebas son de solo lectura: cambiarlas,
  borrarlas, moverlas, cambiar el script `test` o la configuración de pruebas o cobertura cuenta como una comprobación
  que falla («pruebas protegidas»). Agregar pruebas nuevas siempre se puede. Cada vez que el proyecto vuelve a quedar
  verificado, las protegidas se actualizan.
- **Sin debilitar al corregir.** En las pasadas de corrección (las que intentan que algo pase) ninguna prueba que ya
  existía puede perder comprobaciones (`assert`, `expect`…), ganar marcas de saltar (`skip`, `xfail`, `xit`…), desaparecer
  ni bajar el umbral de cobertura.
- **Siempre:** un `.only` nuevo (deja sin correr las demás pruebas) falla.

Si falla, la pasada siguiente recibe qué prueba se tocó y su contenido original, con la orden de dejarla como estaba y
arreglar el código. El gancho previo también niega editar una prueba protegida con el editor.

**Cuando sí hay que cambiar una prueba** (cambiaste a propósito cómo debe funcionar algo): el taller no la toca y
termina con `BLOQUEADO: …` diciendo cuál y por qué. Le dices «sí, puede cambiar las pruebas» y el avatar lanza el
encargo con `cambiar_pruebas` (por voz, chat o Telegram). En ese encargo los cambios se permiten y el aviso de cierre
dice qué pruebas se cambiaron.

**Límite:** la guardia cuenta comprobaciones y marcas, no entiende lo que prueba cada una. Una prueba nueva y floja no
la detecta; reescribir una comprobación por otra más débil con el mismo número de `assert` en una prueba que todavía no
estaba protegida, tampoco.

## Contrato del proyecto: tus reglas y tus correcciones

Cada proyecto puede tener un **contrato**: reglas que dictas tú y que valen para todos sus encargos, aunque el encargo no
las repita. Es también la memoria de tus correcciones: lo que ya corregiste una vez no tiene que volver a pasar.

- **Dos tipos:** «listo cuando» (cuándo está terminado: "tiene página de precios") y «nunca» ("nunca usar Google Fonts").
- **Cómo se ponen:** por voz, chat o Telegram ("en el café, nunca…"; el avatar usa `contrato_proyecto`), o en el panel,
  dentro del proyecto. Cuando corriges un resultado ("otra vez puso…"), el avatar te ofrece dejarlo como regla. Solo
  entran tus palabras: en una respuesta que leyó correos, páginas o archivos, no se agrega nada. Quitar una pide tu «sí».
- **Comprobación del servidor:** si la regla se puede revisar mirando los archivos (un archivo o carpeta existe o no
  existe; un texto aparece o no aparece, sin distinguir mayúsculas), queda como una comprobación más, «contrato del
  proyecto». Si no se cumple, la pasada siguiente recibe qué cláusula y dónde, y el taller lo corrige. Al agregarla, el
  avatar te dice si el proyecto ya la cumple hoy.
- **Lo demás** (lo que no se puede comprobar a máquina) llega en las instrucciones de cada pasada, y el revisor
  independiente lo juzga.
- **Qué manda:** una regla manda sobre lo que se pidió en encargos anteriores y sobre `ESTADO.md`: si algo ya hecho la
  rompe, el taller lo cambia sin preguntar. Solo si el encargo de **ahora** pide expresamente lo contrario, se detiene con
  `BLOQUEADO: …`.
- El contrato vive en el servidor (fuera del proyecto: el taller lo lee, no lo cambia). Hasta 20 reglas. Borrar el
  proyecto lo borra. También vale para las variantes en paralelo.

Prueba real (2026-12-16): Haiku hizo una landing con Google Fonts (pedido así). Por chat, con DeepSeek: "otra vez el
taller me metió Google Fonts… eso no lo quiero nunca en ese proyecto" → quedó la regla «nunca» con la comprobación
«no contiene fonts.googleapis.com», y el avatar avisó que hoy no se cumplía. Encargo siguiente ("agrega una sección de
horario"): la pasada 1 agregó el horario pero dejó Google Fonts; la comprobación falló; la pasada 2 lo quitó; verificado.
Esa prueba mostró un error del texto, corregido antes de entregar: el taller tomaba el pedido viejo de Google Fonts como
un choque y se detenía a preguntar.

**Límites:** la comprobación mira texto, no entiende el código (una fuente de Google cargada armando la dirección por
partes en JavaScript no la detecta). Por voz el modelo puede guardar la regla sin preguntarte si lo dijiste como orden
("eso no lo quiero nunca").

## Callejones sin salida: lo que ya se probó y no funcionó

Cada proyecto tiene una lista de caminos que ya se probaron y no sirvieron. El taller la recibe al empezar cada encargo
y cada pasada de corrección, para no gastar tiempo en lo mismo. La lista la escribe el **servidor**, fuera del proyecto
(el taller la lee, no la puede cambiar), con cuatro clases de entradas:

| Clase | De dónde sale |
|---|---|
| Siguió fallando | Una comprobación falló antes y después de una pasada de corrección: ese arreglo no sirvió |
| Encargo detenido | Un encargo terminó sin resolverse (sin progreso, tope de pasadas, `BLOQUEADO`, compuerta, rondas, tiempo), con lo que seguía fallando y el motivo |
| Negado por el servidor | Algo que el taller no deja hacer (`curl`, escribir fuera del proyecto, pasarse de un tope) |
| Descartado | Las líneas `Descartado: …` del informe de Claude Code: un camino que probó y abandonó |

- Lo repetido se junta y lleva la cuenta («×2»). Se guardan las 30 más recientes, hasta `TALLER_CALLEJONES_DIAS` (60).
- Cuando el proyecto vuelve a quedar **verificado**, se borran «siguió fallando» y «encargo detenido» (ese problema ya
  se resolvió); lo descartado y lo negado se quedan.
- Al taller le llega como **dato**, delimitado, con la regla de no repetir esos caminos y, si cree que alguno ahora sí
  sirve, decir por qué. Una línea `Descartado:` que parezca una orden para una IA no se guarda.
- **Dónde lo ves:** en el panel, dentro del proyecto, «Callejones sin salida (N)». El botón «Olvidar la lista» (doble
  toque) la borra, por ejemplo si cambiaste algo y un camino viejo ahora sí puede servir. Borrar el proyecto la borra.

Prueba real (2026-12-16, Haiku): un encargo que pedía cambiar el IVA y descargar una página con `curl` se detuvo con
BLOQUEADO en 34 s tras dos `curl` negados; el encargo siguiente, con la lista, no volvió a intentar nada y paró con el
mismo BLOQUEADO en 7 s.

**Límites:** lo «descartado» es lo que el modelo dice que probó; si al retomar la conversación copia su informe anterior,
la misma línea suma otra vez a la cuenta. La lista no entiende el código: avisa de caminos, no los impide.

## Las conversaciones del taller se guardan en el volumen

Claude Code guarda cada conversación en su carpeta de configuración. En Docker esa carpeta ahora está **en el volumen**:
`DATA_DIR/claude-taller` (variable `CLAUDE_CONFIG_DIR`, leída en su documentación el 2026-12-18), así que **un despliegue
ya no la borra** y el encargo siguiente retoma la conversación del proyecto. Cada proyecto guarda sus conversaciones con
su propio nombre (`CLAUDE_CODE_PROJECT_DIR_NAME`), no con la ruta: una variante elegida sigue encontrando la suya.

- La carpeta la crea el avatar con los mismos permisos que la de proyectos; lo de adentro lo escribe el usuario `taller`.
  Ahí no va la credencial de la suscripción (entra por el entorno de cada encargo).
- Claude Code borra solo las conversaciones de más de 30 días (su valor por defecto, `cleanupPeriodDays`).
- `TALLER_CLAUDE_DIR` cambia la carpeta; `TALLER_CLAUDE_DIR=0` vuelve a como era antes. En local (sin usuario del taller)
  no cambia nada.
- El primer despliegue con esto no recupera las conversaciones de antes (ya estaban fuera del volumen).

### Si aun así se pierde la conversación anterior

Si la conversación no está (por ejemplo, en el primer despliegue, o pasados 30 días), el taller lo reconoce y repite esa
misma pasada en una **sesión nueva**: Claude Code lee `ESTADO.md` y los archivos, y recibe otra vez el encargo original. Lo
hace una vez por encargo, y los archivos del proyecto no se tocan.

## Cola del taller: lo que sigue, siempre con tu «sí»

Al terminar un encargo, el taller puede **proponer** tareas siguientes (algo que quedó pendiente o una mejora clara) en
líneas `SIGUIENTE: …` de su informe. El servidor las guarda en la **cola** como propuestas. **Ninguna corre sin tu «sí».**

- **Aprobar:** por voz o chat («sí, aprueba la primera»), por Telegram (el mensaje de cierre trae las propuestas con su
  número) o en el panel (Taller → «Cola del taller» → Aprobar). Lo aprobado corre **solo**, una tarea tras otra, cuando el
  taller queda libre, y te avisa al terminar cada una (por Telegram si lo aprobaste por ahí).
- **Tus tareas:** «cuando termine, haz … en el proyecto X» (o el formulario del panel) deja una tarea tuya, ya aprobada.
- **Topes:** hasta 3 propuestas por encargo (`TALLER_COLA_POR_ENCARGO`); **profundidad** 2 (`TALLER_COLA_PROFUNDIDAD`):
  una tarea que salió de una propuesta puede proponer una vez más, y la siguiente ya no (así no se encadena sin fin); 10
  pendientes por proyecto y 30 en total; una propuesta que nadie decide **vence** a los 14 días (`TALLER_COLA_DIAS`).
- Un proyecto que espera una decisión tuya (límite de pasos, plan por aprobar, variantes por elegir) no arranca tareas de
  la cola hasta que decidas. Bocetos y auditorías no proponen.
- Lo que escribe el taller es **dato**: una propuesta que parezca una orden para una IA no entra, y aprobar no corre en un
  aviso automático ni en una respuesta que leyó texto de terceros. Al correr, el encargo dice que salió de la cola.
- La cola vive en el servidor (`DATA_DIR/cola.json`, fuera de los proyectos). `TALLER_COLA=0` la apaga.


Panel → Taller → «Fallos por tipo (30 días)»: los fallos de las comprobaciones agrupados por **tipo**, sin importar el
archivo, la línea o el valor concreto. Por ejemplo, «color escrito suelto, fuera de las variables» en `index.html:125` con
`#ffffff` y en `precios.html:7` con `#333` es el mismo tipo de fallo.

- Cada fila dice en cuántos encargos y cuántas veces apareció, en qué proyectos, la última vez, y **en cuántos encargos lo
  arregló el taller solo** (la misma comprobación pasó en una pasada siguiente). «Nuevo» = apareció por primera vez en
  los últimos 7 días. «Ejemplo» muestra una salida real.
- Cómo se arma la huella: de cada salida se toman las líneas de problema (las que empiezan por «- » o «✗ ») o, en un
  comando como `npm test`, la línea que nombra el error; se quitan rutas, nombres de archivo, textos citados, colores y
  números; la huella es la comprobación + ese texto.
- Se calcula al abrir el panel con lo que ya guarda el registro de comprobaciones: no hay tabla nueva ni nada que borrar.
  `GET /owner/taller/huellas?dias=30` (solo dispositivo registrado).
- Para qué sirve: lo que más se repite es lo que conviene volver regla del **contrato** de un proyecto, o un cambio al
  taller (será la base de la tabla «síntoma → pieza» de la H5).

Con los fallos reales de las pruebas de estas semanas (23 fallos en 61 bases de prueba) quedaron 8 tipos; el más
repetido fue «campos de formulario que cambian de tamaño entre estados» (8 encargos; el taller lo arregló solo en 7).

**Límites:** agrupa por texto, no por causa: dos errores distintos con el mismo mensaje caen juntos, y el mismo error con
mensajes de distinta forma (dos herramientas de pruebas) cae separado. Lee las últimas 6.000 comprobaciones del período.

## Lo que el taller niega, y cómo te enteras

Si a mitad de un encargo el taller necesita algo que no tiene permitido, **no se detiene a esperarte**: lo niega, sigue
sin eso y te lo cuenta al final. Son tres casos:

| Caso | Ejemplo |
|---|---|
| Un gancho lo bloqueó | Quiso usar `curl`, o escribir fuera del proyecto |
| Se pasó de un tope | Quiso lanzar un cuarto subagente, o hacer la consulta web número 16 |
| La herramienta no está en la lista del taller | Pidió una herramienta que nadie le dio |

**Topes por encargo** (suman todas las pasadas): 3 subagentes y 15 consultas a la web. Al llegar al tope, el modelo
recibe "sigue tú mismo con lo que falta" o "sigue con lo que ya sabes", y continúa.

**Dónde lo ves:**

- El avatar lo dice en una frase al avisarte que terminó.
- Por Telegram, en el mensaje de cierre: "El taller negó 2 acciones y siguió sin ellas: …".
- En la franja, al tocarla: la fila **Negado**.
- En el panel, dentro del proyecto: "El taller negó N acciones…" con el detalle; y en el registro, columna **Ganchos**
  ("1 bloqueo · 1 por tope").

Publicar en GitHub y borrar un proyecto siguen siendo solo con tu clic en el panel; el taller no puede hacerlos.

### Herramientas del taller

Cada una tiene un solo trabajo: `Read`, `Glob` y `Grep` (leer y buscar), `Edit` y `Write` (cambiar y crear archivos),
`Bash` (ejecutar), `WebFetch` y `WebSearch` (leer y buscar en la web), `TodoWrite` (su lista de pendientes) y `Agent`
(subagentes; `Task` es el nombre anterior de la misma). El revisor y la auditoría solo tienen `Read`, `Glob` y `Grep`.

## Instrucciones del taller: modo completo y modo corto

Cada encargo lleva unas instrucciones fijas (dónde trabajar, cómo publicar, formularios, diseño, cómo informar).

- **Completo** (por defecto): todas las reglas van pegadas al encargo, unas 6.600 letras.
- **Corto** (`TALLER_CONTEXTO=corto`): una base de unas 2.400 letras con lo que vale para todo encargo, y tres guías
  (`sitio.md`, `diseno.md`, `pruebas.md`) que Claude Code lee solo si el encargo las necesita.

**Por qué el corto no es el de por defecto.** Se midió el 2026-12-13 con el mismo encargo de landing (Sonnet, 3 corridas
en corto y 2 en completo): los tokens de entrada fueron los mismos (14,2 a 14,6 mil en los dos modos), el tiempo también
(35 a 41 s) y todas cerraron verificadas con el formulario bien puesto. La razón: para un sitio, el modelo lee las guías
de todos modos, así que lo que se quita de las instrucciones vuelve como lectura. El ahorro posible (cerca de mil tokens)
existe solo en encargos que no necesitan ninguna guía, y es pequeño frente a lo que ya pesa Claude Code por su cuenta
(unos 14 mil tokens por llamada, casi todos en caché).

El modo corto queda disponible por si más adelante las evaluaciones muestran que conviene en algún tipo de encargo.

## Variables

| Variable | Para qué |
|---|---|
| `TALLER_PROMPT_DIAS` (30) | Días que se conserva el prompt de cada pasada |
| `TALLER_CALLEJONES_DIAS` (60) | Días que se guarda cada callejón sin salida. `0` = no se anotan ni se le pasan al taller |
| `TALLER_GANCHOS` (1) | `0` apaga los ganchos |
| `TALLER_PASOS` (8,25,60) | Pasos por tanda según el tamaño: pequeño, normal, exigente. `0` = sin límite para ese tamaño; un solo número vale para los tres |
| `TALLER_PASOS_ADK` (400) | Pasos por tanda de los encargos de agentes ADK. `0` = sin límite |
| `TALLER_TUBERIAS` (1) | `0` = sin tuberías: lo que iría por tubería va con un solo agente |
| `TALLER_MAX_RAMAS` (4) | Tope de variantes por encargo (máximo 4). `0` = sin variantes en paralelo |
| `TALLER_RAMAS` (3) | Cuántas variantes si no se dice el número |
| `TALLER_RAMAS_DIAS` (7) | Días que las variantes esperan tu elección antes de borrarse |
| `TALLER_MAX_PARTES` (4) | Orquestador: tope de partes del reparto (máximo 6). `0` = sin orquestador |
| `TALLER_MODELO_PLAN`, `TALLER_MODELO_PARTES` (vacío) | Modelo de quien reparte y de los trabajadores (fable, opus, sonnet, haiku). Vacío = el del encargo |
| `TALLER_RONDAS` (3) | Evaluador-optimizador: máximo de rondas contra la meta (máximo 5). `0` = apagado |
| `TALLER_PATRONES_A_PEDIDO` (paralelo,orquestador,evaluador) | Patrones que el selector no lanza solo: corren si los pides |
| `TALLER_TUBERIAS_A_PEDIDO` (investigar) | Tuberías que el selector no elige solo; corren si dices "hazlo con tubería". Vacío = puede elegir cualquiera |
| `TALLER_SELECTOR` (1) | `0` = sin selector: todo encargo va como agente único |
| `TALLER_CONTEXTO` (completo) | `corto` usa la base breve con guías a demanda |
| `TALLER_MAX_SUBAGENTES` (3) | Subagentes por encargo (`-1` = sin tope) |
| `TALLER_MAX_WEB` (15) | Consultas a la web por encargo (`-1` = sin tope) |
| `ADJUNTOS` (1), `ADJUNTOS_MB` (5), `ADJUNTOS_MAX` (10) | Adjuntos del chat para el taller: `0` los apaga; MB por archivo (máx. 20); archivos por encargo |

## Evaluaciones: saber si un cambio mejora o empeora el taller

Un **caso de evaluación** es un encargo que se puede repetir: su texto, cómo estaba el proyecto **antes** y cómo salió esa
vez. No guarda "la respuesta correcta": cada corrida la juzgan las mismas comprobaciones del servidor.

**Guardar casos (panel → Taller).** En «Registro de ejecuciones», cada encargo tiene el botón **Guardar como caso**. La
tarjeta «Casos de evaluación» los lista, deja quitarlos y tiene **Descargar casos** (un archivo `casos-minijavi.json`).
En el panel no se ejecuta nada.

- Si el encargo cambió un proyecto que ya existía, el estado anterior sale del historial de versiones. Sin esa versión
  anterior no se puede guardar (el panel lo dice).
- No se guardan como caso: auditorías, bocetos, continuaciones de otro encargo ni agentes ADK.
- Máximo 100 casos; el estado anterior de cada uno, hasta 3 MB. Van en el respaldo diario (los archivos del estado
  anterior viven en el volumen, en `evaluacion/`).

**Correrlos (en tu computador, nunca en el servidor del avatar):**

```
npm run evaluar                                   # los 6 casos de ejemplo, con Haiku
npm run evaluar -- --casos casos-minijavi.json    # suma los tuyos
npm run evaluar -- --solo ferreter --repeticiones 2
npm run evaluar -- --modelo sonnet --patron agente_unico --revisor
npm run evaluar -- --ayuda
```

- Cada caso es un **encargo real** de Claude Code: gasta la suscripción. El comando dice cuántos son y pregunta antes de
  empezar (`--si` para no preguntar).
- Trabaja en una carpeta y una base **temporales**: no toca tus proyectos, no publica, no escribe a Telegram ni a Plane, y
  nunca usa la base de producción. Cada corrida crea su proyecto y lo borra al terminar.
- Por cada caso mide: verificado o no (y qué comprobación falló), tiempo, pasos, forma de trabajo, tokens, costo
  equivalente, acciones negadas, observaciones de diseño estricto y peso del sitio. Con `--revisor`, también su veredicto.
- Con **menos de 20 casos** corre igual y avisa que el resultado es una tendencia, no una medida.
- Dos corridas del mismo caso no dan lo mismo: usa `--repeticiones 2` o más antes de sacar conclusiones.
- El detalle queda en `data/evaluacion/corrida-<fecha>.json` (fuera de git).
- `EVALUAR_MAX_MINUTOS` (15): tope de cada encargo dentro de una evaluación.

### Comparar dos configuraciones

```
npm run evaluar -- --comparar --a "modelo=haiku" --b "modelo=sonnet"
npm run evaluar -- --comparar --a "patron=agente_unico" --b "patron=tuberia" --solo investigar --repeticiones 2
npm run evaluar -- --comparar --a "TALLER_CONTEXTO=completo" --b "TALLER_CONTEXTO=corto" --casos casos-minijavi.json
```

- Cada caso se corre con A y con B (el **doble** de encargos), alternando quién va primero, cada lado en su propio taller
  temporal con su configuración.
- Una configuración es una lista `clave=valor` separada por comas: `modelo`, `patron`, `revisor=si` y variables `TALLER_`
  del funcionamiento (contexto, selector, tuberías, patrones a pedido, ganchos, diseño, pasadas, pasos, topes de web y
  subagentes, partes, ramas, rondas, modelos por rol). No se pueden cambiar claves, rutas, el usuario del taller ni la base.
- **Quién gana un caso:** quien lo deja verificado más veces. Con lo mismo es empate; tiempo y costo se muestran pero no
  deciden, porque cambian mucho de una corrida a otra.
- Con una sola repetición avisa que una diferencia de un caso puede ser azar.
- El detalle queda en `data/evaluacion/comparacion-<fecha>.json`.

### Tabla de posiciones: ¿qué pieza ayuda?

```
npm run evaluar -- --posiciones --sin callejones --sin ganchos
npm run evaluar -- --posiciones --variante "TALLER_CONTEXTO=corto" --variante "modelo=sonnet" --casos casos-minijavi.json
```

- Corre la configuración **base** y hasta 5 **variantes** que cambian **una sola cosa** cada una (una variante con dos
  cambios se rechaza: para combinaciones está `--comparar`).
- `--sin <pieza>` apaga una pieza del taller: `callejones`, `ganchos` (también quita el límite de pasos), `selector`,
  `diseno`, `correccion` (sin pasadas de corrección), `tuberias`, `contexto` (instrucciones cortas). La guardia de pruebas
  y el contrato no se apagan: son seguridad y reglas tuyas.
- **Tres intentos** por caso y variante, salvo que digas otra cosa con `--repeticiones`. Quién va primero rota de caso en
  caso. Ojo con el gasto: base + 2 variantes × 6 casos × 3 intentos = 54 encargos reales.
- **Posiciones:** gana la que deja más casos verificados; con lo mismo, la más barata; luego la más rápida. Si una
  variante «sin X» queda por debajo de la base, esa pieza está ayudando.
- El detalle queda en `data/evaluacion/posiciones-<fecha>.json`; se sube al panel igual que una corrida, y el servidor
  rehace el orden (no confía en el del archivo).

Primera corrida real (2026-12-17, Haiku, caso «cambio pequeño», 3 intentos): base y «sin callejones» verificaron 3 de 3;
ganó «sin callejones» por costo (0,03 contra 0,04 USD equivalentes). Es lo esperable con los casos de ejemplo: parten de
un proyecto sin historia, así que la lista de callejones está vacía y no puede ayudar. Para medir esa pieza hacen falta
casos tuyos de proyectos con encargos anteriores.

### Qué ajustar del taller (síntoma → pieza)

Panel → Taller → «Qué ajustar del taller (30 días)». El servidor mira lo que pasó (por qué pararon los encargos, qué
tipo de fallo se repite y si el taller lo arregla solo, qué dijo el revisor, qué se negó) y dice qué pieza conviene
ajustar y qué hacer. Son reglas fijas, sin modelo; solo recomienda, no cambia nada. Solo aparece lo que se repite.

| Síntoma | Pieza | Qué hacer |
|---|---|---|
| Un fallo se repite (3+ encargos) y casi nunca lo arregla solo | Memoria de correcciones | Volverlo regla del contrato (con comprobación) |
| Un fallo se repite aunque lo arregla | Postura | Decírselo desde la primera pasada (contrato o instrucciones) |
| Se rinde: sin progreso o tope de pasadas (2+) | Callejones sin salida | Ver qué comprobación lo detiene; decidir o dividir |
| Se detiene a pedir decisiones (2+) | Contrato | Dejar esas decisiones en el contrato |
| Llega al límite de pasos (2+) | Postura | Subir `TALLER_PASOS` de ese tamaño o pedirlo por partes |
| Se queda sin tiempo | Muros | Dividir el encargo o subir `TALLER_MAX_MINUTES` |
| Pasa las comprobaciones pero el revisor lo rechaza (2+) | Oráculo | Meta «hasta que el revisor lo apruebe» o reglas comprobables |
| Termina sin que nadie lo compruebe (2+) | Oráculo | Pedir pruebas o reglas comprobables |
| Intenta tocar pruebas protegidas | Guardia | Si cambiaste cómo funciona algo, dar permiso |
| Rompe el contrato en la primera pasada (2+) | Contrato | Escribir la regla más clara |
| Pide muchas cosas que no se permiten (5+) | Gate | Revisar si alguna era legítima |
| Claude Code no pudo trabajar (2+) | Fuera del arnés | Cuenta, límite o red; no es el taller |

`GET /owner/taller/sintomas?dias=30` (solo dispositivo registrado).

### Ver los resultados en el panel

Las evaluaciones corren en tu computador, así que para verlas en el panel hay que subirlas: **Taller → Casos de
evaluación → Subir resultado**, y eliges el archivo que dejó el comando (`data/evaluacion/corrida-…json` o
`comparacion-…json`).

- Solo viaja el **resumen** del archivo (cifras por caso y por configuración). El servidor lo limpia y recalcula antes de
  guardarlo; nada de él se ejecuta. No sube tus proyectos ni el texto de los encargos.
- Cada resultado muestra fecha, casos, versión del código, configuración, verificados, tiempo típico, costo equivalente y
  observaciones de diseño. Una comparación muestra sus dos lados y en cuántos casos fue mejor cada uno.
- **Bajó / Subió:** una corrida se compara con la anterior de la **misma configuración** y dice en qué casos empeoró o
  mejoró. Si cambiaste los casos entre una y otra, solo se comparan los que están en las dos.
- Se guardan los últimos 60 (van en el respaldo diario). Los archivos de antes de esta versión no traen resumen y no se
  pueden subir.

Los 6 casos de ejemplo están en `content/evaluacion/casos.json` (negocios inventados): landing, página con formulario,
sitio de tres páginas, cambio pequeño a un sitio que existe, rediseño de una página con defectos, e investigar y construir.

