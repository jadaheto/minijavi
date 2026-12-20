# Firmante: la billetera del bot (X3b)

El **firmante** es un servicio aparte del avatar. Es lo ÚNICO que tiene la llave de la billetera del bot en Solana. El
avatar no puede tener una llave (su servidor no arranca si encuentra una, ni si ve `FIRMANTE_CLAVE`): le pide cosas al
firmante por la red interna, y el firmante aplica sus propios topes aunque el avatar se equivoque o lo engañen.

Aprobado por Javier el 2026-12-18 con estos valores: 10 USD por operación, pérdida máxima 20 USD al día y 50 USD en total,
retiros solo a su dirección de depósito de SOL en Binance. **En esta etapa el bot no compra con las señales del comité**:
solo existe la billetera, la prueba de 1 USD desde el panel, el retiro y el apagado. Comprar con las señales es la X3c,
con su propio plan, y espera a que el papel cumpla la condición acordada.

## Qué hace

| Ruta (solo con `x-firmante-token`) | Qué hace |
|---|---|
| `GET /estado` | Dirección, saldo de SOL, posiciones, ganancia o pérdida realizada, topes, últimas operaciones. Nunca la llave. |
| `POST /comprar {mint, usd, name}` | Compra con SOL (Jupiter Swap V2). Rechaza si pasa un tope o si la compra movería el precio más de `FIRMANTE_IMPACTO_MAX` %. |
| `POST /vender {mint}` | Vende TODO lo que el bot compró de ese token. No vende lo que no compró. |
| `POST /retirar {sol?}` | Envía SOL SOLO a `FIRMANTE_RETIRO_A` (vacío = todo, dejando la reserva para comisiones). |
| `POST /apagar {motivo}` / `POST /encender` | Detiene o reanuda. Encender no quita el bloqueo por pérdida total. |
| `GET /salud` | Sin token: solo `{ok: true}` (para el chequeo de Easypanel). |

- La llave se crea la primera vez que arranca y queda **cifrada** en `/data/llave.cifrada` (AES-256-GCM con
  `FIRMANTE_CLAVE`). Sin esa clave nadie la abre. Si cambias `FIRMANTE_CLAVE`, el firmante NO arranca (no crea otra).
- Bloqueo por pérdida total: al llegar a `FIRMANTE_PERDIDA_TOTAL` deja de comprar. Solo se quita poniendo en el firmante
  `FIRMANTE_DESBLOQUEO` con un valor nuevo (cualquier texto que no hayas usado antes) y volviendo a desplegar. El avatar
  no puede quitarlo.
- Ganancia y pérdida se cuentan por el **saldo real** de la billetera: lo que bajó al comprar y lo que entró al vender,
  con las comisiones de la red y de Jupiter incluidas. Los topes de pérdida usan esa cuenta. Si el saldo no se puede
  leer a tiempo, o cambia por algo ajeno (un depósito en ese instante), se usa el monto de la orden y la respuesta lo
  dice (`measured: false`).
- Una operación a la vez. Bitácora propia en `/data/estado.json` (últimas 300).

## Montarlo en Easypanel

1. **Servicio nuevo** en el mismo proyecto del avatar, tipo App, desde el mismo repositorio de GitHub.
   - Build: Dockerfile, ruta **`firmante.Dockerfile`**.
   - **Sin dominio** ni puerto público: solo red interna. El avatar lo llama por el nombre interno del servicio, por
     ejemplo `http://minijavi-firmante:4100` (en Easypanel se ve como *project_servicio*).
   - **Volumen** montado en `/data` (si no, la billetera se pierde al redesplegar).
2. **Variables del firmante** (solo en este servicio):
   - `FIRMANTE_CREAR=1`: **solo la primera vez**, para que cree la billetera. Sin esto y sin llave, el firmante no
     arranca (así un volumen mal montado da un error claro en vez de una billetera vacía). Quítala después del primer arranque.
   - `FIRMANTE_CLAVE`: frase larga y al azar (24 caracteres o más). **Guárdala aparte** (por ejemplo en tu gestor de
     contraseñas): sin ella la llave no se abre nunca más.
   - `FIRMANTE_TOKEN`: otra frase al azar de 32 caracteres o más (la misma va en el avatar).
   - `FIRMANTE_RETIRO_A`: tu dirección de **depósito de SOL en Binance, red Solana**.
   - `SOLANA_RPC_URL`: la de tu RPC con plan gratuito y clave propia (para saldos y retiros).
   - `JUPITER_API_KEY`: la misma clave de servidor de Jupiter.
   - Opcionales (estos son los valores por defecto): `FIRMANTE_MAX_OPERACION=10`, `FIRMANTE_PERDIDA_DIA=20`,
     `FIRMANTE_PERDIDA_TOTAL=50`, `FIRMANTE_MAX_ABIERTAS=3`, `FIRMANTE_IMPACTO_MAX=3`, `FIRMANTE_RESERVA_SOL=0.01`.
3. **Variables del avatar**: `FIRMANTE_URL=http://<nombre interno>:4100` y `FIRMANTE_TOKEN` (el mismo). **Nunca**
   `FIRMANTE_CLAVE` en el avatar (no arranca).
4. **Comprueba el volumen antes de cargar dinero:** despliega, mira la dirección en el registro, quita `FIRMANTE_CREAR`
   y despliega OTRA vez: debe salir la misma dirección, sin «(NUEVA)». Si no arranca, el volumen no está en `/data`.
4. Despliega el firmante. En su registro sale `billetera <dirección> (NUEVA)`. Despliega el avatar.
5. Panel → Cripto → **Billetera del bot**: se ve la dirección con su QR.

## Cargarla y probarla

1. En Binance: **Retirar → SOL → red Solana** a la dirección del panel. Primero una cantidad pequeña; cuando llegue,
   el resto (50 a 100 USD, lo acordado). Copia la dirección solo desde el panel del avatar.
2. Panel → **Prueba con 1 USD de BONK** (dos toques): compra 1 USD y lo vende a los pocos segundos. Te llega por
   Telegram lo que costó y lo que volvió.
3. **Retirar todo a Binance** (dos toques) para probar el retiro, si quieres.
4. Por voz: «¿cuánto hay en la billetera del bot?», «apaga el bot».

## Riesgos que quedan

- Quien controle el contenedor del firmante controla la billetera: por eso va sin dominio, con poco dinero y con topes.
- Quien tome el avatar podría pedir compras malas dentro de los topes (máximo la pérdida diaria y total), pero no
  sacar el dinero a otra dirección.
- Los tokens de pump.fun suelen terminar en cero. Esto no es una recomendación de inversión.
