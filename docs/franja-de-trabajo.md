# La franja de trabajo (modo dueño)

Mientras el avatar trabaja en algo que tarda, arriba de la pantalla sale una franja con el avatar en pequeño haciendo
eso mismo. Reemplaza la barra de texto que salía antes con los encargos del taller.

Solo aparece en la página, en sesiones del dueño. No sale en la placa, en las llamadas ni por Telegram.

## Los momentos

| Se ve | Cuándo |
|---|---|
| **Planeando**: mira un plano que se dibuja y se le enciende un bombillo | Al arrancar un encargo, hasta que escribe el primer archivo |
| **Programando**: teclea en el portátil y aparece código | Mientras escribe o ejecuta |
| **Corrigiendo · pasada 2 de 4**: aprieta con una llave una línea roja que se vuelve verde | Cuando una comprobación falló y el taller hace otra pasada |
| **Revisando**: recorre una lista con la lupa y salen los vistos | Durante las comprobaciones del servidor y el revisor independiente |
| **Auditando**: la misma escena de revisar | Durante `auditar_proyecto` |
| **Terminado**: sello verde, pulgar arriba y destellos | Cerró con todas las comprobaciones en verde |
| **Terminado, sin comprobar**: sello ámbar | Cerró, pero el proyecto no tiene nada que el servidor pueda comprobar |
| **Terminó con fallos / Se detuvo / Necesita tu decisión / Cancelado**: sello ámbar o rojo con signo de admiración | Cerró sin pasar las comprobaciones, se acabó el tiempo, quedó bloqueado o lo cancelaste |
| **Creando una imagen**: con boina, pincel y caballete | Mientras se genera una imagen con `generar_imagen` |

Al lado de la escena van el momento, el proyecto con lo que hace en ese instante, el modelo y el tiempo, y cuatro
rayitas de avance (planear, programar, revisar, listo).

El cierre se queda 12 segundos si salió bien y 20 si no. Si mientras hay un encargo pides una imagen, se ve el pintor
hasta que la imagen llega y luego vuelve el encargo.

## Tocar la franja

Se abre el detalle:

- Durante un encargo: qué hace ahora, modelo, tiempo, pasada, pasos, agentes y la última comprobación (✓ o ✗ por cada una).
- Al cerrar: el resultado, tiempo, pasadas, lo que recomendó el revisor y las comprobaciones.
- **Cancelar el encargo**: pide un segundo toque en menos de 6 segundos. Solo funciona en una sesión del dueño.

Mientras el detalle esté abierto, el cierre no se quita solo.

## Lo que no hace todavía

- No convierte el "Terminado" en la tarjeta con el QR (la tarjeta sigue llegando aparte, como antes).
- No muestra escenas para buscar en la web, leer un documento o redactar.
- No sale en el Javi de bolsillo ni en el panel.

## Para probarla sin lanzar un encargo

En la consola del navegador, con la página abierta:

```js
__avatarDebug.work({ active: true, project: 'prueba', model: 'Sonnet 5.5', phase: 'programar', activity: 'escribiendo index.html', seconds: 95, steps: 12, pass: 1, passes: 4 })
__avatarDebug.paint({ on: true, text: 'un faro al atardecer' })
__avatarDebug.work({ active: false })   // la quita
```

`phase` puede ser `planear`, `programar`, `corregir`, `revisar` o `auditar`.

## La lista de pasos (etapa B del taller)

Desde la etapa B la franja ya no adivina en qué va: **el servidor le manda la lista de pasos del encargo** y cuál está
en curso. Así cada forma de trabajo nueva (tubería, paralelo, evaluador) podrá traer sus propios pasos sin cambiar la página.

Con un solo agente la lista es: **Elegir forma → Planear → Programar → Comprobar → Revisor → Listo**.
«Elegir forma» solo aparece cuando de verdad elige el selector, y «Revisor» solo si el revisor está encendido. En una
corrección, «Programar» pasa a llamarse «Corregir · pasada 2».

Qué se ve:

- **Barritas**, una por paso: verde = hecho, azul = en curso, ámbar = detenido esperándote, rojo = ahí falló.
- Debajo, **«3 de 6 · Programar»**.
- En la línea del modelo, el **contador de pasos de la tanda**: «paso 9 de 25».
- Al tocar la franja: la lista completa con sus marcas, la forma de trabajo («Agente único») y los pasos usados.

**Esperando tu decisión.** Si el encargo llega a su límite de pasos, la franja cambia de escena (el avatar levanta la
mano y pregunta «¿Sigo?»), queda en ámbar y se mantiene un minuto y medio. Dile «sí, sigue» al avatar, escríbelo en el
chat o respóndelo por Telegram; si no dices nada, el encargo queda detenido donde iba.

Con una **tubería** la lista cambia: *Elegir forma → Investigar → Construir → Comprobar → Revisor → Listo*. Mientras
investiga, la franja muestra la lupa con el título «Investigando». Si un paso no deja lo que debía ni en el segundo
intento, la barrita de ese paso queda en rojo y el título dice «Se detuvo en un paso».

Con la tubería de revisión la lista es *Auditar → Plan → Aplicar → Comprobar → Revisor → Listo*. Al terminar el plan la
franja queda en ámbar con el título «Plan listo: espera tu «sí»» y la barrita de «Aplicar» en espera.

Con variantes en paralelo la lista es *Variantes · 2 de 3 → Tu elección*: el contador sube cuando cada variante termina y
pasa sus comprobaciones. Al cerrar, la franja queda en ámbar con «Variantes listas: elige una».

Con el orquestador la lista es *Repartir → Partes → Integrar → Comprobar → Revisor → Listo*; durante «Partes» la línea de
actividad dice cuántas van listas («partes: 2 de 3 listas»).

Con una meta (evaluador-optimizador) aparece el paso *Evaluar · ronda 1 de 3* después de «Comprobar», y el trabajo de las
rondas siguientes se llama *Mejorar · ronda 2*. Si no se llega a la meta, la franja cierra en ámbar con «No llegó a la meta».
