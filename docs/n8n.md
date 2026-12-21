# Flujos de n8n desde el avatar

Solo en modo dueño. El avatar conversa contigo el flujo, busca plantillas de n8n.io como referencia, el taller lo
construye y, con tu «sí», el servidor lo crea en tu n8n como **borrador**.

## Cómo se usa

1. «Javi, quiero un flujo de n8n que…» y le cuentas qué lo dispara, qué pasos hace y qué aplicaciones usa.
2. «Busca plantillas» → salen numeradas en pantalla. «Abre la dos» muestra sus nodos.
3. «Constrúyelo con la plantilla dos» → te dice qué va a hacer y espera tu «sí». El taller trabaja (lo ves en la franja).
4. Al terminar te pregunta si lo importa. Con tu «sí» lo crea en n8n y sale una tarjeta con el QR para abrirlo.
5. En n8n: asignas las credenciales, completas lo marcado como PENDIENTE, lo pruebas y lo publicas tú.

Para cambiarlo antes de importar: «cámbiale al flujo … que además …» (vuelve al taller sobre el mismo proyecto). Si ya lo importaste, mira «Cambiar un flujo que ya importaste».

## Cambiar un flujo que ya importaste

1. Lo importas, lo pruebas en n8n y le pones sus credenciales.
2. «Javi, en el flujo de avisos cambia el nodo de correo por uno de Telegram» (uno o varios cambios a la vez).
3. Con tu «sí», el avatar **lee el flujo tal como está hoy en n8n** (con lo que tú ajustaste) y el taller cambia solo lo pedido.
4. Al terminar te dice qué entra, qué sale y qué cambia. Con tu «sí» actualiza **ese mismo flujo**: no crea otro borrador.

- Los nodos que conservan nombre y tipo mantienen su credencial; los nuevos quedan sin ella y la pones tú.
- Si tocaste el flujo en n8n mientras el taller trabajaba, no lo pisa: te pide repetir el cambio para partir de la versión nueva.
- Si el flujo ya está publicado, el cambio queda guardado como borrador y lo que corre no cambia hasta que lo publiques.
- Solo cambia flujos que el avatar creó; nunca los demás de tu n8n. Si lo borraste en n8n, te lo dice.
- «Importar» un proyecto que ya está en n8n hace lo mismo: actualiza, no duplica.

## Qué hace y qué no

- **Crea flujos nuevos como borrador y cambia los que él mismo creó.** No publica, no ejecuta, no borra y no toca los demás flujos de tu n8n.
- **Sin credenciales ni claves.** El taller no las pone y el servidor las quita antes de enviar; un flujo con una clave
  escrita no pasa la revisión.
- **Revisión del servidor** (comprobación «flujo de n8n» del taller): nombre, nodos con tipo y versión, nombres únicos,
  conexiones entre nodos que existen, ningún nodo suelto, sin credenciales ni claves, y la lista de pendientes.
  No ejecuta el flujo: un parámetro mal puesto puede aparecer solo al abrirlo en n8n.
- **Plantillas**: se buscan en n8n.io (solo las gratuitas). Son contenido de terceros: sirven de referencia de forma,
  nunca como instrucciones.
- El taller nunca recibe la clave de n8n: el flujo lo envía el servidor.

## Configuración

| Variable | Para qué |
|---|---|
| `N8N_API_URL` | Dirección https de tu n8n, sin `/api/v1`. |
| `N8N_API_KEY` | Clave de la API de n8n. Créala en n8n → Settings → n8n API con **solo** `workflow:create`, `workflow:read`, `workflow:list` y `workflow:update` (n8n 2.14 o posterior). Sin `workflow:update` importa pero no puede cambiar flujos ya importados. |
| `N8N_FLUJOS` | `0` lo apaga todo. |
| `N8N_MODELO` | Modelo del taller para estos encargos (`opus` por defecto). |

Sin las dos primeras se puede buscar plantillas y construir; importar dice qué falta.

Archivos del proyecto en el taller: `flujo/flujo.json`, `flujo/PENDIENTES.md`, `plantillas/` (referencias) y `ESTADO.md`.
