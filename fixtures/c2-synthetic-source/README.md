# Fuente sintética C.2: no desplegada

Archivos estáticos sin dependencias, secretos, Supabase ni código de producción.
Los JSON usan el formato público de Club San Miguel; son datos inventados de
prueba, no anuncian espectáculos. La fecha explícita debe comprobarse futura
antes de cada ensayo. `example.invalid` es intencional: no permite comprobar
ni atestiguar una compra y debe sustituirse por una URL sintética controlada
una vez exista un origen HTTPS autorizado. La fuente, su dominio exacto y el
destino de compra deben aprobarse en código sin excepciones genéricas de DNS,
TLS, redirección o SSRF; la existencia de esta carpeta no autoriza escrituras.

Para un despliegue futuro se propone un proyecto Vercel nuevo e independiente,
con esta carpeta como raíz, sin repositorio productivo, variables ni conexiones,
y sin comando de build. Usar su dominio `vercel.app` específico y no conectar
el proyecto de RadarRisas. Revisar coste y configuración antes de crearlo; no se
ha creado ni desplegado. Las cabeceras y robots piden no indexar, pero no son un
control de acceso ni garantizan que un buscador respete esa petición. No añadir
datos privados ni credenciales.
