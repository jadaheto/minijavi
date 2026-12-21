# Escucha: Deepgram y el respaldo de OpenAI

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

## Detalles técnicos

- `src/stt/openai-stt.ts`: `wss://api.openai.com/v1/realtime?intent=transcription`; sesión de transcripción con
  `audio/pcm` a 24 kHz (el audio de 16 kHz se sube en el servidor), `languages: ['es']`, `keywords` y
  `turn_detection: server_vad`. Se reabre sola si OpenAI cierra la sesión (duración máxima, silencios largos).
- `gpt-live-transcribe` y `gpt-realtime-whisper` no se usan: no aceptan la detección de fin de frase del servidor (el
  primero) ni la lista de idiomas (el segundo), y cuestan casi cuatro veces más.
- Consumo: `openai_stt_s` (conversación), `openai_stt_pre_s` (notas de voz), `openai_stt_sesiones`. Panel → Consumo.
