# Reglas de Arquitectura — Retail Barcode Inventory PWA

## 1. Stack Obligatorio
- React + Vite + TypeScript + Tailwind CSS.
- Backend: Supabase (`@supabase/supabase-js`) usando únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- Escáner de códigos de barras: `html5-qrcode` (compatibilidad Android Chrome e iOS Safari).

## 2. Reglas de Seguridad e Integridad (No negociables)
- Prohibido ejecutar `.update()` directo sobre `variants.stock_qty` desde el frontend.
- Toda venta debe ejecutarse exclusivamente vía RPC `register_sale(p_variant_id, p_barcode, p_qty, p_sale_price_cop, p_payment_method, p_amount_paid_cop, p_note)`.
- Al confirmar una venta, mostrar selector de método de pago (`efectivo`, `nequi`, `daviplata`, `transferencia`, `tarjeta`, `mixto`), opción de precio con descuento y toggle de pago completo vs. abono parcial (exigiendo nota breve cuando haya descuento o saldo pendiente).
- Si una variante (ej. zapatillas) se crea sin código de barras, enviar `barcode: null` para que PostgreSQL genere el código interno `INT-...` y ofrecer vista imprimible de etiquetas QR para el rol `admin`.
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

## 5. Sistema Visual y Modo Oscuro (Tailwind v4)
- Paleta marca blanca estilo sneaker (Carmesí, Suela clara y Carbón):
  - Modo claro: fondo `#F5F5F6`, superficies `#FFFFFF`, bordes `#E4E4E7`, texto `#111113`, acento primario `#B91C1C` (hover `#991B1B`).
  - Modo oscuro: fondo `#0B0B0D`, superficies `#161619`, bordes `#27272A`, texto `#F4F4F5`, acento primario `#DC2626` (hover `#EF4444` para contraste en fondo oscuro).
- Colores semánticos: usar `emerald` para acciones positivas de venta/pago completo y `amber` para descuentos o saldos pendientes, diferenciándolos del rojo de marca y de los errores.
- El modo oscuro manual se controla agregando/quitando la clase `.dark` en `<html>` usando `@custom-variant dark (&:where(.dark, .dark *));` en `src/index.css`.
- Soportar `import.meta.env.VITE_STORE_LOGO_URL` opcional en el login y barra superior (si no existe, mostrar el ícono genérico actual).