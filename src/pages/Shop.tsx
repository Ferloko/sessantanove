import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import {
  categories, formatPrice, getCategory, getColor, getLine, getProduct, hero, lines, matchesGender, products, skuOf, priceLabel, priceOf,
  type Editorial, type Product,
} from "../../shared/catalog";
import { NotFound } from "../App";
import { Panel } from "../components/Chrome";
import { ProductPlate } from "../components/ProductArt";
import { useCart } from "../lib/cart";
import { useContentVersion } from "../lib/content";
import { EMBEDDED } from "../lib/editBridge";

function useTitle(title: string) {
  useEffect(() => { document.title = `${title} — Sessanta Nove`; }, [title]);
}

function WishButton({ product }: { product: Product }) {
  const { wishlist, toggleWish } = useCart();
  const on = wishlist.includes(product.id);
  return (
    <button type="button" className={`wish ${on ? "is-on" : ""}`} aria-pressed={on} aria-label={`${on ? "Quitar" : "Añadir"} ${product.name} ${on ? "de" : "a"} favoritos`} onClick={() => toggleWish(product.id)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><path d="M12 20.5 4.6 13a4.7 4.7 0 0 1 0-6.7 4.8 4.8 0 0 1 6.8 0l.6.6.6-.6a4.8 4.8 0 0 1 6.8 0 4.7 4.7 0 0 1 0 6.7L12 20.5Z" /></svg>
    </button>
  );
}

const Chevron = ({ flip = false }: { flip?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}><path d="m9 5 7 7-7 7" /></svg>
);

/**
 * Celda de producto: carrusel de imágenes con flechas a los lados (y deslizar en el móvil), favorito,
 * datos y mini selector de color que cambia las imágenes en la propia cuadrícula.
 */
function ProductCell({ product, big = false, delay = 0 }: { product: Product; big?: boolean; delay?: number }) {
  const [chosen, setIndex] = useState(0);
  const [shot, setShot] = useState(0);
  const [browse, setBrowse] = useState(false);
  const touch = useRef<{ x: number; y: number; swiped: boolean } | null>(null);
  const index = chosen < product.colors.length ? chosen : 0;
  const color = product.colors[index];
  // Con fotos, una vista por foto; sin fotos, la ilustración completa y un detalle ampliado.
  const shots = color.images?.length ? color.images.length : 2;
  const current = Math.min(shot, shots - 1);
  const studio = color.images?.[0]?.startsWith("/catalogo/");
  const go = (delta: number) => setShot((Math.min(shot, shots - 1) + delta + shots) % shots);
  const href = `/producto/${product.id}${index > 0 ? `?color=${encodeURIComponent(color.name)}` : ""}`;
  return (
    <article className={`cell ${big ? "cell-big" : ""} ${studio ? "cell-studio" : color.images?.length ? "cell-photo" : ""}`} data-edit={`product:${product.id}`} draggable={EMBEDDED || undefined} data-reveal="" style={{ "--d": delay } as CSSProperties}
      onPointerEnter={() => setBrowse(true)} onFocus={() => setBrowse(true)}>
      <Link href={href} className="cell-link" aria-label={`${product.name}, ${priceLabel(product)}`} draggable={false}
        onTouchStart={(event) => { touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, swiped: false }; }}
        onTouchEnd={(event) => {
          const start = touch.current;
          if (!start || shots < 2) return;
          const dx = event.changedTouches[0].clientX - start.x;
          const dy = event.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { start.swiped = true; go(dx < 0 ? 1 : -1); }
        }}
        onClick={(event) => { if (touch.current?.swiped) { event.preventDefault(); touch.current = null; } }}>
        <div className="cell-track" style={{ transform: `translate3d(${-current * 100}%, 0, 0)` }}>
          {/* Las otras vistas se cargan al explorar la pieza, sin duplicar la descarga inicial. */}
          {Array.from({ length: browse || current > 0 ? shots : 1 }, (_, at) => <ProductPlate key={`${color.name}-${at}`} product={product} color={color.name} shot={at} />)}
        </div>
        {product.isNew && color.images?.length ? <span className="cell-flag">Nuevo</span> : null}
        <div className="cell-info">
          {product.isNew && !color.images?.length && <span className="cell-flag">Nuevo</span>}
          <span className="cell-name">{product.name}</span>
          <span className="cell-price">{priceLabel(product)}</span>
        </div>
      </Link>
      {shots > 1 && (
        <>
          <button type="button" className="cell-arrow is-prev" onClick={() => go(-1)} aria-label={`Imagen anterior de ${product.name}`}><Chevron flip /></button>
          <button type="button" className="cell-arrow is-next" onClick={() => go(1)} aria-label={`Imagen siguiente de ${product.name}`}><Chevron /></button>
          <div className="cell-progress" aria-hidden="true"><span style={{ width: `${100 / shots}%`, transform: `translateX(${current * 100}%)` }} /></div>
        </>
      )}
      <WishButton product={product} />
      {product.colors.length > 1 && (
        <div className="cell-dots" role="group" aria-label={`Colores de ${product.name}`}>
          {product.colors.map((option, position) => (
            <button key={option.name} type="button" className={`dot ${position === index ? "is-active" : ""}`} aria-pressed={position === index} aria-label={option.name} title={option.name} onClick={() => { setIndex(position); setShot(0); }}>
              <span style={{ background: option.hex }} />
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

function EditorialCell({ editorial, target }: { editorial: Editorial; target: string }) {
  return (
    <div className={`cell cell-big cell-editorial ${editorial.dark ? "is-dark" : ""}`} style={{ background: editorial.background }} data-edit={target} data-reveal="">
      {editorial.image ? <img src={editorial.image} alt="" loading="lazy" /> : <div className="monogram" aria-hidden="true" />}
      <div className="editorial-copy">
        <span className="editorial-title">{editorial.title}</span>
        {editorial.text && <span>{editorial.text}</span>}
      </div>
    </div>
  );
}

export function Home() {
  useTitle("Maison");
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <main>
      {!hero.hidden && <section className="hero" data-edit="hero">
        <div className="hero-media" data-parallax="">
          {hero.image ? <img className="hero-image" src={hero.image} alt="" /> : <div className="hero-pattern" aria-hidden="true"><div className="monogram" /></div>}
        </div>
        <div className="hero-copy is-intro">
          <span className="eyebrow">{hero.eyebrow}</span>
          <h1 className="hero-title">{hero.title}</h1>
          <Link href={hero.href} className="link-underline">{hero.cta}</Link>
        </div>
      </section>}

      {(categories.length > 0 || EMBEDDED) && <section className="explore">
        <h2 className="display" data-reveal="">Explore la selección de creaciones de la Maison</h2>
        <div className="explore-grid">
          {categories.map((category, position) => {
            const cover = products.find((product) => product.category === category.slug);
            return (
              <Link key={category.slug} href={`/coleccion/${category.slug}`} className="explore-tile" data-edit={`category:${category.slug}`} data-reveal="" style={{ "--d": position % 4 } as CSSProperties}>
                {category.image ? <div className="plate"><img src={category.image} alt="" loading="lazy" ref={(img) => { if (img?.complete) img.dataset.loaded = ""; }} onLoad={(event) => { event.currentTarget.dataset.loaded = ""; }} /></div> : cover && <ProductPlate product={cover} />}
                <span>{category.name}</span>
              </Link>
            );
          })}
          {EMBEDDED && <button type="button" className="explore-tile add-tile" data-add="category"><span className="plate"><span>+</span></span><span>Nueva categoría</span></button>}
        </div>
      </section>}

      {lines.map((line) => {
        const picks = products.filter((product) => product.line === line.slug).slice(0, 4);
        return (
          <section key={line.slug} className="line" id={`linea-${line.slug}`}>
            <Link href={`/linea/${line.slug}`} className="line-hero" style={{ background: line.background }} data-edit={`line:${line.slug}`}>
              <div className="hero-media" data-parallax="">
                {line.image ? <img className="hero-image" src={line.image} alt="" loading="lazy" /> : <div className="hero-pattern" aria-hidden="true"><div className="monogram" /></div>}
              </div>
              <div className="hero-copy" data-reveal="">
                <span className="eyebrow">{line.eyebrow}</span>
                <h2 className="hero-title">{line.title}</h2>
                <span className="link-underline">Descubrir {line.name}</span>
              </div>
            </Link>
            <div className="cells">{picks.map((product, position) => <ProductCell key={product.id} product={product} delay={position} />)}</div>
            <div className="line-cta" data-reveal="">
              <Link href={`/linea/${line.slug}/mujer`} className="btn btn-outline">Descubre la colección de Mujer</Link>
              <Link href={`/linea/${line.slug}/hombre`} className="btn btn-outline">Descubre la colección de Hombre</Link>
            </div>
          </section>
        );
      })}
      {EMBEDDED && <div className="add-band"><button type="button" className="btn btn-outline" data-add="line">+ Nueva colección</button></div>}

      <section className="maison" id="maison">
        <div className="monogram" aria-hidden="true" />
        <span className="eyebrow" data-reveal="">La Maison</span>
        <p className="maison-quote" data-reveal="" style={{ "--d": 1 } as CSSProperties}>«El lujo no se anuncia. Se reconoce.»</p>
        <p className="maison-text" data-reveal="" style={{ "--d": 2 } as CSSProperties}>
          Sessanta Nove nació en un pequeño taller de marroquinería con una idea sencilla: hacer pocas cosas y hacerlas para siempre.
          Hoy la casa viste, calza y acompaña a quienes entienden que la elegancia está en el detalle que casi nadie ve.
        </p>
      </section>

      <section className="services" id="servicios">
        {[
          ["Asesor personal", "Tras tu compra, un asesor de la Maison te contacta para preparar y entregar tu pedido."],
          ["Pago con Fleeca Bank", "Paga con tu cuenta bancaria desde la pasarela oficial. Nunca vemos tus credenciales."],
          ["Hecho por encargo", "Baúles, grabados y tallas especiales bajo pedido. Consúltalo en las notas de tu compra."],
        ].map(([title, text], position) => (
          <div key={title} className="service" data-reveal="" style={{ "--d": position } as CSSProperties}>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        ))}
      </section>
    </main>
  );
}

type Tab = "todo" | "novedad" | "mujer" | "hombre";
type Sort = "destacados" | "asc" | "desc";
const TABS: [Tab, string][] = [["todo", "Todo"], ["novedad", "Novedad"], ["mujer", "Mujer"], ["hombre", "Hombre"]];
const SORTS: [Sort, string][] = [["destacados", "Destacados"], ["asc", "Precio: de menor a mayor"], ["desc", "Precio: de mayor a menor"]];

/** Alterna una pieza grande con dos pequeñas, sin alterar el orden del catálogo. */
function SelectionGrid({ items, reverse = false }: { items: Product[]; reverse?: boolean }) {
  const rows: ReactNode[] = [];
  for (let start = 0; start < items.length;) {
    const left = items.length - start;
    // Se reservan filas completas para el final en lugar de rellenar huecos con logotipos.
    const count = left >= 12 || left === 9 ? 9 : left === 11 || left === 6 ? 6
      : left === 10 || left === 5 ? 5 : Math.min(4, left);
    const row = items.slice(start, start + count);
    const flip = reverse !== (rows.length % 2 === 1);
    if (count === 9 || count === 6) {
      rows.push(<div className="selection-row" key={row[0].id}>
        {row.filter((_, i) => i % 3 === 0).map((piece, group) => {
          const feature = (group % 2 === 1) !== flip ? 2 : 0;
          return <div className="selection-trio" key={piece.id}>
            {row.slice(group * 3, group * 3 + 3).map((product, i) =>
              <ProductCell key={product.id} product={product} big={i === feature} delay={i} />)}
          </div>;
        })}
      </div>);
    } else {
      rows.push(<div className={`cells selection-tail count-${count}`} key={row[0].id}>
        {row.map((product, i) => <ProductCell key={product.id} product={product} big={count === 5 && i === (flip ? 2 : 0)} delay={i % 3} />)}
      </div>);
    }
    start += count;
  }
  return <>{rows}</>;
}

export function Collection({ category: categorySlug, line: lineSlug, gender }: { category?: string; line?: string; gender?: string }) {
  const category = categorySlug ? getCategory(categorySlug) : undefined;
  const line = lineSlug ? getLine(lineSlug) : undefined;
  const fixedGender: "mujer" | "hombre" | undefined = gender === "mujer" || gender === "hombre" ? gender : undefined;
  const [tab, setTab] = useState<Tab>(fixedGender && lineSlug ? fixedGender : "todo");
  const [sort, setSort] = useState<Sort>("destacados");
  const [filters, setFilters] = useState(false);
  const genderOnly = fixedGender && !lineSlug ? fixedGender : undefined;

  const version = useContentVersion();
  const title = category?.name ?? (line ? `Colección ${line.name}` : genderOnly ? (genderOnly === "mujer" ? "Mujer" : "Hombre") : "Todas las creaciones");
  useTitle(title);

  const list = useMemo(() => {
    const result = products.filter((product) =>
      (!category || (product.category === category.slug && (!product.line || product.inCategory))) &&
      (!line || product.line === line.slug) &&
      (!genderOnly || matchesGender(product, genderOnly)) &&
      (tab === "todo" || (tab === "novedad" ? product.isNew : matchesGender(product, tab))));
    if (sort !== "destacados") result.sort((a, b) => (sort === "asc" ? a.price - b.price : b.price - a.price));
    return result;
  }, [category, line, genderOnly, tab, sort, version]);

  if ((categorySlug && !category) || (lineSlug && !line) || (gender && !fixedGender)) return <NotFound />;
  const tabs = TABS.filter(([id]) => !genderOnly || id === "todo" || id === "novedad");
  // Las piezas 2×2 y el bloque editorial solo se usan en la vista por defecto, para no descolocar los filtros.
  const curated = tab === "todo" && sort === "destacados";
  const editorials = (curated && category?.editorials) || [];
  const adding = EMBEDDED && Boolean(category);
  const banner = (category ?? line ?? hero).banner;
  const split = curated && banner && list.length >= 6
    ? list.length >= 27 ? 18 : list.length >= 14 ? 9 : list.length === 8 ? 5 : Math.ceil(list.length / 2)
    : 0;
  const manual = category && (editorials.length > 0 || list.some((product) => product.big));
  const grid = (items: Product[], offset: number) => {
    if (curated && !manual) return <SelectionGrid items={items} reverse={offset > 0} />;
    const blocks = (position: number) => editorials.map((block, at) =>
      Math.min(block.position, list.length) === position && <EditorialCell key={at} editorial={block} target={`editorial:${category!.slug}:${block.draftIndex ?? at}`} />);
    return <div className="cells">
      {items.map((product, position) => (
        <Fragment key={product.id}>
          {blocks(position + offset)}
          <ProductCell product={product} big={curated && Boolean(category) && product.big} delay={position % 4} />
        </Fragment>
      ))}
      {offset + items.length === list.length && blocks(list.length)}
    </div>;
  };

  return (
    <main className="listing">
      <header className="listing-head" data-reveal="">
        <nav className="crumbs" aria-label="Ruta"><Link href="/coleccion">Colección</Link>{line && <><span aria-hidden="true">/</span><span>Líneas</span></>}</nav>
        <h1 className="listing-title">{title}</h1>
        <div className="tabs" role="tablist" aria-label="Filtrar">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>{id === "todo" && category ? `Todo ${category.name.toLowerCase()}` : label}</button>
          ))}
        </div>
      </header>

      {list.length === 0 && !adding ? (
        <div className="page page-center"><p className="muted">No hay piezas con este filtro.</p><button className="btn btn-outline" onClick={() => setTab("todo")}>Ver todo</button></div>
      ) : (
        <div className="selection">
          {split && banner ? <>
            {grid(list.slice(0, split), 0)}
            <div className="collection-banner">
              <img src={banner.image} alt="" loading="lazy" decoding="async" data-parallax="banner" />
            </div>
            {grid(list.slice(split), split)}
          </> : grid(list, 0)}
          {adding && <button type="button" className="cell-add" data-add={`product:${category!.slug}`}><span>+</span>Nueva pieza</button>}
        </div>
      )}

      <button className="filters-pill" onClick={() => setFilters(true)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M3 8h11M18 8h3M3 16h3M10 16h11" /><circle cx="16" cy="8" r="2" /><circle cx="8" cy="16" r="2" /></svg>
        Filtros y ordenar por
      </button>
      <Panel open={filters} close={() => setFilters(false)} side="right" label="Filtros y orden">
        <div className="filters-panel">
          <h2 className="panel-title">Filtros y ordenar por</h2>
          <FilterGroup title="Ordenar por">{SORTS.map(([id, label]) => <Choice key={id} name="sort" label={label} checked={sort === id} onChange={() => setSort(id)} />)}</FilterGroup>
          <FilterGroup title="Mostrar">{tabs.map(([id, label]) => <Choice key={id} name="tab" label={label} checked={tab === id} onChange={() => setTab(id)} />)}</FilterGroup>
          <button className="btn btn-solid btn-block" onClick={() => setFilters(false)}>Ver {list.length} {list.length === 1 ? "pieza" : "piezas"}</button>
        </div>
      </Panel>
    </main>
  );
}

const FilterGroup = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset className="filter-group"><legend>{title}</legend>{children}</fieldset>
);
const Choice = ({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) => (
  <label className="choice"><input type="radio" name={name} checked={checked} onChange={onChange} /><span>{label}</span></label>
);

export function Favorites() {
  const { wishlist } = useCart();
  useTitle("Favoritos");
  const list = products.filter((product) => wishlist.includes(product.id));
  return (
    <main className="listing">
      <header className="listing-head"><h1 className="listing-title">Favoritos</h1></header>
      {list.length ? <div className="cells">{list.map((product, position) => <ProductCell key={product.id} product={product} delay={position % 4} />)}</div> : (
        <div className="page page-center">
          <p className="muted">Aún no has guardado ninguna pieza. Pulsa el corazón de un producto para añadirlo.</p>
          <Link href="/coleccion" className="btn btn-outline">Descubrir la colección</Link>
        </div>
      )}
    </main>
  );
}

export function ProductPage({ id }: { id: string }) {
  const product = getProduct(id);
  const { add } = useCart();
  const [colorName, setColorName] = useState(() => (product ? getColor(product, new URLSearchParams(window.location.search).get("color")).name : ""));
  const [size, setSize] = useState<string | undefined>(product?.sizes?.length === 1 ? product.sizes[0] : undefined);
  const [missing, setMissing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useTitle(product?.name ?? "Producto");
  if (!product) return <NotFound />;

  const category = getCategory(product.category);
  const color = getColor(product, colorName);
  const shots = color.images?.length || 2; // sin fotos: vista general + detalle
  const related = products.filter((item) => item.category === product.category && item.id !== product.id);
  const more = [...related, ...products.filter((item) => item.line === product.line && item.id !== product.id && !related.includes(item))].slice(0, 4);

  const [added, setAdded] = useState(0);
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(0), 1800);
    return () => window.clearTimeout(timer);
  }, [added]);
  const submit = () => {
    if (product.sizes && !size) { setMissing(true); return; }
    add(product.id, color.name, size);
    setAdded(Date.now());
  };

  return (
    <main>
      <div className="pdp">
        <div className="pdp-media" key={color.name}>
          {Array.from({ length: shots }, (_, shot) => <ProductPlate key={`${color.name}-${shot}`} product={product} color={color.name} shot={shot} zoomable />)}
        </div>

        <aside className="pdp-side">
          <div className="pdp-panel">
            <div className="pdp-top"><span className="pdp-sku">{skuOf(product)}</span><WishButton product={product} /></div>
            {product.isNew && <span className="cell-flag">Nuevo</span>}
            <h1 className="pdp-name">{product.name}</h1>
            <p className="pdp-price">{size ? formatPrice(priceOf(product, size)) : priceLabel(product)}</p>

            <div className="pdp-group">
              <div className="pdp-label"><span>Colores</span><span className="muted">{color.name}</span></div>
              <div className="swatches" role="group" aria-label="Color">
                {product.colors.map((option) => (
                  <button key={option.name} type="button" className={`swatch ${option.name === color.name ? "is-active" : ""}`} aria-pressed={option.name === color.name} aria-label={option.name} title={option.name} onClick={() => setColorName(option.name)}>
                    <ProductPlate product={product} color={option.name} />
                  </button>
                ))}
              </div>
            </div>

            {product.sizes && (
              <div className="pdp-group">
                <div className="pdp-label"><span>{product.sizePrices ? "Tamaño" : "Talla"}</span><span className="muted">{size ?? "Elige una opción"}</span></div>
                <div className="sizes" role="group" aria-label="Talla o tamaño">
                  {product.sizes.map((value) => (
                    <button key={value} type="button" className={`size ${size === value ? "is-active" : ""}`} aria-pressed={size === value} onClick={() => { setSize(value); setMissing(false); }}>{value}</button>
                  ))}
                </div>
                {missing && <p className="field-error" role="alert">Elige una opción para continuar.</p>}
              </div>
            )}

            <div className="pdp-actions">
              <button className={`btn btn-solid btn-block btn-bag ${added ? "is-added" : ""}`} onClick={submit}><span className="btn-label" key={added ? "ok" : "add"}>{added ? "Añadido a tu bolsa ✓" : "Añadir a la bolsa"}</span></button>
              <a className="btn btn-outline btn-block" href="#contacto">Contacte un asesor</a>
            </div>

            <div className="pdp-desc">
              <p className={expanded ? "" : "is-clamped"}>{product.description}</p>
              <button className="link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? "Ver menos" : "Ver más"}</button>
            </div>

            <details className="pdp-row"><summary>Detalles del producto</summary><ul>{product.details.map((detail) => <li key={detail}>{detail}</li>)}</ul></details>
            <details className="pdp-row"><summary>Entrega y recogida</summary><p>Un asesor de la Maison concierta contigo la entrega a domicilio o la recogida en boutique tras la compra.</p></details>
            <details className="pdp-row"><summary>Pago con Fleeca Bank</summary><p>El pago se autoriza en la pasarela oficial de Fleeca Bank con tu cuenta bancaria. Nunca vemos tus credenciales.</p></details>
            {category && <Link href={`/coleccion/${category.slug}`} className="pdp-more">Ver más {category.name.toLowerCase()}</Link>}
          </div>
        </aside>
      </div>

      {more.length > 0 && (
        <section className="related">
          <h2 className="display" data-reveal="">También te puede interesar</h2>
          <div className="cells">{more.map((item, position) => <ProductCell key={item.id} product={item} delay={position} />)}</div>
        </section>
      )}
    </main>
  );
}
