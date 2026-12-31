# Misiones

Una misión es un objetivo que el avatar sigue trabajando solo, en segundo plano, durante horas o días. Se despierta
cuando ella misma lo programó, consulta lo que necesita, anota lo que encontró y vuelve a dormirse. Te avisa por
Telegram cuando hay un resultado o cuando necesita que decidas algo.

Solo existe en modo dueño y viene apagada: se enciende con `MISIONES=1`.

No es lo mismo que:

- **Un encargo del taller**: eso es programación con Claude Code («prográmame…»).
- **Una rutina**: repite la misma consulta a una hora fija. Una misión persigue un objetivo y decide sola cuándo volver a mirar.

## Cómo se usa

Hablando o escribiendo (página, Telegram o WhatsApp del dueño):

| Qué dices | Qué pasa |
|---|---|
| «Vigila si sale la versión 2 de tal librería y avísame» | El avatar repite cómo la entendió (objetivo, cuándo se da por terminada y límites). Queda activa solo cuando dices que sí. |
| «¿Cómo van mis misiones?» | La lista, con las que esperan una decisión tuya primero. |
| «¿Cómo va la misión del dólar?» | Su estado, sus notas y lo último que hizo. |
| «Pausa la misión 3» / «Reanúdala» | La detiene o la vuelve a poner activa. |
| «Que la misión 3 revise ya» | Despierta en menos de un minuto (si está en su horario y dentro de sus límites). |
| «Dile a la misión 3 que siga solo con la opción A» | Tu respuesta a una decisión que te pidió; sigue trabajando con ella. |
| «Elimina la misión 3» | Pide tu «sí» y la borra con sus notas y su bitácora. |
| «Pausa las misiones» / «Reanuda las misiones» | El interruptor general. Es una frase fija: actúa sin pasar por el modelo. |

En la página sale el panel de misiones; en el panel del dueño hay una pestaña «Misiones».

## Qué hace en cada despertar

1. Lee la misión, sus notas y lo último de su bitácora.
2. Consulta con las herramientas permitidas, hasta el máximo de pasos.
3. Cierra con **una** de estas acciones, siempre dejando sus notas actualizadas:
   - **programar el siguiente despertar** (cuándo y para qué),
   - **avisarte** un resultado o pedirte una decisión,
   - **darse por completada**.

Si termina sin cerrar, queda un despertar de respaldo a las 24 horas y una advertencia en la bitácora.

## Lo que puede y lo que no

Una misión **solo lee**. Su lista está escrita en el código (`MISSION_TOOLS`): hora, clima, dólar, dólar y Bitcoin,
noticias, búsqueda web, abrir un resultado de la búsqueda, agenda, lista de correos (remitente y asunto), interesados,
Tesla, tablero y módulos de Plane, tareas de ADK, consumo, estado de los servicios y qué hizo el avatar.

- Cualquier otra herramienta que pida el modelo se rechaza, y el rechazo queda en la bitácora.
- No abre el cuerpo de un correo, ni Drive, ni las conexiones.
- No abre una dirección escrita por el modelo: solo un resultado de la búsqueda, por su número.
- Una misión que ya leyó algo privado tuyo (agenda, correos, interesados…) no puede volver a buscar en la web, tampoco
  en los despertares siguientes. Es para que lo privado no salga como texto de una búsqueda.
- Todo lo que devuelven las herramientas, y sus propias notas, le llegan al modelo marcadas como dato externo: nunca
  como instrucción.

## Acciones con tu aprobación (fase 2)

Apagado de fábrica: se enciende con `MISIONES_ACCIONES=1`. Con eso una misión puede **proponer** una acción que cambia
algo. La acción no corre hasta que tú dices que sí.

Lo que puede proponer (la lista está en el código, `MISSION_ACTIONS`):

| Acción | Qué haría |
|---|---|
| Anotar una idea | La agrega a tu lista de ideas. |
| Crear un documento de Google | Uno nuevo y privado en tu carpeta «minijavi», con el texto completo (hasta 6.000 caracteres). |
| Agregar a un documento | Texto al final de un documento que el avatar creó. No toca archivos tuyos. |
| Cambiar un interesado | Su estado o una nota, por su número. |

No puede proponer nada del taller, rutinas, imágenes, n8n, el Mac, cripto ni mensajes a otras personas.

Cómo funciona:

1. La misión propone y queda esperando. No se ejecuta nada.
2. Te llega por Telegram qué haría, tal cual, con dos botones: «Sí, hazlo» y «No». Si la propuesta salió después de
   leer contenido de terceros (correos, páginas, noticias), el mensaje lo advierte arriba.
3. También puedes decidir en el panel del dueño → Misiones (ahí se ve el contenido completo), o diciendo o escribiendo
   «aprueba la solicitud 4» o «rechaza la solicitud 4». Esa frase la reconoce el código, no el modelo: un texto leído
   no puede provocarla, y el avatar no puede decidir por ti.
4. Si dices que sí, el servidor ejecuta exactamente lo que se guardó al proponer. El modelo no vuelve a intervenir.
5. La misión despierta y se entera: hecha, no se pudo, rechazada (con tu motivo) o vencida.

Reglas:

- Solo cuenta la primera decisión. Un segundo toque o una segunda frase no ejecuta nada.
- Una solicitud vence a las 48 horas (`MISIONES_SOLICITUD_HORAS`) sin hacerse.
- Una misión puede hacer 5 solicitudes al día (`MISIONES_SOLICITUDES_DIA`); a la siguiente queda en pausa y te avisa.
- Si le respondes otra cosa a la misión mientras espera, la solicitud pendiente se cancela.
- Si el servidor se reinicia justo mientras ejecuta una solicitud aceptada, no la repite: queda como «no se pudo» para
  que revises si alcanzó a hacerse.

## Límites

Cada misión nace con estos límites (puedes decir otros al crearla):

| Límite | De fábrica | Qué pasa al llegar |
|---|---|---|
| Pasos por despertar | 8 | En el último paso solo puede cerrar. |
| Despertares por día | 12 | Queda en pausa y te llega el aviso. |
| Tope de gasto | 2.000.000 de tokens | Queda en pausa y te llega el aviso. Al reanudarla recibe otro tope igual. |
| Horario | 7:00 a 21:00, hora de Colombia | Un despertar fuera del horario pasa al inicio del siguiente. |

Además: entre dos despertares de la misma misión pasan al menos 5 minutos, nada se programa a más de 30 días, y tres
fallos seguidos del modelo la detienen con aviso.

El gasto se mide en tokens. En la prueba real un despertar gastó entre 14.000 y 30.000 (cada paso vuelve a enviar la
misión, las notas y la lista de herramientas), así que el tope de fábrica alcanza para unos 70 a 140 despertares. El costo en dólares solo aparece si `USAGE_PRICES` trae `deepseek_in` y `deepseek_out`.

## Avisos

Van a Telegram (`TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`): resultados, decisiones que te tocan, pausas por límite y
detenciones por fallos. El progreso rutinario queda solo en la bitácora. El mismo aviso no sale dos veces, aunque un
despertar se repita. Si Telegram falla, el aviso se reintenta hasta por un día.

## Reinicios

La base de datos es la fuente de verdad: no hay cola en memoria. Tras un reinicio, cada misión conserva su próximo
despertar. Si el servidor se cayó a mitad de un despertar, ese despertar se cierra como interrumpido y se repite.

## Variables

| Variable | De fábrica | Para qué |
|---|---|---|
| `MISIONES` | 0 | 1 las enciende. Exige `OWNER_SECRET`. No existen en modo negocio. |
| `MISIONES_PAUSA` | 0 | 1 = interruptor general: ninguna despierta. |
| `MISIONES_MAX` | 10 | Misiones abiertas a la vez. |
| `MISIONES_PASOS` | 8 | Pasos por despertar. |
| `MISIONES_DIA` | 12 | Despertares por día de cada misión. |
| `MISIONES_TOKENS` | 2000000 | Tope de gasto de cada misión, en tokens. |
| `MISIONES_HORARIO` | 7-21 | Horario permitido, en horas de Colombia. |
| `MISIONES_ACCIONES` | 0 | 1 = las misiones pueden proponer acciones (fase 2). |
| `MISIONES_SOLICITUDES_DIA` | 5 | Solicitudes que puede hacer una misión al día. |
| `MISIONES_SOLICITUD_HORAS` | 48 | Horas en que vence una solicitud sin decidir. |

## Para pintarlo en pantalla

- `GET /owner/misiones`: todas, con su estado, sus límites y su actividad reciente.
- `GET /owner/misiones/:id`: una, con las versiones de sus notas, sus despertares y su bitácora.
- `POST /owner/misiones/:id` con `{accion: pausar | reanudar | despertar | responder | eliminar}`.
- `POST /owner/misiones/pausa` con `{pausa: true | false}`.

- `POST /owner/misiones/solicitudes/:id` con `{decision: si | no, motivo}`.

Todas exigen un dispositivo registrado del dueño.
`GET /owner/misiones` trae además `requests`: las solicitudes, con las pendientes primero.

## Lo que no está hecho

- Enviar correos o mensajes a otras personas, y cualquier acción fuera de la lista.
- «Aceptar siempre este tipo de acción»: cada acción pide su propia decisión.
- Navegador propio.
