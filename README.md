# Sessanta Nove — Boutique en línea

Tienda de lujo de la Maison **Sessanta Nove** (servidor de roleplay). Catálogo, bolsa, checkout y cobro
real con la **API v2 de Fleeca Bank** (banco de GTA World).

React + Vite en el cliente y tres funciones de servidor en `/api` (formato Vercel).

## Puesta en marcha

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:3000
```

Sin `FLEECA_API_KEY` la tienda arranca en **modo demo**: el pago pasa por una pasarela simulada y no se
mueve dinero. Sirve para probar todo el recorrido de compra.

## Activar el cobro con Fleeca

1. Entra en el **Merchant Center de Fleeca** con el personaje dueño del negocio y copia la clave de API.
2. En el Merchant Center configura:
   - **Redirect URL** → `https://TU-DOMINIO/pago/resultado`
   - **Callback URL (webhook)** → `https://TU-DOMINIO/api/fleeca-webhook`
3. Define las variables de entorno (en Vercel: *Settings → Environment Variables*):

| Variable | Para qué sirve |
| --- | --- |
| `FLEECA_API_KEY` | Clave Bearer del comercio. **Nunca** va en el código ni en el navegador. |
| `FLEECA_MODE` | `0` sandbox (pruebas), `1` cobro real. |
| `FLEECA_BASE_URL` | `https://banco-es.gta.world` (servidor español) o `https://banking.gta.world`. |
| `ORDER_SECRET` | Texto largo y aleatorio con el que se firman los pedidos. |
| `DISCORD_WEBHOOK_URL` | Opcional. Canal de Discord donde llegan los pedidos. |
| `SITE_URL` | Opcional. URL pública de la web. |

Prueba primero con `FLEECA_MODE=0` y pasa a `1` cuando todo funcione.

### Cómo funciona el cobro

1. `POST /api/checkout` — el servidor **recalcula el total con el catálogo** (el navegador no decide precios),
   crea el pago en Fleeca (`POST /api/v2/payment`) y devuelve el enlace de pago y el pedido firmado.
2. El cliente autoriza el pago en Fleeca y vuelve a `/pago/resultado`.
3. `POST /api/order-status` — el servidor comprueba la firma del pedido y pregunta a Fleeca
   (`GET /api/v2/payments/{id}`) por el estado y el importe reales. Solo entonces se confirma.
4. `POST /api/fleeca-webhook` — Fleeca avisa del pago con firma HMAC; queda registrado en Discord aunque el
   cliente cierre el navegador.

Por defecto los pedidos llegan al canal de Discord (pendiente → pagado) con cliente, artículos y
número de pedido `SN-XXXXXXXX`.

## Registro de pedidos y avisos de pago

1. Ejecuta `supabase/orders.sql` en el editor SQL de tu proyecto Supabase.
2. Configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` solo en el servidor. Nunca uses el prefijo VITE_ para la clave de servicio.
3. Activa `SN_ORDERS_ENABLED=1`, vuelve a desplegar y prueba una compra en sandbox. Comprueba el estado en `sn_orders` y el aviso en Discord.

Con el registro activo, el checkout requiere que se pueda guardar el pedido antes de devolver el enlace. La tabla incluye datos de contacto y entrega. Limita el acceso y define un plazo para borrar pedidos antiguos.

El webhook firmado y la página de resultado consultan Fleeca y comparten una reserva para el aviso de pago. Si Discord falla, una nueva consulta o evento puede reintentarlo. No hay tarea programada. Si el proceso se interrumpe después del envío y antes de guardar la confirmación, el aviso podría repetirse al vencer la reserva de un minuto. Sin registro, los avisos independientes pueden repetirse.

Ejecuta `node --test tests/payments.mjs` para probar las integraciones simuladas.

## Atelier: editor visual (`/atelier`)

La tienda se edita desde dentro, viendo en todo momento cómo quedará publicada.

**Cómo entrar** (no hay ningún enlace visible):
- Haz **tres clics seguidos en la marca SN del pie de página**, o escribe `/atelier` en la dirección.
- En el navegador donde ya has entrado alguna vez aparece abajo a la izquierda un botón discreto
  «Editar en el Atelier».

**Cómo se usa**
- La tienda ocupa **toda la pantalla** con tu borrador, tal y como quedará publicada.
- **Haz clic en cualquier cosa** (portada, categoría, colección, pieza, bloque editorial): se abre una
  **ventana flotante junto a ese elemento**. Arrástrala por su cabecera para dejarla donde quieras (desde
  entonces se queda ahí), minimízala con – o ciérrala con × o Esc. ← vuelve al elemento superior.
- La **barra flotante** de abajo (también se puede arrastrar) tiene deshacer/rehacer, «Contenido» (lista de
  categorías, colecciones y buscador de piezas), Editar/Navegar, Ordenador/Móvil, Descartar y Publicar.
- En **Contenido** elige una pieza, categoría o colección y pulsa **Ocultar** o **Mostrar**. Pulsa
  **Publicar** para aplicar el cambio. El filtro **Solo piezas ocultas** también encuentra las piezas
  de grupos ocultos. Al reactivar un grupo se respetan las piezas ocultas individualmente.
- En **Banner entre las piezas** puedes cambiar u ocultar la panorámica de la categoría o colección.
  El banner general se edita en **Portada**. Se muestra en Destacados con seis o más piezas.
- **«+ Nueva pieza»** aparece al final de cada categoría: la pieza se crea, se coloca la primera y el
  cursor queda en su nombre. Su dirección (URL) se genera sola a partir del nombre.
- **Fotos**: arrástralas a la ventana o **suéltalas directamente sobre una pieza** de la tienda.
- **Orden**: arrastra las piezas en la tienda o usa ↑ ↓ en la lista de la categoría.
- **Publicar** comprueba que no falte nada (nombres, precios, colores), guarda y verifica que la tienda
  ya sirve lo publicado. El borrador se guarda en tu navegador por si cierras la pestaña.

El contenido y las fotos se guardan en el proyecto Supabase «sessanta-nove»
([`supabase/schema.sql`](supabase/schema.sql)). Solo pueden publicar los correos de la tabla `sn_admins`;
para autorizar a otra persona, añade su correo ahí desde el editor SQL de Supabase. El servidor lee los
precios publicados antes de cobrar. Mientras no se publique nada, la tienda muestra el contenido inicial de
[`shared/seed.ts`](shared/seed.ts).

En proyectos instalados antes de esta versión, ejecuta una vez [visibility.sql](supabase/visibility.sql)
antes de actualizar el Atelier. El esquema inicial ya incluye estos cambios. La operación `sn_publish`
guarda la versión completa en la fila privada `atelier` y solo lo visible en `main`, en una sola
transacción. Las imágenes siguen siendo públicas si se conoce su URL.

## Animaciones

Introducción con la marca, zoom y parallax en las portadas, aparición escalonada al hacer scroll,
carrusel de imágenes con flechas, menú escalonado y transiciones entre páginas
([`src/lib/motion.ts`](src/lib/motion.ts) y el final de [`src/styles.css`](src/styles.css)).
Si el sistema tiene activado «reducir movimiento» (en Windows: *Accesibilidad → Efectos visuales →
Efectos de animación*), se mantienen los fundidos y se quitan zoom, parallax y desplazamientos.

## Logo

Los archivos del logo están en [`public/brand/`](public/brand) en WebP con fondo transparente:

| Archivo | Uso |
| --- | --- |
| `sn-logo-black/white/gold.webp` | Motivo geométrico del estampado Monogramma |
| `sn-logo-serif-black/white/gold.webp` | Logotipo de la casa con serifa, también en productos e iconos |
| `sn-logo-mask.webp`, `sn-logo-serif-mask.webp` | Máscaras del motivo geométrico y del logotipo con serifa, respectivamente |
| `monogramma.webp`, `/monogram.svg` | Estampado de cuatro motivos para ilustraciones, muestras y fondos |
| `sn-icon-512.png`, `favicon.png`, `apple-touch-icon.png` | Icono dorado sobre negro |

## Despliegue

Pensado para **Vercel**: importa el repositorio, añade las variables de entorno y despliega.
`vercel.json` ya incluye la configuración.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo (web + API) |
| `npm run build` | Build de producción en `dist/` |
| `npm run check` | Comprobación de tipos |
