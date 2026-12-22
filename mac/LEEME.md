# Javi para Mac (app nativa)

Una ventana nativa que muestra el avatar (la misma página del servidor) y agrega lo que una página no puede hacer:
quedarse en una esquina encima de las demás ventanas, una tecla global, un icono en la barra de menús y avisos del Mac
aunque la ventana esté cerrada. No lleva lógica ni claves: todo corre en el servidor.

Guía de uso: [../docs/app-mac.md](../docs/app-mac.md).

## Compilar e instalar

Necesita Xcode (o sus herramientas de línea de comandos). Desde esta carpeta:

```sh
./compilar.sh instalar     # compila y copia Javi.app a ~/Applications
```

- `./compilar.sh` solo compila en `build/Javi.app`.
- `JAVI_URL=http://127.0.0.1:3000 ./compilar.sh` la apunta a un servidor local (para pruebas). La dirección queda fija
  al compilar; la app no deja cambiarla.
- La firma es local (sin cuenta de desarrollador): sirve en el Mac donde se compiló.
- Después de volver a compilar, macOS puede pedir otra vez el permiso del micrófono.

## Archivos

- `Javi/main.swift`: toda la app (ventana, tamaños, menús, tecla global, barra de menús, avisos).
- `Info.plist`: nombre, identificador, textos de permiso del micrófono y la cámara.
- `compilar.sh`: compila, arma el icono desde `public/img/app/icono-1024.png` y firma.

## Autoprueba

`build/Javi.app/Contents/MacOS/Javi --prueba <carpeta>` abre la ventana unos segundos, guarda `estado.json` y
`ventana.png` en esa carpeta y sale. No pide permisos ni muestra notificaciones.
