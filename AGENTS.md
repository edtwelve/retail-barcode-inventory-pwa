# Reglas de Arquitectura — Retail Barcode Inventory PWA

## 1. Stack Obligatorio
- React + Vite + TypeScript + Tailwind CSS.
- Backend: Supabase (`@supabase/supabase-js`) usando únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- Escáner de códigos de barras: `html5-qrcode` (compatibilidad Android Chrome e iOS Safari).

## 2. Reglas de Seguridad e Integridad (No negociables)
- Prohibido ejecutar `.update()` directo sobre `variants.stock_qty` desde el frontend.
- Toda venta debe ejecutarse exclusivamente vía RPC `register_sale_by_barcode(p_barcode, p_qty, p_note)`.
- Todo ajuste, entrada, reserva o devolución debe ejecutarse vía RPC `admin_adjust_stock(...)`.
- Los costos de compra viven aislados en `variant_costs` y solo se consultan o muestran cuando `role === 'admin'`.
- Ninguna clave real ni el nombre real de la tienda debe quedar quemado en el código fuente; usar variables de entorno (`VITE_*`) para mantener el proyecto marca blanca.

## 3. Reglas de UX Móvil y Rendimiento
- Diseño mobile-first pensando en uso con una mano dentro de una tienda física.
- El escáner debe incluir botón de linterna y buscador manual de respaldo a un solo toque.
- Toda foto subida por el admin debe comprimirse en el navegador a WebP (máx. 800px de ancho, calidad 0.75) antes de enviarse a Supabase Storage.

## 4. Disciplina de Desarrollo
- Mantener saltos de línea LF.
- Hacer cambios pequeños, enfocados únicamente en la tarea solicitada.
- Consultar antes de instalar dependencias nuevas en `package.json`.
- No modificar archivos de configuración de Git ni `.env.local`.