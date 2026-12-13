# Guía: código con lógica (módulos, cálculos, validaciones)

Léela cuando el encargo tenga lógica que se pueda probar, no solo páginas.

- Escribe pruebas y déjalas ejecutables con `npm test` (script `test` en el `package.json` de la raíz). Si usas lint,
  que corra con `npm run lint`.
- Al cerrar, el servidor ejecuta `npm test` y `npm run lint` si existen esos scripts. Si fallan, recibes la salida literal
  para otra pasada. Quitar una prueba que falla cuenta como fallo.
- No dejes procesos corriendo (servidores, watchers). Si pruebas algo con un servidor temporal, apágalo.
- Instala dependencias solo dentro del proyecto (`npm install`, nunca global).
