---
name: restaurant-pos-kitchen-printing
description: "Use when continuing the RESTAURANT POS implementation, especially kitchen printer configuration, product-to-kitchen assignment, print-job queues, local-agent integration, or the restaurant POS feature flag."
---

# RESTAURANT POS — Cocinas e impresión

## Alcance actual

El proyecto mantiene un único flujo RESTAURANT basado en pedidos, comandas, mesas, checkout y documentos comerciales existentes. No crear un sistema paralelo de pedidos ni duplicar la emisión de comprobantes.

El flag funcional es `RESTAURANT_POS_ENABLED`:

- Se resuelve a nivel empresa.
- Su valor efectivo por defecto es `false`.
- Cuando está desactivado, el frontend oculta `restaurant-orders`, `comandas` y `tables`.
- El backend protege los endpoints operativos y responde HTTP `403` con `feature_code: RESTAURANT_POS_ENABLED`.
- No hacer propagación de ramas, commits ni pushes salvo solicitud explícita del usuario.

## Decisiones confirmadas

- Impresión: agente local en la computadora de la sucursal.
- Asignación de cocina: por producto/plato.
- Cocinas iniciales:
  - `CALDOS`
  - `SOLIDOS`
- La asignación de un plato determina la impresora donde se genera su trabajo.
- Una comanda puede dividirse en varios trabajos, uno por impresora.
- El backend encola; no imprime directamente por red.

## Backend implementado

### Migraciones

`database/migrations/2026_12_01_000001_add_restaurant_pos_feature_label.php`

- Registra la etiqueta administrativa de `RESTAURANT_POS_ENABLED`.

`database/migrations/2026_12_01_000002_create_restaurant_kitchen_printing_tables.php`

Crea:

- `restaurant.kitchen_printers`
  - `company_id`, `branch_id`, `name`, `kitchen_code`
  - `connection_type`: `NETWORK` o `LOCAL_AGENT`
  - `host`, `port`, `is_enabled`
- `restaurant.product_kitchen_assignments`
  - Una asignación por empresa y producto.
  - Relaciona `product_id`, `printer_id` y `kitchen_code`.
- `restaurant.print_jobs`
  - Cola persistente por empresa, sucursal, pedido e impresora.
  - Estados: `QUEUED`, `PRINTED`, `FAILED`.
  - Payload JSON, intentos, disponibilidad, error y timestamps.

La migración crea el esquema `restaurant` si todavía no existe.

### Servicio

`app/Services/Restaurant/RestaurantPrintJobService.php`

Responsabilidades:

- Registrar y actualizar impresoras.
- Listar impresoras y asignaciones.
- Asignar un plato a cocina/impresora.
- Crear trabajos de impresión al crear un pedido.
- Agrupar las líneas del pedido por impresora.
- Listar trabajos pendientes para el agente local.
- Actualizar el estado del trabajo.

La asignación se consulta mediante `product_id`; si una línea no tiene asignación, no genera trabajo de impresión.

La persistencia de asignaciones usa una búsqueda explícita seguida de `update` o `insert`.
No volver a `updateOrInsert` sin verificar el índice único compuesto
`(company_id, product_id)` en todos los entornos PostgreSQL.

### Integración con pedidos

`app/Infrastructure/Repositories/Restaurant/RestaurantOrderService.php`

- Después de crear un pedido, invoca `RestaurantPrintJobService::enqueueOrder`.
- El checkout y la generación del documento comercial siguen usando el núcleo existente.

### Controlador y rutas

`app/Http/Controllers/Api/RestaurantController.php`

Rutas agregadas en `routes/api.php`:

- `GET /api/restaurant/print-jobs`
- `PUT /api/restaurant/print-jobs/{id}`
- `GET /api/restaurant/kitchen-printers`
- `POST /api/restaurant/kitchen-printers`
- `PUT /api/restaurant/kitchen-printers/{id}`
- `PUT /api/restaurant/product-kitchen-assignment`

Requests:

- `app/Http/Requests/Restaurant/UpsertKitchenPrinterRequest.php`
- `app/Http/Requests/Restaurant/AssignProductKitchenRequest.php`

Los endpoints operativos permanecen dentro del esquema de autenticación, alcance de empresa y RBAC existente.

## Frontend implementado

### Menú RESTAURANT

`src/modules/products/components/RestaurantMenuProductsView.tsx`

La pantalla reutiliza `ProductsView` y agrega:

- Consulta de platos activos.
- Consulta de impresoras y asignaciones de la sucursal activa.
- Asignación de plato a `CALDOS` o `SOLIDOS`.
- Selección de impresora.
- Registro de nuevas impresoras.
- Tipo de conexión, host/IP y puerto.
- Tabla de asignaciones existentes.
- Tabla de impresoras registradas.

`src/modules/products/products.css`

- Estilos responsive para configuración de cocina e impresoras.

`src/app/App.tsx`

- Pasa `selectedBranchId` a `RestaurantMenuProductsView`.

### API y tipos

`src/modules/restaurant/api.ts`

Funciones disponibles:

- `fetchRestaurantKitchenPrinters`
- `assignRestaurantProductKitchen`
- `createRestaurantKitchenPrinter`
- `updateRestaurantKitchenPrinter`

`src/modules/restaurant/types.ts`

Tipos:

- `RestaurantKitchenPrinter`
- `RestaurantProductKitchenAssignment`
- `RestaurantKitchenPrintersResponse`

### Flujo del mozo en la app Flutter

El mozo normalmente ingresa desde `facturacion_app`, no desde la web administrativa.

Archivos relevantes:

- `facturacion_app/lib/core/session/app_context.dart`
- `facturacion_app/lib/core/session/app_menu.dart`
- `facturacion_app/lib/features/restaurant/presentation/restaurant_pages.dart`
- `facturacion_app/lib/features/shell/home_shell.dart`

Comportamiento implementado:

- Se reconoce el rol por `role_code` o `role_profile` cuando contiene `MOZO`, `MESERO`,
  `WAITER` o `CAMARERO`.
- El mozo solo recibe el módulo `restaurant-orders`.
- La app oculta Caja, Mesas administrativas y Menú/configuración.
- El pedido del mozo usa siempre el flujo de salón, aunque la venta rápida esté habilitada.
- Se carga automáticamente `CLIENTES VARIOS`.
- El mozo registra el pedido y lo envía a cocina; no cobra desde la app.
- El backend bloquea el checkout de estos roles con HTTP `403` y
  `feature_code: RESTAURANT_WAITER_ORDER_ONLY`.
- `HomeShell` no renderiza `NavigationBar` cuando el mozo tiene un único módulo,
  porque Flutter exige al menos dos destinos.

No usar `facturacion_app` como parte de la propagación de ramas del backend/frontend.
Los cambios de la app se mantienen como tarea/repositorio separado.

## Incidente resuelto: HTTP 500 local al asignar plato

El error no provenía inicialmente del formulario ni de Railway. El frontend local usa:

```text
VITE_API_BASE_URL=http://127.0.0.1:8000
```

El log local mostró:

```text
SQLSTATE[42P01]: Undefined table
no existe la relación «restaurant.kitchen_printers»
```

La migración existía en el código, pero no había sido ejecutada en la base de datos local.
Se resolvió ejecutando únicamente en local:

```powershell
php artisan migrate --path=database\migrations\2026_12_01_000002_create_restaurant_kitchen_printing_tables.php --force
```

Verificación realizada:

```text
2026_12_01_000002_create_restaurant_kitchen_printing_tables ... [44] Ran
0 impresoras; 0 asignaciones
```

Después de migrar, registrar primero una impresora desde Menú > configuración de cocina
antes de intentar asignar un plato.

No ejecutar `migrate:fresh`, no borrar tablas y no propagar cambios sin solicitud explícita.

## Estilos de cocina e impresión

`src/modules/products/components/RestaurantMenuProductsView.tsx` y
`src/modules/products/products.css` usan el baseline visual de Retail:

- Panel cálido con borde, radio y sombra sutil.
- Inputs y selects de mínimo `42px`.
- Estados `hover`, `focus` y `focus-visible`.
- Botones con gradiente y estado disabled legible.
- Mensajes de estado en un bloque visible.
- Grid responsive para desktop, tablet y móvil.

## Validaciones ejecutadas

- `php -l` en controladores, servicios, requests, rutas y migraciones: correcto.
- `npx tsc --noEmit` en frontend: correcto.
- `git diff --check`: correcto.
- Migración local `2026_12_01_000002_create_restaurant_kitchen_printing_tables`: ejecutada y verificada.
- `php artisan migrate:status`: migración marcada como `Ran`.
- Conteo de tablas locales después de migrar: 0 impresoras y 0 asignaciones.
- El backend local respondió `401 Unauthenticated` sin token en la ruta protegida, confirmando que el servicio estaba activo.
- No se probó todavía una impresora física ni un agente local.
- No se ejecutó build de producción.

## Pendientes para continuar

1. Registrar una impresora local de prueba y asignar un plato.
2. Verificar que la pantalla solo opere cuando `RESTAURANT_POS_ENABLED` esté activo.
3. Implementar el agente local:
   - Autenticarse contra `GET /api/restaurant/print-jobs`.
   - Imprimir el payload en la impresora configurada.
   - Enviar `PRINTED` o `FAILED` a `PUT /api/restaurant/print-jobs/{id}`.
4. Definir reclamación/lease de trabajos para evitar que dos agentes impriman el mismo trabajo simultáneamente.
5. Agregar pruebas backend para:
   - Encolado por producto.
   - División de una comanda entre caldos y sólidos.
   - Aislamiento por empresa y sucursal.
   - Idempotencia por pedido e impresora.
   - Estados `PRINTED` y `FAILED`.
6. Agregar pruebas frontend para la configuración de impresoras y asignaciones.
7. Validar visualmente en navegador la asignación y los estados de error.
8. Probar con dos impresoras simuladas o reales.
9. Implementar delivery y roles adicionales de restaurante después de estabilizar esta base.
10. Añadir una prueba de integración que detecte tablas de impresión faltantes durante el despliegue local/de prueba.

## Reglas para futuras modificaciones

- Reutilizar `RestaurantOrderService`, `ComandasView`, `RestaurantMenuProductsView` y el núcleo de ventas.
- No insertar llamadas directas de base de datos en componentes frontend.
- Mantener consultas de impresión aisladas en `RestaurantPrintJobService`.
- Validar siempre `company_id` y, cuando corresponda, `branch_id`.
- No usar `tableExists`, `hasTable` ni sondas de esquema en runtime.
- No imprimir directamente desde el request de creación del pedido.
- Mantener los trabajos idempotentes por `(company_id, document_id, printer_id)`.
- Mantener la hora centralizada en `America/Lima`.
- Antes de probar la configuración local, verificar `php artisan migrate:status` y ejecutar
  la migración de impresión si está pendiente.
- No confundir el frontend local `127.0.0.1:5173` con Railway; revisar
  `facturacion_frontend/.env.local` antes de diagnosticar un error remoto.
