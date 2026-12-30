# Modo cripto (PumpGrok)

Analiza el **riesgo** de un token de Solana (sobre todo de pump.fun) con tres modelos y muestra el resultado en pantalla.
Es solo para el dueño, solo lee datos y **nunca firma ni envía transacciones**. El semáforo dice cuánto riesgo de rug ve
el comité; **no es una recomendación de compra**.

Estado: las seis fases están en `main` (base, comité, decisión y bitácora, voz y panel, lo que pasó después con
posiciones en papel, pruebas). Después se sumaron la **escucha** (X1) y el **papel automático** (X2), aprobados por Javier
el 2026-12-18. Javier revocó ese día la regla de no firmar transacciones; aun así, nada de esto mueve dinero: la
operación real sería una etapa aparte (X3), con su propio plan, solo si el papel lo justifica.

## Piezas

- **Gateway de PumpGrok** (`vendor/pumpgrok`, submódulo fijado en `0026fd9`, licencia AGPL-3.0): servicio aparte en
  Easypanel. Habla MCP (JSON-RPC) en `POST /mcp/<asiento>` con un token por asiento. minijavi solo usa los asientos
  **scout, rug y whale**, y de ellos solo las herramientas de lectura de `src/cripto/gateway.client.ts` (`READ_TOOLS`).
- **GeckoTerminal** (API pública, sin clave): nombre, símbolo, precio, liquidez, edad del pool, concentración del top 10,
  autoridades, creador y velas. Permite ~10 consultas por minuto; minijavi usa como mucho 8.
- La cuenta de la curva de pump.fun la calcula minijavi (`src/cripto/solana.ts`, semillas `["bonding-curve", mint]`, según
  la documentación pública de pump.fun).

## El comité (fase 2)

Javier pega la dirección (mint) de un token en el chat de la página o en Telegram y pide analizarlo (herramienta del dueño
`analizar_token`). El servidor junta UNA evidencia (cifras de GeckoTerminal calculadas en código + las lecturas del gateway
que respondan) y se la da igual a los tres miembros, en paralelo:

- **DeepSeek** (`DEEPSEEK_API_KEY`), **Claude Code** (la suscripción del taller; usuario `taller`, sus ganchos, solo
  Read/Glob/Grep, sin sesión, en una carpeta vacía que se borra al terminar; modelo `CRIPTO_MODELO_CLAUDE`) y **GPT**
  (el modelo capaz, `MODELO_CAPAZ_*`). Cada uno vota solo si está configurado.
- Voto: `{"semaforo": "verde|amarillo|rojo", "confianza": 0–1, "motivos": [1–4], "faltan": [...]}` o
  `{"abstencion": true, "motivo": "…"}`. Se valida a mano (`src/cripto/committee.ts`): un formato malo se pide UNA vez
  más con el error; si sigue mal, si falla o si no responde a tiempo, es abstención.
- Todo lo del token (nombre, datos del gateway) va delimitado como dato; los modelos tienen la orden de no obedecerlo.
- Corre en segundo plano: el avatar dice que empezó y cuenta el resultado al terminar (en máximo dos frases). El mismo token
  pedido otra vez en 10 minutos devuelve el resultado anterior. Tope `CRIPTO_ANALISIS_DIA` (30).
- Cambio frente al plan: Claude Code NO se conecta al gateway (eso le daría un token del gateway al usuario `taller`); recibe
  la misma evidencia que los otros dos, así comparan lo mismo.

## La decisión (fase 3)

Las reglas están en código (`src/cripto/decide.ts`), en este orden:

1. **Piso de seguridad**: si algún miembro votó rojo con confianza 0,7 o más, el resultado es rojo. Nada lo baja, y en ese
   caso ni se le pregunta a Jev.
2. **Jev** (solo con `JEV_API_KEY`): tipo de decisión `cripto_semaforo`, activo desde el primer día. Recibe la evidencia y
   los votos. Su respuesta solo cuenta si la dio él (no el respaldo), fuera de modo sombra y con confianza de 0,6 o más.
   El umbral y la sombra se cambian en panel → Decisiones.
3. **Mayoría**: un color con al menos 2 votos de los 3.
4. **Sin mayoría** (votos repartidos, o menos de dos votos válidos): rojo, y queda para que Javier lo revise.

Cada análisis queda en la tabla `cripto_analyses` (va en el respaldo diario): token, decisión, quién decidió y por qué,
lo que dijo Jev, los votos, la evidencia y precio, liquidez y capitalización de ese momento (las columnas de 24 h y 7 días
las llena la fase 5). Rutas del panel: `GET /owner/cripto/analisis` (`?revisar=1` = solo los que esperan revisión) y
`POST /owner/cripto/analisis/:id/revisado {nota}` (marcar como revisado no cambia el semáforo). La pantalla llega en la fase 4.

## Voz y panel (fase 4)

- Mientras corre, la página del dueño muestra el panel del comité y se actualiza en cada paso: juntando datos, cada voto que
  llega (color, confianza y motivos) y el resultado (semáforo, quién decidió y por qué). Al terminar, el avatar lo cuenta en
  una o dos frases y siempre aclara que no es una recomendación de compra.
- Panel de riesgo: autoridades, top 10, liquidez, cambio de 24 h, edad del pool y lo que tiene el creador, cada uno con su
  color (umbrales en `src/cripto/panel.ts`).
- Gráfica de velas y volumen de 1 hora, 24 horas y 7 días (GeckoTerminal) con **Lightweight Charts** de TradingView
  (Apache-2.0), servida desde `public/vendor` (la copia `scripts/copy-vendor.mjs`; nada desde un CDN). Su licencia pide el
  aviso de su NOTICE y un enlace a tradingview.com: los pone el panel (logo de la gráfica y una línea de crédito).
  La liquidez solo se muestra como cifra actual: GeckoTerminal no da su historial.
- La placa recibe solo el resultado final como tarjeta (color en el anillo). Telegram recibe el texto.
- Panel del dueño → Hoy → **Cripto** (solo aparece con el modo encendido): lo que espera revisión (sin mayoría) con «Marcar
  revisado» y una nota, y la bitácora con los votos de cada análisis.

## Lo que pasó después, ranking y posiciones en papel (fase 5)

- **Revisión a las 24 horas y a los 7 días**: cada 30 minutos el servidor anota precio y liquidez (GeckoTerminal) de los
  análisis que ya cumplieron ese tiempo, pocos por vuelta para no pasar su tope. Cuenta como **rug** si a las 24 h o a los 7
  días el precio o la liquidez cayeron 80 % o más, o el pool ya no existe (`src/cripto/paper.ts`, `RUG_DROP`; valor
  puesto por mí, sin dato de Javier). Un rug a las 24 h cuenta aunque después rebote.
- **Ranking** (`GET /owner/cripto/ranking`, panel → Cripto, y por voz «¿cómo va el ranking del comité?»): por miembro,
  por Jev y por la decisión del comité. Rojo acierta si hubo rug; verde si no lo hubo; amarillo no se cuenta. Se muestran
  también los falsos verdes (lo más grave) y las falsas alarmas. Con menos de 20 análisis con resultado dice que es pronto.
- **Posiciones en papel**: anotaciones, sin dinero, sin billetera y sin operación real. Javier las pide por voz, chat,
  Telegram o el panel («anota en papel 100 dólares en este token…»); quedan en la **bandeja** del panel → Cripto. Aprobar
  anota el precio público de ese momento (si GeckoTerminal no lo da, no se anota); cerrar también pasa por la bandeja. La
  ganancia o pérdida en papel se calcula con el precio actual. Nunca se piden en un aviso automático ni en una respuesta
  que leyó datos de terceros. Tope: 50 abiertas o pendientes. Tabla `cripto_paper` (va en el respaldo).

## Escucha y papel automático (X1 y X2)

- **Escucha** (`src/cripto/listen.ts`, `CriptoService.tick`): cada `CRIPTO_ESCUCHA_MIN` (1) minuto pide a GeckoTerminal los
  pools en tendencia de Solana (`/networks/solana/trending_pools`, alterna 1 h y 6 h; leído en su especificación el
  2026-12-18). Primer filtro sin gastar consultas: liquidez de 20.000 USD o más, entre 6 horas y 7 días de vida, que el
  token base no sea SOL ni una estable. Segundo filtro con la ficha del token: autoridad de emisión y de congelar CERRADAS,
  los 10 mayores con menos de 40 %, no marcado como honeypot; si falta un dato, no pasa. Los que pasan van al comité, uno
  por vuelta y hasta `CRIPTO_ESCUCHA_DIA` (20) al día, aparte de los 30 que pide Javier. No se hacen velas (no hay pantalla).
  Lo ya mirado queda en `cripto_seen` (fuera del respaldo): analizado no se repite en 7 días; descartado, en 24 horas.
  Un pool que aún no tiene 6 horas no se marca: se vuelve a mirar cuando las cumpla.
- **Avisos**: verde o amarillo → Telegram (fuera del horario silencioso, `AVISOS_SILENCIO`) y el centro de avisos (placa y
  resumen de la mañana). Rojo: solo la bitácora del panel (con origen «escucha»).
- **Papel automático**: con VERDE se abre sola una posición en papel de `CRIPTO_PAPEL_USD` (100) al precio público de ese
  momento, máximo `CRIPTO_PAPEL_MAX` (3) abiertas. Se cierra sola con −`CRIPTO_PAPEL_PERDIDA` (30) %, +`CRIPTO_PAPEL_GANANCIA`
  (50) % o a las `CRIPTO_PAPEL_HORAS` (48); si el pool deja de aparecer dos revisiones seguidas, se cierra a precio 0.
  Las automáticas no pasan por la bandeja ni se pueden pedir cerrar; las que pide Javier siguen igual que antes.
- **Lista de seguimiento**: en cada vuelta se revisan todas las posiciones abiertas (automáticas y de Javier) y se avisa
  UNA vez si la liquidez cayó 40 % o más desde la entrada o el creador bajó a la mitad su parte; en las de Javier, también
  si el precio se movió 30 % o más (esas nunca se cierran solas).
- **Condición para pensar en dinero real**: `CRIPTO_LISTO_OPERACIONES` (50) posiciones automáticas cerradas con ganancia
  neta positiva en papel. Solo se muestra («ya cumple…»); no enciende nada.
- Voz, chat y Telegram: herramienta `cripto_escucha {estado | pausar | reanudar}`. Panel → Cripto: «Escucha y papel
  automático» (estado, pausar o reanudar, lo último que miró). `GET/POST /owner/cripto/escucha`.
- Presupuesto de GeckoTerminal (tope propio de 8 consultas por minuto): cada vuelta usa 1 consulta para la lista, 2 por
  token revisado (máximo 2 tokens) y 2 por posición abierta. Si no alcanza, lo que falta queda para la vuelta siguiente.
- `CRIPTO_ESCUCHA=0` apaga la escucha; `CRIPTO_PAPEL_AUTO=0` apaga el papel automático.
- **Libro sombra por color** (2026-12-30): el ranking (voz, chat, panel de la página y panel del dueño → Cripto) resume
  qué habría pasado entrando con cada color con el mismo plan del papel: amarillo, rojo y los verdes que frenó el fusible.
  Por color: cuántos con resultado, cuántos habrían ganado o perdido, neto y promedio por operación, y cómo salieron (por
  ganancia, stop o tiempo). Es hipotético: usa velas, no incluye los costos de entrar y salir, y NO cuenta para las 30 ni
  las 50 cerradas. Con menos de 30 por color avisa que dice poco. El fusible no cambió: lo automático sigue abriendo solo con verde.
- **Dato faltante no es riesgo** (2026-12-30): si GeckoTerminal no trae la autoridad de emisión, la de congelar o el top
  10, el token queda «sin dato» y se vuelve a mirar en una hora, hasta 3 veces en 24 h (antes se descartaba 24 h). Un
  riesgo visto (autoridad abierta, top 10 alto, honeypot, poca liquidez) sigue esperando 24 h. El criterio no se afloja:
  sin el dato, sigue sin pasar.
- **«¿Por qué no analiza nada?»** (2026-12-30): el estado de la escucha dice el motivo. «Hoy» se cuenta desde la base
  (día del negocio), así que un despliegue no lo pone en cero: vueltas, descartados al revisar su ficha agrupados por
  motivo, analizados por color, abiertas y cerradas. Y la **última vuelta** se desglosa: cuántos tokens traía la lista,
  cuántos ya estaban vistos (uno analizado no se repite en 7 días; uno descartado, en 24 h), cuántos cayeron en el primer
  filtro y por qué (liquidez, muy nuevo, más de `CRIPTO_ESCUCHA_MAX_DIAS`), cuántas fichas se revisaron (máximo 2 por
  vuelta) y cuántos quedaron en espera. También avisa si ya se llegó al tope de análisis del día. Los topes del fusible
  (pool, costo de entrar y salir) NO filtran qué se analiza: solo actúan al abrir una posición tras un verde.
- **Panel «Posiciones en papel»** (en la página, al decir «muéstrame mis posiciones en papel»): resumen (abiertas,
  cerradas, neto en papel, % con ganancia, avance hacia las 50 cerradas), una tarjeta por posición abierta con la gráfica
  del precio desde la entrada (velas de GeckoTerminal cada 15 min o cada hora; la línea punteada es el precio de entrada;
  hasta 3 con gráfica por las consultas) y las últimas cerradas con su motivo. En Telegram y la placa, solo el texto.
  Cuando Javier aprueba, descarta o cierra una posición en el panel del dueño, ese mismo panel aparece solo en la página del
  avatar si la tiene abierta en modo dueño, con lo que acaba de decidir arriba (aviso interno `src/cripto/paper-bus.ts`).
  Además el avatar lo cuenta en voz en una o dos frases cuando nadie está hablando (`paperNote`, como los avisos del taller).
  El resumen de la mañana (la primera vez que abre el avatar cada día y el de Telegram) trae las posiciones abiertas con su %.

## Cotizaciones reales de Jupiter (X3a)

- Cada posición en papel (automática o de Javier) pide a Jupiter una **cotización real**, sin firmar ni mover dinero:
  al abrir, cuántos tokens daría una compra con USDC por ese monto y cuánto valen; al cerrar, cuántos dólares llegarían
  de verdad vendiéndolos. Así el papel cuenta precio de compra y venta, deslizamiento y comisiones de Jupiter.
  Las comisiones de red de Solana (centavos) no se suman.
- `src/cripto/jupiter.client.ts`: `GET https://api.jup.ag/swap/v2/order` SIN `taker` (la documentación, leída el
  2026-12-18, dice que así la respuesta es solo la cotización, `transaction: null`). Nunca llama a `/execute`.
  Sin clave: 30 por minuto (tope propio 20); con `JUPITER_API_KEY` (gratis en developers.jup.ag/portal) más.
  `CRIPTO_COTIZAR=0` lo apaga. Columnas `cripto_paper.q_tokens, q_in_usd, q_in_impact, q_out_usd, q_out_impact, q_note`.
- Panel: «Neto real», «si vendieras ahora» (por posición, hasta 3) y el real de cada cerrada. La condición para pensar en
  dinero real exige además neto real positivo cuando hay cotizaciones.
- Dato real del 2026-12-18: comprar y vender de inmediato 100 USD de BONK costaba 0,22 USD; en un token con poca
  liquidez, solo la compra movía el precio 7,8 %.

## Velocidad (2026-12-20)

- **Salidas rápidas** (`CriptoService.fastWatch`): cada `CRIPTO_VIGILAR_S` (15) segundos se pide a Jupiter cuánto llegaría
  de verdad vendiendo cada posición automática abierta; si ese valor toca −30 % o +50 % del monto, o pasan las 48 h, se
  cierra en ese momento. Una vuelta con una posición tarda ~0,25 s (medido). La vigilancia lenta de GeckoTerminal
  (liquidez, creador, pool desaparecido, posiciones de Javier) sigue cada 5 minutos.
- **Comité**: decide en cuanto el resultado está claro: un rojo fuerte (piso), dos votos rojos o dos amarillos, o todos.
  Con dos verdes espera al tercero hasta `CRIPTO_VERDE_ESPERA_S` (8) segundos, porque verde es lo único que abre
  posiciones. El voto que llega tarde queda en la bitácora (marcado «tarde») y cuenta para el ranking; si era un rojo
  fuerte tras un verde o amarillo, se avisa. Cada voto espera como mucho `CRIPTO_VOTO_S` (30) y las lecturas del gateway
  `CRIPTO_GATEWAY_S` (6). Medido con los tres modelos reales: 2,6 s (rojo por piso) y 4,9 s (amarillo); antes 6 a 40 s.
- **Escucha**: cada minuto (antes 5). El tope de análisis al día no cambia.
- **Firmante**: precio del SOL y saldo en paralelo; cada compra y venta devuelve sus tiempos (`ms`).
- Límite: esto no compite con los bots que compran en el primer segundo de un token; sirve para salir a tiempo.

## Billetera del bot (X3b)

Servicio aparte con la llave: ver `docs/firmante.md`. Panel → Cripto → «Billetera del bot»; por voz `billetera`
{estado | apagar | encender}. En esta etapa no compra con las señales.

## Lo que PumpGrok hoy NO puede dar (comprobado el 2026-12-18)

- **Precio, liquidez y estado de la curva**: las cuentas de curva de pump.fun hoy miden 206 bytes y PumpGrok solo lee el
  formato de 49; responde `data_stale`. Esos datos salen de GeckoTerminal.
- **Holders y operaciones** con el RPC público de Solana: responde 429. Con un RPC propio (`SOLANA_RPC_URL`) puede mejorar.
- Su informe de seguridad (`safety_score_report`) marca **KILL** cuando le faltan datos ("ciego"), así que con el RPC
  público casi siempre dirá KILL. Los modelos lo reciben como un dato más, no como el veredicto.

## Desplegar el gateway en Easypanel

1. Servicio nuevo tipo "App" desde el repositorio de PumpGrok (o de `vendor/pumpgrok`), **en el commit fijado**, con su
   `Dockerfile` de la raíz. Nombre sugerido: `pumpgrok-gateway` (es el nombre de red que usa `DESK_GATEWAY_URL`).
2. **Sin dominio y sin puerto publicado**: solo lo alcanza minijavi por la red interna.
3. Comando: `python -m desk_gateway` (punto de entrada `python`), con estas variables:
   - `PYTHONPATH=/app/services/desk-gateway/src`
   - `DESK_GATEWAY_HOST=0.0.0.0`, `DESK_GATEWAY_PORT=8787`, `DESK_GATEWAY_DATA_DIR=/app/var/desk`
   - `DESK_GATEWAY_REVERSE_PROXY=1`: el gateway se niega a escuchar fuera de su propia máquina sin esta marca. Aquí no hay
     proxy: lo que protege es que el servicio NO tiene puerto público. No publicar el puerto nunca.
   - `DESK_GATEWAY_TOKEN_SCOUT`, `DESK_GATEWAY_TOKEN_RUG`, `DESK_GATEWAY_TOKEN_WHALE`: los mismos de minijavi.
     **No** poner tokens de sniper, exit ni risk.
   - Opcional: `PUMPGROK_RPC__ENDPOINTS=["<tu RPC>"]` (y `PUMPGROK_RPC__API_KEY` si tu proveedor usa cabecera).
   - No poner `PUMPGROK_TELEGRAM_TOKEN` (el gateway consultaría Telegram cada 5 s).
4. Volumen en `/app/var` (su libro en papel y su interruptor).
5. **No** desplegar `services/desk-signer`.

Probado en Docker local el 2026-12-18 con estas mismas variables: arranca, `/healthz` responde, sin token da 401 y el
asiento sniper (sin token) da 503.

## Variables de minijavi

`CRIPTO_ENABLED`, `DESK_GATEWAY_URL`, `DESK_GATEWAY_TOKEN_SCOUT|RUG|WHALE`, `SOLANA_RPC_URL` (para el gateway),
`CRIPTO_TIEMPO_S` (120), `CRIPTO_GECKO_POR_MINUTO` (8), `CRIPTO_ANALISIS_DIA` (30), `CRIPTO_MODELO_CLAUDE`. Con `CRIPTO_ENABLED=true` el servidor no arranca si hay variables
con nombre de llave (`PRIVATE_KEY`, `SECRET_KEY`, `MNEMONIC`, `SEED`, `KEYPAIR`, `PHANTOM`, `WALLET_SECRET`).

## Cómo encenderlo en producción

1. Desplegar el gateway de PumpGrok como servicio aparte (sección de arriba), sin puerto público y **sin** desk-signer.
2. En el servicio del avatar: `CRIPTO_ENABLED=true`, `DESK_GATEWAY_URL=http://pumpgrok-gateway:8787` y los tres tokens
   (`DESK_GATEWAY_TOKEN_SCOUT|RUG|WHALE`, los mismos del gateway). Opcionales: `CRIPTO_ANALISIS_DIA`, `CRIPTO_MODELO_CLAUDE`,
   `CRIPTO_TIEMPO_S`, `CRIPTO_GECKO_POR_MINUTO`. Sin gateway funciona igual solo con GeckoTerminal.
3. Revisar que NO haya variables con nombre de llave (`PRIVATE_KEY`, `MNEMONIC`, `SEED`, `KEYPAIR`…): si las hay, el
   avatar no arranca (a propósito).
4. Detener el servicio antes de desplegar (puertos UDP de las llamadas), desplegar, y probar: en el chat de la página
   «analiza este token: <mint>», luego panel → Cripto.

Sin el modo encendido nada de esto existe: ni las herramientas, ni la sección del panel, ni la revisión de cada 30 minutos.

## Cómo se comprobó (2026-12-18)

- `npm run verificar`: seis comprobaciones del modo cripto (base, comité, decisión, panel, después y de punta a punta).
- Con servicios reales en local: DeepSeek, Claude Code (Haiku), gpt-6.2-astra, Jev, GeckoTerminal y el gateway de PumpGrok
  en Docker; PostgreSQL 17 en Docker; la página y el panel del dueño en Chrome sin interfaz (1280 y 400 px).
- SIN PROBAR: producción (Easypanel, usuario `taller` en Docker), Telegram real, un navegador real y el celular, la voz, la
  revisión de 7 días con datos reales y el cron corriendo solo durante días.

## Licencia

PumpGrok es AGPL-3.0 (Spectrum Web Co LLC). Uso personal. Si algún día se ofrece a otras personas por red, hay que
ofrecerles su código fuente.

## Fusible de límites (2026-12-28)

El fusible es **código** (`src/cripto/fuse.ts`): no usa ningún modelo ni la red. Corre **después** del comité y de Jev y es lo
único que decide si se abre una posición nueva en papel y de qué tamaño. Ningún texto de un modelo cambia una talla.

- **Qué mira:** la decisión del comité, las posiciones abiertas, las operaciones cerradas y los límites.
- **Qué responde:** PASS (con la talla en dólares) o BLOCK (con el motivo). Cada respuesta queda en la tabla `fuse_log`
  con todos sus números, y se ve en el panel del dueño → Cripto → «Límites y fusible».
- **Las salidas nunca pasan por el fusible** ni leen los límites: cerrar siempre se puede.

### Los límites

Viven en el volumen del servidor, en `DATA_DIR/cripto/limits.json` (en producción, `/app/data/cripto/limits.json`), una
entrada por estrategia. Hoy hay una, `base`:

| Campo | Valor de partida | Qué limita |
|---|---|---|
| `bank_usd` | 1000 | El banco en papel sobre el que se calculan los porcentajes |
| `ticket_pct` | 10 | Tamaño de cada posición nueva, en % del banco |
| `max_abiertas` | 2 | Posiciones abiertas a la vez |
| `stop_diario_pct` | 10 | Pérdida máxima del día, en % del banco |
| `stop_semanal_pct` | 20 | Pérdida máxima de los últimos 7 días |
| `perdidas_seguidas` | 4 | Con esa racha: 24 h sin posiciones nuevas y luego 10 a media talla |
| `tope_costos_pct` | 8 | Costo máximo de entrar y salir (cotización de Jupiter) |
| `tope_pool_pct` | 1 | Tamaño máximo como % de la liquidez del pool |
| `horario`, `zona` | `00:00-23:59`, `America/Bogota` | Cuándo se pueden abrir posiciones |

**Techos fijos en el código**, que ningún archivo puede subir: un token, como máximo el 15 % del banco; todo lo abierto,
como máximo el 30 %.

Si `limits.json` no se puede leer o le falta un número, el fusible bloquea toda posición nueva y llega una alerta. El
archivo se crea solo la primera vez; si después desaparece, no se vuelve a crear.

### Quién cambia un límite

- **Endurecer:** por voz o por chat («baja el ticket a 5 %», «máximo una abierta»). Aplica al instante. También por
  Telegram y WhatsApp.
- **Aflojar:** solo tú, editando `limits.json` a mano en el servidor. Cuenta desde las 00:00 del día siguiente: el
  servidor guarda `limits.today.json` con lo que valía al empezar el día y usa, número por número, el más estricto de los
  dos hasta la medianoche. Borrar esa copia no sirve de atajo: sin ella no hay posiciones nuevas hasta el día siguiente.
- El avatar no tiene forma de subir un límite, y el panel solo los muestra.

### Posiciones que pides tú

Una posición en papel que pides tú pasa por el mismo fusible al aprobarla. Nunca queda más grande que el ticket, y si va
contra lo que dijo el comité queda anotado («contra el comité») en `fuse_log`.

## Palabras de parada (2026-12-28)

Las reconoce el **código**, antes de que la frase llegue a ningún modelo: primero actúa y luego responde. Solo cuentan
si la frase entera es la orden (se puede decir «Javi, …» o «por favor»).

| Dices | Qué hace | Dónde vale |
|---|---|---|
| «pausa cripto» | No se abre ninguna posición nueva. Las salidas siguen. | Voz, chat, Telegram, WhatsApp |
| «sigue cripto» | Quita la pausa. | **Solo en la página, en modo dueño** |
| «cierra todo» | Cierra cada posición abierta en papel (también las tuyas) al precio del momento y deja la pausa. | Voz, chat, Telegram, WhatsApp |
| «kill» | Deja el archivo `KILL`, hace «cierra todo» y no se abre nada más. | Voz, chat, Telegram, WhatsApp |

- **KILL solo lo quitas tú**, borrando el archivo `KILL` de la carpeta `cripto` del servidor (`/app/data/cripto/KILL`).
  Ningún código ni botón lo borra, y con KILL activo «sigue cripto» no funciona ni en la página.
- Si al cerrar no hay precio de un token, esa posición queda en la bandeja de cierre y el avatar lo dice; repetir
  «cierra todo» la termina cuando vuelva el precio.
- En pausa o con KILL la escucha tampoco analiza tokens nuevos (no gasta).
- «pausa» y «sigue» a secas siguen siendo lo de siempre (suspender al avatar, continuar una lectura).
- Mientras el avatar está hablando, una orden de dos palabras dicha encima puede no oírse: escríbela o espera a que termine.

## Guardián de Claude Code (2026-12-28)

Protege este repositorio cuando se trabaja en él con Claude Code. Es un gancho que corre antes de cada herramienta
(`.claude/hooks/guard.mjs`, registrado en `.claude/settings.json`). Si algo no se permite, lo bloquea y dice por qué; si
el propio gancho falla, también bloquea.

| Qué bloquea | Detalle |
|---|---|
| Cambiar archivos protegidos | `limits.json`, `limits.today.json`, `src/cripto/fuse.ts`, `.claude/settings.json` y la carpeta `.claude/hooks`: editar, mover o borrar. Leerlos sí se puede. |
| Leer claves | `.env` (no `.env.example`), llaves (`llave.cifrada`, `.pem`, llaves de SSH) y archivos de billetera. |
| Palabras de dinero | Cualquier comando o herramienta con `withdraw`, `transfer`, `approve`, `send_order`, `place_order` o `swap`. |
| UNLOCK y KILL | Crearlos o borrarlos. |

- **UNLOCK:** si tú dejas un archivo llamado `UNLOCK` en la raíz del repositorio, los archivos protegidos se pueden
  cambiar por la consola. Bórralo al terminar. Lo demás (claves, dinero, UNLOCK y KILL) sigue bloqueado.
- `.claude/settings.json` además niega la herramienta de edición sobre esos archivos, exista o no UNLOCK: para tocarlos
  con UNLOCK el cambio va por la consola, o lo haces tú a mano.
- Solo actúa cuando Claude Code se abre **dentro de `kiosco-avatar/`**. Abierto desde la carpeta de arriba, no carga
  esta configuración.
- Efecto secundario: bloquea también búsquedas o mensajes de commit que lleven esas palabras.
- No protege el servidor de producción ni el taller, que tienen sus propios ganchos y usuario.

## Sin enlaces de afiliado

No hay enlaces de referido ni redirecciones de terceros en el código, la pantalla ni los prompts, y la verificación
(`npm run verificar`) falla si aparece alguno. Del repositorio de PumpGrok no se importa ningún prompt.

## Libro sombra y calibración (2026-12-28)

**Libro sombra.** Todo token al que el comité le dijo que no (amarillo o rojo), o que el fusible bloqueó, queda anotado
en la tabla `shadow_book` con la entrada que habría tenido, su stop, su ganancia objetivo y su plazo (las mismas reglas
del papel). Es una cuenta hipotética: nada se abre.

- Se anota una vez por token y día. Un token que ya está abierto en papel no entra (ese se mide de verdad).
- Cuando se cumple el plazo (48 h), el servidor baja las velas desde la entrada y calcula cómo habría terminado: lo
  primero que se toque manda (stop o ganancia); si una misma vela toca los dos, cuenta el stop; si no toca nada, sale al
  cierre del plazo. Sin velas usa el precio del momento. A los 7 días anota además el precio.
- Va de a pocas por vuelta, cada 30 minutos, junto con la revisión de 24 h y 7 días de los análisis.

**Las tres listas** (panel del dueño → Cripto → «Libro sombra», y en la página al pedir el ranking):

1. **Dijo que no y habría ganado:** lo que se dejó de ganar.
2. **Dijo que no y habría perdido:** lo que se evitó.
3. **Actuaste contra el comité:** las posiciones en papel que abriste tú cuando el comité no había dado verde.

**Calibración (Brier).** Cada voto guarda su confianza. Además del porcentaje de aciertos, el ranking muestra por cada
modelo y para Jev el promedio de (confianza − resultado)², donde el resultado es 1 si acertó y 0 si no. Más bajo es
mejor: 0 es perfecto y 0,25 equivale a decir siempre «50 %». Los amarillos no cuentan, y la decisión final del comité no
tiene Brier porque no lleva confianza.

Por voz o chat: «muéstrame el ranking del comité de cripto».

## Estrategias versionadas (2026-12-28)

Cada estrategia vive en `strategies/<nombre>.json`, dentro del repositorio, con sus versiones. Hoy hay una, `base`, con
la versión 1: las reglas con las que empezó el papel automático (stop −30 %, ganancia +50 %, 48 horas).

```json
{
  "nombre": "base",
  "versiones": [
    { "version": 1, "activa": true, "salida": { "stop_pct": 30, "take_pct": 50, "horas": 48 }, "nota": "..." },
    { "version": 2, "activa": true, "salida": { "stop_pct": 20, "take_pct": 50, "horas": 48 }, "nota": "stop más corto" }
  ]
}
```

- **Cambiar un número = versión nueva.** Se agrega otra entrada con el número siguiente y se despliega. Una versión ya
  vista nunca cambia: el servidor guarda la huella de sus números y, si el archivo la contradice, esa versión deja de
  abrir posiciones y llega una alerta. Lo que ya tenía abierto sale con los números guardados.
- **La nueva corre en papel junto a la anterior.** Con cada verde se abre una posición por versión activa, cada una con
  su propia cuenta para el fusible y sus propias reglas de salida. Así se comparan con los mismos tokens.
- **Toda prueba queda anotada** en la tabla `trials`, también las malas. Quitar una versión del archivo (o ponerle
  `"activa": false`) la deja «retirada»: no abre más, pero su fila y sus resultados quedan.
- **Ninguna se juzga antes de 30 operaciones cerradas en papel.** Con 30 o más pasa si el promedio por operación es mayor
  que cero **después de costos** (con la cotización real de salida cuando la hay) y sigue siéndolo al quitar la mejor
  operación. Antes de eso el panel dice «muy pronto para juzgar».
- Las posiciones que pides tú no cuentan en el juicio. Para pensar en dinero real sigue valiendo la condición de 50
  cerradas con neto real positivo.
- Las variables `CRIPTO_PAPEL_PERDIDA`, `CRIPTO_PAPEL_GANANCIA` y `CRIPTO_PAPEL_HORAS` ya no mandan: mandan los números
  de cada versión.

Se ve en el panel del dueño → Cripto → «Estrategias en prueba», y en el panel de posiciones en papel de la página.

## Escalera de talla (2026-12-28)

Toda estrategia empieza en papel. «Real» significa otra cosa de lo que suena: **minijavi no firma ni ejecuta nada**. Te
anuncia el ticket para que lo operes tú a mano, y lleva la cuenta con la posición en papel gemela, abierta al tamaño del
escalón. El servicio firmante no interviene.

| Dices | Qué hace | Dónde vale |
|---|---|---|
| «activa real base v2» | Pasa esa versión a real, en el escalón del 25 %. | Solo la página, en modo dueño |
| «sube nivel» | Sube un escalón (25 → 50 → 100 %). | Solo la página, en modo dueño |
| «vuelve a papel base v2» | La devuelve a papel. | Voz, chat, Telegram, WhatsApp |

- **Para activar** hace falta que esa versión ya haya pasado su juicio (30 cerradas, promedio mayor que cero después de
  costos y también sin la mejor) y que se cumpla la condición acordada de 50 cerradas con neto real positivo. Si falta
  algo, el avatar dice qué.
- **El ticket** llega por Telegram y como aviso: token, tamaño, entrada aproximada, stop, ganancia objetivo y plazo. Al
  cerrarse la posición gemela llega otro aviso para que cierres la tuya.
- **Escalones:** 25 % de la talla por 20 operaciones, 50 % por 20 más, luego 100 %. El tamaño lo sigue poniendo el
  fusible; el escalón solo lo achica.
- **Subir** exige 20 operaciones cerradas en el escalón actual y que hayan ganado en total.
- **Baja sola** un escalón con 2 días de pérdida diaria al tope en 7 días, o si el saldo queda 25 % o más bajo su mejor
  punto. Desde el 25 % vuelve a papel. Llega un aviso cada vez.
- Con la parada total puesta (el archivo que deja «kill») no se activa real ni se sube de nivel.
- Como minijavi no ve tu operación real, el resultado que cuenta para la escalera es el de la posición en papel. Si tú
  no operas un ticket, o lo operas a otro precio, la escalera no lo sabe.

Se ve en el panel del dueño → Cripto → «Estrategias en prueba».
