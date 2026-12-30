# Voz en tiempo real

Tres mejoras de la conversación por voz. Cada una tiene su variable y **nace apagada**: con las tres en `0` todo se
comporta como antes.

| Variable | Qué enciende |
|---|---|
| `VOZ_ESTADOS=1` | Una sola máquina de estados en el servidor; la página solo dibuja el estado que le llega. |
| `VOZ_INTERRUPCION=1` | Corte con 2 palabras, «para» = pausa, el historial guarda solo lo que sonó, consultas canceladas. |
| `VOZ_ANTICIPADO=1` | Consultas de lectura por adelantado y reutilizar el trabajo si el sentido no cambió. |

Se leen al arrancar: cambiarlas exige redesplegar. No aplican a la placa de bolsillo (su programa no conoce los mensajes nuevos).

## 1. Estados (`VOZ_ESTADOS`)

`src/session/voice-state.ts` tiene la tabla de transiciones. La sesión pide cada cambio con su motivo
(`mark(estado, motivo)`); si la tabla no lo permite, no pasa. Al navegador le llega
`{type:'state', state, from, at, why}`.

| Estado | Cuándo | Qué hace el avatar |
|---|---|---|
| reposo | sin conversación | gira despacio, mira alrededor |
| escuchando | conversación abierta, nadie habla | sonrisa leve, cejas algo arriba |
| pensando | terminó la frase; espera al modelo | mira arriba y a un lado |
| trabajando | corre una herramienta (el motivo dice cuál) | cabeza abajo, ceño leve, mira «a la pantalla» |
| hablando | suena la respuesta | boca con el audio, vaivén |
| pausado | le dijeron «para» encima | casi quieto, cabeza ladeada, ojos entrecerrados |
| suspendido | «silénciate», «duérmete» | las actividades de siempre (dormir, leer, música, juego) |
| error | falló el modelo | cejas y boca tristes, niega despacio; vuelve a escuchar a los 4 s |

Los gestos nuevos usan morphs que el modelo ya trae (`browDown`, `browSad`, `mouthSad`, `eyeBlink`): no falta nada en el GLB.
Con la conversación abierta, la página ignora sus propios cambios de estado; sin conversación (reposo, puerta de
entrada) lo sigue llevando ella, porque no hay servidor al otro lado. La boca sigue al audio, no al estado: puede sonar
una frase de espera mientras el estado es «trabajando».

## 2. Interrupción (`VOZ_INTERRUPCION`)

- **Corte**: bastan 2 palabras reconocidas (antes 3), y siempre se descarta lo que coincide con lo que el avatar está
  diciendo (su propio eco por el parlante). El micrófono ya pedía cancelación de eco al navegador.
- **«para», «detente», «silencio», «espera», «alto», «pausa»** dichas encima de una respuesta: se calla y queda **en
  pausa**. Sigue oyendo (no hay que decir «Javi»), pero no cuenta avisos ni habla por su cuenta hasta que le digan algo.
  «silénciate», «duérmete» y las demás siguen suspendiéndolo. Fuera de una respuesta, todas se comportan como antes.
- **Historial**: la página responde al corte con el segundo hasta el que sonó (`{type:'heard', id, t}`); el servidor
  guarda solo esas palabras y, en la frase siguiente, le dice al modelo que la respuesta quedó interrumpida y hasta dónde
  se oyó. Con la voz del navegador no hay reloj: se estima.
- **Herramientas**: lo que aún no empezó ya no empieza; una consulta de la lista de lectura
  (`src/session/read-tools.ts`) se deja de esperar y su resultado se descarta; lo que cambia algo termina siempre, queda
  con su resultado real en el historial y no se dice en voz alta. La petición de red de una consulta cancelada no se
  aborta: termina sola y se ignora.
- **Tiempo del corte**: se mide desde que el servidor ordena cortar hasta que la página confirma silencio (incluye ida y
  vuelta por la red). Notar que Javier empezó a hablar depende de la escucha y tarda más que eso.

## 3. Arranque anticipado (`VOZ_ANTICIPADO`)

Ya existía pedir por adelantado la primera respuesta del modelo (150 ms sin texto nuevo, 2 palabras o más) y usarla solo
si el texto final era idéntico. Con la variable encendida, además:

- Un tramo que la escucha ya dio por definitivo y trae 4 palabras o más se adelanta de inmediato.
- Si el modelo pide consultas, se ejecutan **solo** las de la lista cerrada de lectura: hora, clima, dólar, dólar y
  Bitcoin, agenda, tablero y módulos de Plane, estado de servicios, salud y consumo. Nada se muestra ni se dice hasta
  que la frase se confirma. Lo que envía, borra, paga o modifica **nunca** corre con una frase a medias.
- Si TODAS las consultas pedidas eran de lectura, con sus resultados se le pide también al modelo la respuesta (segunda
  ronda). La frase de espera («Déjame mirar…») solo se omite si esa respuesta ya empezó a llegar.
- Al confirmarse la frase: mismo texto, o solo cambian muletillas y cortesías → se reutiliza. Una sola palabra parecida
  (una corrección de la transcripción) → decide Jev en 250 ms como mucho; sin Jev, o si no responde, se descarta. Cualquier
  otra diferencia → se descarta y se empieza de nuevo.
- Con Jev queda **registrado, sin efecto**, si la frase iba dirigida al avatar y si estaba completa (panel → Decisiones,
  tipo «Voz: ¿le hablan a él? ¿frase completa?»), para ver cuánto acierta antes de dejarlo actuar.

Para sumar una consulta a la lista hay que agregarla a mano en `read-tools.ts`; la verificación falla si ahí aparece
algo que escribe, cobra o lee texto largo de terceros.

## Medición

- Registro del servidor, por turno: primer token, primer audio, y `adelantado: reutilizado | mismo sentido | descartado`.
  Por corte: `corte confirmado en N ms`.
- Panel → Consumo: `voz_turnos` y `voz_primer_audio_ms` (promedio = ms ÷ turnos), `voz_anticipo_lanzado`,
  `voz_anticipo_reutilizado`, `voz_anticipo_mismo_sentido`, `voz_consultas_adelantadas`, `voz_consultas_reutilizadas`,
  `voz_cortes` y `voz_corte_ms`, `voz_pausas`, `voz_consultas_canceladas`.
- `npm run latencia -- ws://localhost:PUERTO/ws 2 --interrumpir 3`: fin de la frase → primer audio, y cuánto tarda en
  notar que le hablan encima. Necesita una cuenta de escucha con saldo. Para comparar, correrlo alternando con las
  variables apagadas y encendidas (una sola corrida no distingue cambios pequeños).

## Probar a mano

1. Encender las tres variables y abrir la página.
2. «¿Cómo está el clima?»: el letrero pasa por Pensando → Trabajando → Hablando → Escuchando.
3. Pedir algo largo («cuéntame qué servicios ofreces») y decir encima «oye espera»: debe callarse de inmediato, sin la
   boca moviéndose. Luego preguntar «¿qué me alcanzaste a decir?».
4. Pedir algo largo y decir «para»: letrero «En pausa». Decir cualquier cosa: sigue.
5. Con el parlante a volumen normal, dejarlo hablar sin decir nada: no debe cortarse solo.

## Límites conocidos

- Con la escucha de respaldo de OpenAI no hay texto mientras se habla: ni el adelanto ni el corte por voz actúan antes de
  callar. Estas mejoras necesitan Deepgram.
- La regla de «mismo sentido» es por palabras; lo que no es obvio se descarta.
- Medido el 2026-12-30 con ElevenLabs oyendo y frases grabadas, alternando: en preguntas de consulta el primer audio bajó
  de ~2,3 s a ~2,1 s (8 turnos por lado: mejora pequeña, no concluyente). El tope es el modelo: dos rondas de ~1 s cada
  una no caben en el silencio de fin de frase. La interrupción se nota a ~1,0 s de empezar a hablar encima (antes 1,2–1,5 s).
- En pausa, los avisos automáticos esperan; el estado del taller dicho cada 90 s no se revisó para la pausa.
