/** Operaciones del Atelier sobre el borrador. Todas mutan la copia `next` que les pasa `commit`. */
import type { ArtKind, Content, Product, ProductColor } from "../../shared/catalog";

export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const slugify = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  const root = base || "elemento";
  if (!taken(root)) return root;
  let count = 2;
  while (taken(`${root}-${count}`)) count += 1;
  return `${root}-${count}`;
}

// ── Selección: lo que se está editando, con la misma forma que los `data-edit` de la tienda ──
export type Selection =
  | { kind: "hero" }
  | { kind: "category"; slug: string }
  | { kind: "line"; slug: string }
  | { kind: "product"; id: string }
  | { kind: "editorial"; slug: string; index: number };

export function targetOf(selection: Selection | null): string | null {
  if (!selection) return null;
  switch (selection.kind) {
    case "hero": return "hero";
    case "category": return `category:${selection.slug}`;
    case "line": return `line:${selection.slug}`;
    case "product": return `product:${selection.id}`;
    case "editorial": return `editorial:${selection.slug}:${selection.index}`;
  }
}

export function parseTarget(target: string): Selection | null {
  const [kind, a, b] = target.split(":");
  if (kind === "hero") return { kind: "hero" };
  if (kind === "category" && a) return { kind: "category", slug: a };
  if (kind === "line" && a) return { kind: "line", slug: a };
  if (kind === "product" && a) return { kind: "product", id: a };
  if (kind === "editorial" && a && b !== undefined) return { kind: "editorial", slug: a, index: Number(b) };
  return null;
}

export function exists(content: Content, selection: Selection | null): boolean {
  if (!selection) return false;
  switch (selection.kind) {
    case "hero": return true;
    case "category": return content.categories.some((category) => category.slug === selection.slug);
    case "line": return content.lines.some((line) => line.slug === selection.slug);
    case "product": return content.products.some((product) => product.id === selection.id);
    case "editorial": return Boolean(content.categories.find((category) => category.slug === selection.slug)?.editorials?.[selection.index]);
  }
}

/** Página de la tienda donde se ve mejor lo seleccionado. */
export function pageOf(content: Content, selection: Selection): string {
  switch (selection.kind) {
    case "hero": case "line": return "/";
    case "category": case "editorial": return `/coleccion/${selection.slug}`;
    case "product": return `/coleccion/${content.products.find((product) => product.id === selection.id)?.category ?? ""}`;
  }
}

// ── Valores por defecto y atajos ──
export const ART_BY_CATEGORY: Record<string, ArtKind> = {
  bolsos: "bag", carteras: "wallet", "pret-a-porter": "blazer", calzado: "loafer",
  accesorios: "scarf", relojeria: "watch", joyeria: "ring", fragancias: "perfume",
};

export const PALETTE: ProductColor[] = [
  { name: "Nero", hex: "#1b1917" }, { name: "Cognac", hex: "#9a5b2e" }, { name: "Avorio", hex: "#efe7d8" },
  { name: "Bordeaux", hex: "#5a1a20" }, { name: "Sabbia", hex: "#d9c7a6" }, { name: "Blu notte", hex: "#1f2a44" },
  { name: "Salvia", hex: "#9aa58a" }, { name: "Rosa", hex: "#e6c3c0" }, { name: "Oro", hex: "#c9ab72" },
  { name: "Argento", hex: "#c9c9c7" }, { name: "Acqua", hex: "#bcd3d6" }, { name: "Havana", hex: "#6b4423" },
  { name: "Bianco", hex: "#f7f5f0" },
  { name: "Monogramma Ebano", hex: "#3b2a20", monogram: true }, { name: "Monogramma Avorio", hex: "#f3eee4", monogram: true },
  { name: "Monogramma Blu", hex: "#1f2a44", monogram: true },
];

export const SIZE_PRESETS: [string, string[]][] = [
  ["Ropa", ["XS", "S", "M", "L", "XL"]],
  ["Calzado mujer", ["35", "36", "37", "38", "39", "40", "41"]],
  ["Calzado hombre", ["39", "40", "41", "42", "43", "44", "45"]],
  ["Anillos", ["48", "50", "52", "54", "56", "58"]],
  ["Cinturones", ["80", "85", "90", "95", "100"]],
];

// ── Piezas ──
export function addProduct(next: Content, category: string): string {
  const id = uniqueSlug("nueva-pieza", (slug) => next.products.some((product) => product.id === slug));
  const product: Product = {
    id, name: "Nueva pieza", category, line: "", gender: "unisex", price: 1000,
    art: ART_BY_CATEGORY[category] ?? "bag", isNew: true, description: "", details: [], colors: [{ ...PALETTE[0] }],
  };
  // Se coloca la primera de su categoría para que se vea en cuanto se crea.
  const first = next.products.findIndex((entry) => entry.category === category);
  next.products.splice(first === -1 ? next.products.length : first, 0, product);
  return id;
}

export function duplicateProduct(next: Content, id: string): string | null {
  const index = next.products.findIndex((product) => product.id === id);
  if (index === -1) return null;
  const copy = clone(next.products[index]);
  copy.id = uniqueSlug(`${id}-copia`, (slug) => next.products.some((product) => product.id === slug));
  copy.name = `${copy.name} (copia)`;
  next.products.splice(index + 1, 0, copy);
  return copy.id;
}

/** Pone la pieza `id` justo antes de `before` (el orden del array es el de la cuadrícula). */
export function moveProductBefore(next: Content, id: string, before: string): void {
  const from = next.products.findIndex((product) => product.id === id);
  if (from === -1 || id === before) return;
  const [product] = next.products.splice(from, 1);
  const to = next.products.findIndex((entry) => entry.id === before);
  if (to === -1) { next.products.splice(from, 0, product); return; }
  // Si se arrastra hacia delante, queda detrás del destino (como al soltar sobre él).
  next.products.splice(from <= to ? to + 1 : to, 0, product);
}

/** Sube o baja una pieza dentro de su categoría. */
export function shiftProduct(next: Content, id: string, direction: -1 | 1): void {
  const index = next.products.findIndex((product) => product.id === id);
  if (index === -1) return;
  const siblings = next.products.map((product, at) => ({ product, at })).filter(({ product }) => product.category === next.products[index].category);
  const place = siblings.findIndex(({ at }) => at === index);
  const other = siblings[place + direction];
  if (other) [next.products[index], next.products[other.at]] = [next.products[other.at], next.products[index]];
}

/**
 * Cambia el nombre. Si la pieza aún no está publicada, su identificador (la URL) sigue al nombre;
 * las publicadas conservan su URL para no romper enlaces ni bolsas de clientes.
 */
export function renameProduct(next: Content, id: string, name: string, published: Set<string>): string {
  const product = next.products.find((entry) => entry.id === id);
  if (!product) return id;
  product.name = name;
  if (published.has(id)) return id;
  const newId = uniqueSlug(slugify(name) || "pieza", (slug) => slug !== id && next.products.some((entry) => entry.id === slug));
  product.id = newId;
  return newId;
}

// ── Categorías y colecciones ──
export function addCategory(next: Content): string {
  const slug = uniqueSlug("nueva-categoria", (value) => next.categories.some((category) => category.slug === value));
  next.categories.push({ slug, name: "Nueva categoría" });
  return slug;
}

export function addLine(next: Content): string {
  const slug = uniqueSlug("nueva-coleccion", (value) => next.lines.some((line) => line.slug === value));
  next.lines.push({ slug, name: "Nueva colección", eyebrow: "Colección", title: "Nueva colección", background: "radial-gradient(120% 90% at 60% 20%, #4a3324 0%, #241812 60%, #140e0b 100%)" });
  return slug;
}

export function renameCategory(next: Content, slug: string, value: string): string {
  const fresh = uniqueSlug(slugify(value) || "categoria", (candidate) => candidate !== slug && next.categories.some((category) => category.slug === candidate));
  const category = next.categories.find((entry) => entry.slug === slug);
  if (!category) return slug;
  category.slug = fresh;
  next.products.forEach((product) => { if (product.category === slug) product.category = fresh; });
  return fresh;
}

export function renameLine(next: Content, slug: string, value: string): string {
  const fresh = uniqueSlug(slugify(value) || "coleccion", (candidate) => candidate !== slug && next.lines.some((line) => line.slug === candidate));
  const line = next.lines.find((entry) => entry.slug === slug);
  if (!line) return slug;
  line.slug = fresh;
  next.products.forEach((product) => { if (product.line === slug) product.line = fresh; });
  if (next.hero.href === `/linea/${slug}`) next.hero.href = `/linea/${fresh}`;
  return fresh;
}

export function move<T>(items: T[], index: number, direction: -1 | 1): void {
  const target = index + direction;
  if (target < 0 || target >= items.length) return;
  [items[index], items[target]] = [items[target], items[index]];
}

export const firstHex = (value: string, fallback: string) => value.match(/#[0-9a-f]{6}/i)?.[0] ?? fallback;
export function shade(hex: string, amount: number): string {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift: number) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * (1 + amount)))).toString(16).padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** Fotos soltadas en la vista previa: se añaden al elemento sobre el que caen. */
export function attachImages(next: Content, selection: Selection, urls: string[]): void {
  if (!urls.length) return;
  switch (selection.kind) {
    case "hero": next.hero.image = urls[0]; break;
    case "category": { const category = next.categories.find((entry) => entry.slug === selection.slug); if (category) category.image = urls[0]; break; }
    case "line": { const line = next.lines.find((entry) => entry.slug === selection.slug); if (line) line.image = urls[0]; break; }
    case "editorial": { const block = next.categories.find((entry) => entry.slug === selection.slug)?.editorials?.[selection.index]; if (block) block.image = urls[0]; break; }
    case "product": {
      const color = next.products.find((entry) => entry.id === selection.id)?.colors[0];
      if (color) color.images = [...(color.images ?? []), ...urls].slice(0, 8);
      break;
    }
  }
}

export interface Issue { text: string; selection: Selection }

/** Problemas que impiden publicar, cada uno con el elemento al que hay que ir para arreglarlo. */
export function findIssues(content: Content): Issue[] {
  const issues: Issue[] = [];
  const seenCategories = new Set<string>();
  for (const category of content.categories) {
    const selection: Selection = { kind: "category", slug: category.slug };
    if (!category.name.trim()) issues.push({ text: "Hay una categoría sin nombre.", selection });
    if (!category.slug || seenCategories.has(category.slug)) issues.push({ text: `La categoría «${category.name}» tiene la URL vacía o repetida.`, selection });
    seenCategories.add(category.slug);
    category.editorials?.forEach((block, index) => {
      if (!block.title.trim()) issues.push({ text: `Un bloque editorial de «${category.name}» no tiene título.`, selection: { kind: "editorial", slug: category.slug, index } });
    });
  }
  const seenLines = new Set<string>();
  for (const line of content.lines) {
    const selection: Selection = { kind: "line", slug: line.slug };
    if (!line.name.trim()) issues.push({ text: "Hay una colección sin nombre.", selection });
    if (!line.slug || seenLines.has(line.slug)) issues.push({ text: `La colección «${line.name}» tiene la URL vacía o repetida.`, selection });
    seenLines.add(line.slug);
  }
  const ids = new Set<string>();
  for (const product of content.products) {
    const label = product.name.trim() || "Una pieza sin nombre";
    const selection: Selection = { kind: "product", id: product.id };
    if (!product.name.trim()) issues.push({ text: "Hay una pieza sin nombre.", selection });
    if (!product.id || ids.has(product.id)) issues.push({ text: `«${label}» tiene la URL vacía o repetida.`, selection });
    ids.add(product.id);
    if (!Number.isInteger(product.price) || product.price < 1) issues.push({ text: `«${label}» necesita un precio mayor que 0.`, selection });
    if (!product.colors.length) issues.push({ text: `«${label}» necesita al menos un color.`, selection });
    if (product.colors.some((color) => !color.name.trim())) issues.push({ text: `«${label}» tiene un color sin nombre.`, selection });
    if (new Set(product.colors.map((color) => color.name.trim())).size !== product.colors.length) issues.push({ text: `«${label}» tiene dos colores con el mismo nombre.`, selection });
    if (!content.categories.some((category) => category.slug === product.category)) issues.push({ text: `«${label}» no tiene categoría.`, selection });
  }
  return issues;
}
