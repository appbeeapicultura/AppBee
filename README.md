# AppBee 2.0 — primera base

Esta es la primera entrega de desarrollo. Está separada de la AppBee publicada.

## Qué incluye esta fase
- Inicio de sesión y registro con Supabase Auth.
- Lectura de colmenares y colmenas desde las tablas existentes.
- Selección de colmena en pantalla.
- Transcripción de voz en español mediante el reconocimiento disponible en el navegador.
- Detección básica del número de colmena mencionado.
- No guarda revisiones todavía: esto es intencionado hasta que terminemos el sistema de interpretación y confirmación.

## Configuración
1. Abre `config.js`.
2. Sustituye `PEGA_AQUI_TU_PROJECT_URL` por la URL del proyecto Supabase.
3. Sustituye `PEGA_AQUI_TU_ANON_PUBLIC_KEY` por la clave pública `anon` o `publishable`.
4. No uses nunca `service_role`, contraseñas ni claves privadas en el navegador.

## Publicación de prueba
Puedes subir estos archivos a un repositorio GitHub NUEVO, distinto del que contiene la AppBee actual, y activar GitHub Pages.

## Importante
- La primera prueba debe hacerse con la cuenta y los datos que ya utilizas, pero esta versión solo lee `apiaries` y `hives`.
- No ejecuta SQL ni modifica tablas o políticas.
- El reconocimiento de voz depende del navegador. En algunos navegadores el audio puede procesarse mediante servicios del propio proveedor.
- Todavía no se debe utilizar como registro apícola definitivo.
