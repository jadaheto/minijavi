# Salud en el avatar

Solo en modo dueño. Un atajo de tu iPhone lee la app Salud (lo que miden el teléfono y el Apple Watch) y lo envía a tu
servidor. El avatar te lo cuenta, lo muestra en un panel y lo compara con tu propio promedio. **No diagnostica ni da
consejo médico.**

## Qué le puedes pedir

- «Javi, ¿cómo voy de salud hoy?» · «¿cómo dormí?» · «¿cómo va mi semana?» · «¿y el mes?»
- «¿Cómo está mi ritmo en reposo?» · «¿cuánto peso?» · «¿cómo está mi presión?»
- «¿Qué medicamentos tomé hoy?» · «¿qué hay del ciclo?»

Sale el panel con los anillos (pasos, ejercicio, energía), las cifras con su tendencia, la semana en barras y las notas
del día. También funciona por Telegram (en texto) y en la placa (pasos con su anillo). En el resumen de la mañana sale
una línea con cómo dormiste y los pasos de ayer.

Los datos **no son en vivo**: llegan cuando corre el atajo. Si de hoy no ha llegado nada, el avatar lo dice.

## Configuración en el servidor

| Variable | Para qué |
|---|---|
| `SALUD_CLAVE` | Clave del atajo, de 24 caracteres o más. Solo sirve para enviar datos: no lee nada ni da acceso al panel. |
| `SALUD_DIAS` | Días que se guardan (90). |
| `SALUD_META_PASOS`, `SALUD_META_EJERCICIO`, `SALUD_META_ENERGIA`, `SALUD_META_SUENO` | Metas de los anillos (8000, 30, 500, 7). |
| `SALUD=0` | Lo apaga. |

Los datos quedan en la base del avatar, fuera del respaldo diario que va a Telegram. `DELETE /owner/salud` (desde el
panel) los borra todos.

## Qué recibe el servidor

`POST https://TU-DOMINIO/api/salud` con la cabecera `Authorization: Bearer TU_CLAVE` y un JSON como este. Todos los campos
son opcionales; manda los que tengas:

```json
{
  "dia": "2026-12-21",
  "pasos": 8123, "energia_kcal": 540, "ejercicio_min": 32, "de_pie_h": 10, "distancia_km": 5.4,
  "sueno_h": 6.8,
  "ritmo_reposo": 58, "ritmo_medio": 71, "variabilidad_ms": 45, "oxigeno_pct": 97,
  "peso_kg": 81.6, "grasa_pct": 22.5, "presion_sis": 121, "presion_dia": 78,
  "entrenamientos": [{ "tipo": "Caminata", "min": 38, "kcal": 190, "km": 3.2 }],
  "medicamentos": [{ "nombre": "…", "dosis": "…", "tomado": true }],
  "ciclo": { "flujo": "ligero", "notas": "…" }
}
```

- Sin `dia` se toma hoy. Se acepta hasta 7 días atrás (para reenviar días que faltaron).
- Los números pueden ir como texto y con coma decimal («6,8»). Un campo vacío se ignora (no cuenta como cero).
- Lo último que llega de un día reemplaza lo anterior de ese día.
- Si un campo trae varias muestras (una lista o varios renglones), el servidor suma lo que se acumula (pasos, energía,
  ejercicio, distancia, horas de pie, sueño) y promedia lo demás.
- La respuesta dice qué se guardó y, en `por_que`, el motivo de cada campo descartado (nombre que no existe, llegó en
  cero, no llegó un número, fuera de rango); nunca devuelve tus valores.

## Armar el atajo en el iPhone

Apple no publica la lista de datos que la app Atajos puede leer de Salud, así que algunos pasos se confirman en tu
teléfono. En la app **Atajos** → **+**:

1. **Texto**: pega tu clave (`SALUD_CLAVE`). Renombra la variable a «Clave».
2. Por cada dato que quieras, agrega **Buscar muestras de salud** (Find Health Samples):
   - Tipo: el dato (Pasos, Energía activa, Minutos de ejercicio, Frecuencia cardíaca en reposo, Peso…).
   - Filtro: «Fecha de inicio» **es hoy**.
   - Después, **Calcular estadísticas** → **Suma** para pasos, energía, ejercicio y distancia; **Promedio** o
     **Más reciente** para ritmo, variabilidad, oxígeno, peso y presión.
   - Para el sueño: Tipo «Análisis del sueño», de las últimas 24 horas; suma las duraciones de lo que esté «dormido»
     y pásalo a horas.
3. **Diccionario**: una fila por dato con el nombre de la tabla de arriba (`pasos`, `sueno_h`, `ritmo_reposo`…) y el
   resultado de su paso.
4. **Obtener contenido de URL**: URL `https://TU-DOMINIO/api/salud`, método **POST**, cuerpo **JSON** = el diccionario;
   en **Cabeceras** agrega `Authorization` con el valor `Bearer ` seguido de la variable Clave.
5. Ejecuta el atajo a mano una vez: te pedirá permiso para leer cada dato de Salud y para conectarse a tu dominio.
   Elige «Permitir siempre».

**Que corra solo:** en la pestaña **Automatización**, crea una con un disparador que ocurra con el teléfono
**desbloqueado** (por ejemplo «Al abrir la app» de una que uses todos los días, o «Alarma» al apagarla) y elige
ejecutarla sin preguntar. Los datos de Salud se cifran cuando el iPhone está bloqueado: un disparador de madrugada
(«Hora del día» a las 3:00) probablemente falle. Lo ideal son dos disparos: uno en la mañana (trae el sueño) y otro
en la noche (cierra el día).

**Sin confirmar en la documentación de Apple** (se ve al armarlo): si Atajos deja leer **medicamentos** y **ciclo**,
y los nombres exactos de las acciones en español. Si tu iPhone no ofrece esos tipos, el resto funciona igual y esos
dos quedarían para una app propia más adelante.
