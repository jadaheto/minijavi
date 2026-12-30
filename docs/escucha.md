# Escucha: Deepgram y los respaldos de OpenAI y ElevenLabs

El avatar oye con **Deepgram**. Desde el 2026-12-21 tiene un **respaldo con OpenAI** para cuando Deepgram rechaza la
conexión por falta de saldo o por la clave (HTTP 401, 402 o 403).

## Cómo funciona

- `STT_PROVIDER=auto` (por defecto): se usa Deepgram. Si rechaza al abrir, **esa misma conversación sigue con OpenAI**
  sin cortarse, y durante 15 minutos las conversaciones nuevas van directo a OpenAI. La vigilancia de servicios prueba
  Deepgram cada pocos minutos: cuando vuelve a abrir, las conversaciones nuevas regresan a Deepgram solas.
- `STT_PROVIDER=openai`: siempre OpenAI. `STT_PROVIDER=deepgram`: sin respaldo (como antes).
- Javier recibe **un** aviso por Telegram cuando entra el respaldo y otro cuando Deepgram vuelve.
- Sirve igual para la página, el modo carro, la placa y las llamadas de WhatsApp. Las **notas de voz** de WhatsApp y de
  Telegram tienen el mismo respaldo (`src/stt/prerecorded.ts`).
- Clave: `OPENAI_API_KEY` o, si está vacía y el modelo capaz es de OpenAI, `MODELO_CAPAZ_KEY`. Sin clave no hay respaldo.

## Qué cambia mientras oye OpenAI

Modelo `gpt-transcribe` (0,0045 USD por minuto de audio enviado, según la tabla de precios de OpenAI del 2026-12-21):

- El texto llega **cuando la persona termina de hablar** (OpenAI detecta el silencio, `STT_OPENAI_SILENCIO_MS` = 400).
  Los subtítulos de lo que dice la persona aparecen al final de la frase, no palabra por palabra.
- Interrumpir al avatar hablándole encima es más lento (solo se sabe qué dijo cuando termina). El toque y el chat
  escrito siguen igual.
- No hay confianza por tramo: el filtro de «frases cortas dudosas» no actúa; el de otros alfabetos sí.
- Medido el 2026-12-21 con 12 turnos reales: del fin de la frase al primer audio, mediana 2,4 s (p90 2,9 s), dentro del
  rango habitual con Deepgram ese mes.

## Tercer respaldo: ElevenLabs (2026-12-30)

Orden: **Deepgram → OpenAI → ElevenLabs**. Si el que oye rechaza (sin saldo, clave vencida o rechazada), la misma
conversación sigue con el siguiente y se le repiten los últimos ~6 s de audio, para que la frase recién dicha no se
pierda. Javier recibe un aviso por cada relevo. Las notas de voz de WhatsApp y Telegram siguen la misma cadena.

- Usa la clave de la voz (`ELEVENLABS_API_KEY`): **si esa cuenta se queda sin créditos se caen la voz y la escucha a la vez**.
- `STT_PROVIDER=elevenlabs`: oír solo con ElevenLabs, sin intentar los otros dos. Conviene mientras Deepgram y OpenAI no
  tengan saldo: en `auto`, la primera conversación tras cada reinicio pierde unos segundos probando los dos que fallan.
- Variables: `STT_ELEVEN_MODELO` (`scribe_v3_live`), `STT_ELEVEN_SILENCIO_MS` (600), `STT_ELEVEN_MODELO_ARCHIVO`
  (`scribe_v2`, para las notas de voz).
- A diferencia de OpenAI, **sí entrega texto mientras la persona habla**: los subtítulos van palabra por palabra y
  funcionan el corte por voz y el arranque anticipado (`docs/voz-tiempo-real.md`).
- No da confianza por tramo (el filtro de frases cortas dudosas no actúa). No se le envían palabras clave: en la prueba
  hacían que el primer parcial fuera «Javi.» aunque nadie lo dijera, y eso dispararía el modo carro en falso.
- El primer parcial a veces es una palabra que nadie dijo («Sí.»); se corrige en el siguiente. Una sola palabra no
  interrumpe ni adelanta nada.
- Medido el 2026-12-30 con frases grabadas: abre en ~0,3 s; primer parcial a los ~0,65 s de empezar a hablar; texto
  definitivo ~0,65 s después de callar (con 400 ms de silencio). Precio: no está en su documentación; mirarlo en la cuenta.
- Vigilancia: cada pocos minutos se prueba a quien oye de verdad. Deepgram primero (salvo con `STT_PROVIDER=openai` o
  `elevenlabs`, que ni lo intentan); si no abre, cada respaldo en orden hasta el primero que funcione, abriendo su escucha
  con medio segundo de silencio. Cada rechazo avisa una vez por Telegram y dice quién oye mientras tanto, o que el avatar
  quedó sordo; al volver, avisa. Límite: si un proveedor solo dice «sin créditos» al transcribir voz de verdad, esta prueba
  no lo ve (ahí avisa la primera conversación).
- `src/stt/eleven-stt.ts`: `wss://api.elevenlabs.io/v1/speech-to-text/realtime`, PCM a 16 kHz en tramos de 100 ms,
  `commit_strategy=vad`. Consumo: `eleven_stt_s`, `eleven_stt_pre_s`, `eleven_stt_sesiones`.

## Detalles técnicos

- `src/stt/openai-stt.ts`: `wss://api.openai.com/v1/realtime?intent=transcription`; sesión de transcripción con
  `audio/pcm` a 24 kHz (el audio de 16 kHz se sube en el servidor), `languages: ['es']`, `keywords` y
  `turn_detection: server_vad`. Se reabre sola si OpenAI cierra la sesión (duración máxima, silencios largos).
- `gpt-live-transcribe` y `gpt-realtime-whisper` no se usan: no aceptan la detección de fin de frase del servidor (el
  primero) ni la lista de idiomas (el segundo), y cuestan casi cuatro veces más.
- Consumo: `openai_stt_s` (conversación), `openai_stt_pre_s` (notas de voz), `openai_stt_sesiones`. Panel → Consumo.
