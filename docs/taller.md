# El taller (modo dueño)

El taller es donde el avatar le encarga programación a Claude Code. Es exclusivo del modo dueño. Esta guía se va
ampliando con cada etapa de la mejora por patrones de agentes.

Guías relacionadas: [la franja de trabajo](franja-de-trabajo.md) · [chat y Telegram](chat-y-telegram.md).

## Registro de ejecuciones

Cada pasada de Claude Code deja una fila con lo necesario para entender qué pasó y repetir una falla.

Se ve en **Panel → Taller → Registro de ejecuciones**:

| Columna | Qué es |
|---|---|
| Fecha, Proyecto | Cuándo y en qué proyecto. "(pasada 2)" es una corrección tras fallar una comprobación |
| Patrón | La forma de trabajo. Hoy siempre "Agente único" |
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

## Variables

| Variable | Para qué |
|---|---|
| `TALLER_PROMPT_DIAS` (30) | Días que se conserva el prompt de cada pasada |
