# Retail Barcode Inventory PWA

Aplicación Web Progresiva (PWA) marca blanca y *mobile-first* para el control de inventario, escaneo de códigos de barras/QR y registro de ventas en tiendas físicas de retail. Diseñada para operar con una sola mano desde teléfonos Android e iOS sobre una arquitectura *serverless* respaldada por PostgreSQL en Supabase.

---

## El problema que resuelve

En tiendas físicas con rotación rápida (como calzado o indumentaria) donde varios vendedores atienden de forma simultánea, el inventario manejado en hojas de cálculo o herramientas desconectadas suele presentar cuatro fallas críticas:

1. **Condiciones de carrera en stock:** dos vendedores venden la última unidad de una talla al mismo tiempo y generan inventario negativo o descuadres.
2. **Exposición de información sensible:** los vendedores necesitan consultar precios y disponibilidad, pero no deben acceder a costos de compra ni márgenes de ganancia.
3. **Artículos sin etiqueta de fábrica:** muchos productos (por ejemplo, zapatillas o lotes importados) llegan sin código de barras estándar EAN/UPC.
4. **Fricción operativa en piso de venta:** depender de lectores láser propietarios o interfaces de escritorio lentas retrasa el cierre de ventas y dificulta la auditoría de caja (descuentos, pagos mixtos o abonos parciales).

Esta PWA resuelve esos cuatro puntos centralizando la lógica transaccional en PostgreSQL y entregando una interfaz ligera instalable en el móvil sin pasar por tiendas de aplicaciones.

---

## Arquitectura general

```text
+-------------------------------------------------------------------+
|                     Cliente Móvil / Escritorio                    |
|              PWA (React 19 + TypeScript + Tailwind v4)            |
|                 alojada en Cloudflare Pages (HTTPS)               |
|                                                                   |
|  - Escáner 1D/2D (html5-qrcode) + Buscador manual                 |
|  - Compresión de imágenes a WebP en cliente (HTML Canvas)         |
|  - Generación de hojas QR imprimibles (qrcode)                    |
|  - Service Worker network-first (sin caché en APIs)               |
+---------------------------------+---------------------------------+
                                  |
                         HTTPS / JWT (anon key)
                                  |
                                  v
+-------------------------------------------------------------------+
|                             Supabase                              |
|                                                                   |
|  +-----------------------+   +---------------------------------+  |
|  |     Supabase Auth     |   |        Supabase Storage         |  |
|  |  Sesión JWT por rol   |   |   Imágenes optimizadas (.webp)  |  |
|  |   (admin / staff)     |   |   con acceso controlado         |  |
|  +-----------+-----------+   +---------------------------------+  |
|              |                                                    |
|              v                                                    |
|  +-------------------------------------------------------------+  |
|  |                  PostgreSQL + Row Level Security            |  |
|  |                                                             |  |
|  |  Tablas: products, variants, variant_costs (solo admin),    |  |
|  |          inventory_movements (Kardex inmutable), profiles   |  |
|  |                                                             |  |
|  |  RPCs atómicas (FOR UPDATE):                                |  |
|  |    - register_sale(...)                                     |  |
|  |    - admin_adjust_stock(...)                                |  |
|  +-------------------------------------------------------------+  |
+-------------------------------------------------------------------+
```

---

## Decisiones clave de ingeniería

### 1. Integridad de inventario con Kardex inmutable y RPCs atómicas (`FOR UPDATE`)
- **Cómo funciona:** el frontend tiene estrictamente prohibido ejecutar `.update()` directo sobre `variants.stock_qty`. Toda mutación de existencias pasa por funciones RPC en PostgreSQL: `register_sale(...)` para ventas y `admin_adjust_stock(...)` para entradas, ajustes, reservas y devoluciones.
- **Por qué importa:** dentro de cada RPC, PostgreSQL adquiere un bloqueo pesimista a nivel de fila (`SELECT ... FOR UPDATE`) sobre la variante afectada, valida que exista stock suficiente, actualiza el saldo y escribe un registro inmutable en `inventory_movements` con `quantity_delta` y `stock_after`. Esto elimina condiciones de carrera entre vendedores concurrentes y deja una trazabilidad completa tipo Kardex.

### 2. RBAC reforzado en base de datos (RLS) y aislamiento físico de costos
- **Cómo funciona:** los permisos por rol (`admin` vs. `staff`) se hacen cumplir mediante políticas de *Row Level Security* (RLS) en PostgreSQL, no únicamente ocultando botones en la interfaz. Además, los costos de compra viven en una tabla físicamente separada (`variant_costs`) protegida por RLS exclusivo para `admin`.
- **Por qué importa:** incluso si un usuario con rol `staff` inspecciona el tráfico de red o consulta directamente la API REST de Supabase usando su JWT válido, PostgreSQL bloquea el acceso a `variant_costs` y a las operaciones administrativas. El aislamiento físico en otra tabla evita fugas accidentales en `SELECT *` o *joins* de catálogo.

### 3. Compresión de imágenes WebP en el navegador con HTML Canvas
- **Cómo funciona:** antes de subir la fotografía de una variante a Supabase Storage, `src/lib/imageCompression.ts` procesa el archivo localmente con la API nativa de HTML Canvas, redimensionándolo a un máximo de `800 px` de ancho y codificándolo a `image/webp` con calidad `0.75`.
- **Por qué importa:** las fotografías tomadas con teléfonos modernos suelen pesar entre 3 MB y 8 MB. Comprimir en el cliente reduce el consumo de datos móviles en tienda, acelera la subida y mantiene controlado el almacenamiento y ancho de banda en Supabase Storage sin necesidad de servidores intermedios ni dependencias pesadas de procesamiento de imágenes.

### 4. Escaneo dual 1D/2D, códigos internos `INT-...` y hojas QR imprimibles
- **Cómo funciona:** el componente `BarcodeScanner` utiliza `html5-qrcode` (compatible con Android Chrome e iOS Safari) configurado para decodificar formatos 1D (`EAN-13`, `EAN-8`, `UPC-A`, `UPC-E`, `Code 128`, `Code 39`) y 2D (`QR`), con botón de linterna y acceso a búsqueda manual en un toque. Cuando una variante se registra sin código de barras de fábrica (`barcode: null`), PostgreSQL genera automáticamente un identificador interno con prefijo `INT-...`. Para esos productos, el rol `admin` dispone de `QrLabelSheet` (respaldado por la librería `qrcode`) para imprimir hojas de etiquetas QR listas para pegar en cajas o prendas.
- **Por qué importa:** elimina la dependencia de hardware dedicado y cubre tanto inventario con código comercial estándar como artículos sin etiquetado de fábrica (como calzado).

### 5. Trazabilidad de caja y exportación CSV compatible con Shopify
- **Cómo funciona:** el flujo de venta (`SaleConfirmModal`) registra el método de pago (`efectivo`, `nequi`, `daviplata`, `transferencia`, `tarjeta`, `mixto`), diferencia el precio de lista frente al precio vendido con descuento, soporta pago completo o abono parcial con cálculo de saldo pendiente y exige una nota justificativa siempre que exista descuento o saldo por cobrar. Adicionalmente, `src/lib/csvExport.ts` genera archivos CSV con las columnas estándar de importación de catálogo de Shopify (`Handle`, `Title`, `Option1/Option2`, `Variant SKU`, `Variant Inventory Qty`, `Variant Price`, `Variant Barcode`, `Image Src`).
- **Por qué importa:** permite cuadrar caja al cierre del día con visibilidad real sobre descuentos y cartera pendiente (filtrable por `Historial` para `admin` y `Mis Ventas` para `staff`), y facilita migrar o sincronizar el catálogo hacia un canal de e-commerce sin reescribir manualmente cientos de variantes.

### 6. PWA instalable con Service Worker `network-first` sin caché transaccional
- **Cómo funciona:** la aplicación incluye `public/manifest.webmanifest` y un Service Worker propio (`public/sw.js`) con estrategia estrictamente `network-first` limitada a solicitudes de navegación (`request.mode === 'navigate'`) del mismo origen. Al activarse limpia cualquier caché previo y, si no hay conectividad, devuelve una pantalla *offline* controlada (`503`) con botón de reintento. Ninguna petición `POST` ni llamadas a dominios externos (Supabase Auth, PostgREST, RPCs o Storage) se interceptan ni se cachean.
- **Por qué importa:** en un sistema de inventario transaccional, servir stock en caché o simular ventas *offline* genera sobreventas inevitables. Esta arquitectura ofrece experiencia instalable en pantalla de inicio (`standalone`) garantizando que toda consulta y venta refleje el estado real de PostgreSQL.

---

## Stack tecnológico

Dependencias reales definidas en [`package.json`](package.json):

| Capa | Tecnología | Versión | Uso en el proyecto |
| --- | --- | --- | --- |
| UI / Framework | `react` & `react-dom` | `^19.3.1` | Interfaz declarativa con vistas cargadas bajo demanda (`lazy`/`Suspense`) |
| Lenguaje | `typescript` | `~7.0.2` | Tipado estricto de modelos de base de datos, RPCs y componentes |
| Bundler | `vite` + `@vitejs/plugin-react` | `^8.4.0` / `^6.3.0` | Desarrollo rápido con HMR y empaquetado optimizado para producción |
| Estilos | `tailwindcss` + `@tailwindcss/vite` | `^4.3.5` | Diseño *mobile-first* y modo claro/oscuro manual vía clase `.dark` |
| Backend / SDK | `@supabase/supabase-js` | `^2.120.0` | Autenticación JWT, consultas protegidas por RLS, RPCs y Storage |
| Escáner | `html5-qrcode` | `^2.3.9` | Lectura de códigos 1D y QR desde cámara en Android Chrome e iOS Safari |
| Etiquetas QR | `qrcode` | `^1.5.4` | Generación en cliente de códigos QR para hojas imprimibles |
| Iconografía | `lucide-react` | `^1.89.0` | Iconos ligeros con *tree-shaking* |
| Linter | `oxlint` | `^1.94.0` | Análisis estático rápido |

---

## Estructura del proyecto

```text
.
├── public/
│   ├── icons/                  # Iconos PWA (192x192, 512x512, apple-touch-icon)
│   ├── manifest.webmanifest    # Manifiesto de instalación PWA
│   └── sw.js                   # Service Worker network-first sin caché de API
├── src/
│   ├── components/
│   │   ├── AddInventoryView.tsx   # Alta de productos/variantes y carga WebP (admin)
│   │   ├── AppShell.tsx           # Navegación por rol, tema oscuro e instalación PWA
│   │   ├── BarcodeScanner.tsx     # Escáner 1D/2D con linterna y fallback manual
│   │   ├── CatalogView.tsx        # Catálogo, búsqueda, costos (admin) y export CSV
│   │   ├── EditVariantModal.tsx   # Edición de variantes y costos (admin)
│   │   ├── HistoryView.tsx        # Auditoría Kardex y trazabilidad de caja
│   │   ├── LoginForm.tsx          # Inicio de sesión con soporte marca blanca
│   │   ├── QrLabelSheet.tsx       # Vista imprimible de etiquetas QR (INT-...)
│   │   ├── SaleConfirmModal.tsx   # Confirmación de venta, pagos, descuentos y abonos
│   │   ├── SellView.tsx           # Flujo rápido de venta con una mano
│   │   └── StockAdjustModal.tsx   # Ajustes/entradas/reservas vía RPC (admin)
│   ├── context/
│   │   ├── AuthContext.tsx        # Estado de sesión y perfil de rol (admin/staff)
│   │   └── ThemeContext.tsx       # Persistencia de tema claro/oscuro
│   ├── hooks/
│   │   └── usePwaInstall.ts       # Captura de beforeinstallprompt para instalar PWA
│   ├── lib/
│   │   ├── csvExport.ts           # Exportador CSV compatible con Shopify
│   │   ├── imageCompression.ts    # Compresión WebP en cliente (HTML Canvas)
│   │   └── supabase.ts            # Cliente Supabase inicializado vía VITE_*
│   └── types/
│       └── database.ts            # Contratos TypeScript de tablas, RPCs y exportaciones
├── .env.example                # Plantilla de variables de entorno marca blanca
└── package.json
```

---

## Instalación local

### Requisitos previos
- Node.js 20+ y npm.
- Un proyecto de Supabase configurado con el esquema relacional (`products`, `variants`, `variant_costs`, `inventory_movements`, `profiles`), políticas RLS, bucket de Storage para imágenes y funciones RPC (`register_sale`, `admin_adjust_stock`).

### Pasos

1. **Clonar el repositorio e instalar dependencias:**
   ```bash
   git clone <url-del-repositorio>
   cd retail-barcode-inventory-pwa
   npm install
   ```

2. **Configurar variables de entorno:**
   Copia `.env.example` a `.env.local` y completa las credenciales públicas de tu proyecto de Supabase y la identidad marca blanca de tu tienda:
   ```bash
   cp .env.example .env.local
   ```

   | Variable | Requerida | Descripción |
   | --- | --- | --- |
   | `VITE_SUPABASE_URL` | Sí | URL pública de tu proyecto en Supabase |
   | `VITE_SUPABASE_ANON_KEY` | Sí | Clave pública `anon` (nunca usar `service_role`) |
   | `VITE_STORE_NAME` | Sí | Nombre visible de la tienda en login y barra superior |
   | `VITE_STORE_LOGO_URL` | No | URL pública del logotipo; si se omite, se muestra un ícono genérico |

3. **Ejecutar el servidor de desarrollo:**
   ```bash
   npm run dev
   ```

4. **Verificación de tipos, compilación y linter:**
   ```bash
   npm run lint
   npm run build
   npm run preview
   ```

> **Nota sobre la cámara en desarrollo:** los navegadores móviles exigen un contexto seguro (`HTTPS` o `localhost`) para habilitar `getUserMedia` y registrar el Service Worker. Para probar el escáner desde un teléfono en red local, utiliza un túnel HTTPS o despliega en un entorno de vista previa.

---

## Despliegue en Cloudflare Pages

1. Sube el repositorio a GitHub/GitLab y crea un nuevo proyecto en **Cloudflare Pages** conectado a ese repositorio.
2. Configura los parámetros de compilación:
   - **Framework preset:** `Vite` (o `None`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Agrega las variables de entorno en **Settings -> Environment variables** (tanto en *Production* como en *Preview* si aplica):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_STORE_NAME`
   - `VITE_STORE_LOGO_URL` *(opcional)*
4. Inicia el despliegue. Cloudflare Pages servirá la PWA automáticamente sobre HTTPS, habilitando la instalación móvil (`manifest.webmanifest` + `sw.js`) y el acceso a la cámara para el escaneo 1D/2D.
