# Guía: sitios y páginas (lo que se ve en un navegador)

Léela cuando el encargo sea una landing, una página, un juego o una app web sin servidor.

- Deja la versión lista para publicar en la carpeta `sitio/`, con un `sitio/index.html`. Esa carpeta se publica sola.
- Debe ser estática y funcionar desde una subruta: usa rutas RELATIVAS (`css/x.css`, no `/css/x.css`) y no dependas de un
  servidor propio.
- Formularios de contacto: envía un POST JSON a la dirección de formularios que te dieron en las instrucciones, con
  `{proyecto, nombre, contacto, mensaje, autoriza: true}` (el valor de `proyecto` también está en las instrucciones).
  Incluye una casilla de autorización de tratamiento de datos y no envíes sin ella. El servidor responde `{ok: true}` si
  se guardó.
- Ningún script ni hoja de estilos puede venir de otro servidor. Si necesitas una librería, cópiala de la carpeta de
  librerías del taller a `sitio/vendor/`.
- Antes de terminar verifica que cada enlace, imagen, estilo y script local exista con ese nombre exacto. Al cerrar, el
  servidor revisa eso mismo y, si falla, te devuelve la lista.
- Lee también la guía `diseno.md` antes de escribir la primera línea de HTML o CSS.
