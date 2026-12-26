# AppBee 2.0 · Asistente apícola con IA

Esta versión conecta la aplicación web con Groq mediante una Supabase Edge Function. La clave privada de Groq permanece en Supabase y nunca se incluye en el navegador ni en GitHub.

## Qué incluye

- Inicio de sesión y registro con Supabase Auth.
- Carga de colmenares y colmenas desde las tablas existentes.
- Grabación de audio desde el navegador con botón iniciar/detener.
- Transcripción en español mediante Groq Whisper Large V3 Turbo.
- Varias grabaciones acumuladas por colmena durante la sesión.
- Detección del número de colmena dicho en voz alta y confirmación antes de cambiar de colmena.
- Interpretación apícola mediante Groq GPT-OSS 20B y cumplimentación de los campos de revisión.
- La IA no guarda nada por sí sola: el usuario revisa los campos y pulsa expresamente «Guardar revisión».
- Comprobación automática al iniciar sesión de la conexión con Groq y disponibilidad de los dos modelos.
- Historial de revisiones guardadas en Supabase.
- Niveles, cantidades y transcripción original guardados dentro de `inspections.custom_values` (JSONB).
- RLS y autenticación de Supabase conservadas.
- Interfaz amarilla miel, controles grandes y diseño adaptable.

## Antes de publicar

1. Comprueba en `config.js` que `SUPABASE_URL` y `SUPABASE_ANON_KEY` corresponden a tu proyecto. La clave del navegador debe ser la clave pública `anon` o `publishable`; nunca uses `service_role` ni una clave secreta.
2. En Supabase, abre **Project Settings → Edge Functions → Secrets** y comprueba que existe el secreto `GROQ_API_KEY`. No lo pongas en `config.js`, `app.js`, GitHub ni en ningún archivo público.
3. Despliega la función de esta carpeta con el nombre exacto `appbee-ai` (instrucciones debajo).
4. Deja activada la verificación JWT (`verify_jwt = true`). La aplicación llama a la función con la sesión iniciada de Supabase.
5. Publica el contenido de esta carpeta en HTTPS. El micrófono del navegador necesita un contexto seguro (HTTPS o localhost).

## Desplegar la función de IA en Supabase

### Opción A: Supabase Dashboard

1. Abre tu proyecto Supabase.
2. Entra en **Edge Functions** y crea una función nueva llamada `appbee-ai`.
3. Abre el editor de la función y sustituye el contenido de `index.ts` por el archivo `supabase/functions/appbee-ai/index.ts` de este proyecto.
4. Pulsa **Deploy**.
5. Confirma que la función aparece desplegada con el nombre `appbee-ai`.
6. Comprueba que `GROQ_API_KEY` está guardada en Secrets. No copies el valor en el código.

### Opción B: Supabase CLI

Desde la carpeta del proyecto, con Supabase CLI instalado y vinculado al proyecto correcto:

```bash
supabase login
supabase link --project-ref feibgaztzjlvnlscwjxu
supabase functions deploy appbee-ai
```

El archivo `supabase/config.toml` mantiene `verify_jwt = true` para esta función. Si se despliega desde otro proyecto, revisa primero el `project-ref` y la configuración local.

## Publicar la web

Puedes subir `index.html`, `styles.css`, `app.js` y `config.js` a un repositorio privado o a un repositorio GitHub Pages. Si utilizas GitHub Pages, activa HTTPS y publica desde la rama/carpeta correcta. La función de IA no se publica en GitHub Pages: se despliega en Supabase.

## Esquema de base de datos esperado

La aplicación utiliza las tablas existentes `apiaries`, `hives` e `inspections`. Para guardar los datos estructurados adicionales utiliza la columna `inspections.custom_values` de tipo `jsonb`, que forma parte del esquema AppBee confirmado para este proyecto. No se incluye una migración SQL porque no hace falta añadir columnas si tu base de datos conserva ese esquema.

Campos consultados en `inspections`: `id`, `user_id`, `hive_id`, `created_at`, `queen_seen`, `eggs`, `brood`, `eggs_age`, `honey`, `pollen`, `varroa`, `free_space`, `feeding_done`, `feed_type`, `general_condition`, `notes`, `custom_values`.

## Prueba funcional recomendada

1. Abre la web publicada en Chrome o Edge actualizado.
2. Inicia sesión con tu usuario Supabase.
3. Abre un colmenar y selecciona una colmena.
4. Permite el acceso al micrófono.
5. Pulsa «Empezar a hablar», dicta una observación y pulsa «Detener grabación».
6. Comprueba que aparece la transcripción.
7. Pulsa «Interpretar transcripción» y revisa los campos que completa la IA.
8. Solo cuando todo sea correcto, pulsa «Guardar revisión».
9. Comprueba que aparece en el historial de esa colmena.
10. Al iniciar sesión, AppBee debe mostrar «IA conectada · transcripción e interpretación disponibles». Si aparece un error, revisa el despliegue y el secreto antes de usarla.

## Seguridad y límites

- La clave de Groq solo se lee en la Edge Function mediante `Deno.env.get("GROQ_API_KEY")`.
- La función exige JWT de Supabase. No desactives `verify_jwt` para hacer funcionar la aplicación.
- No se utiliza la clave `service_role` en el frontend.
- Las políticas RLS existentes siguen controlando el acceso a los datos.
- Groq aplica límites y tarifas según cuenta, modelo y uso. No se garantiza uso ilimitado ni gratuidad permanente.
- La calidad de la interpretación depende de la claridad del audio. Revisa siempre los datos antes de guardarlos.
- El micrófono requiere HTTPS, salvo en localhost.
