import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { ART_KINDS, formatPrice, hiddenParent, normalizeContent, storefront, type Banner, type ArtKind, type Content, type Gender, type Product } from "../../shared/catalog";
import { CONTENT_ROW } from "../../shared/config";
import {
  addCategory, addLine, addProduct, attachImages, clone, duplicateProduct, exists, findIssues, firstHex, move, moveProductBefore,
  pageOf, PALETTE, parseTarget, renameCategory, renameLine, renameProduct, shade, shiftProduct, SIZE_PRESETS, targetOf,
  type Issue, type Selection,
} from "../atelier/model";
import { supabase, uploadAll } from "../atelier/supabase";
import { Area, Chips, Field, ImageDrop, Price, Section, Text, Toggle } from "../atelier/ui";
import { Art } from "../components/ProductArt";
import { getPublished, setPublished } from "../lib/content";
import type { Box, ToAtelier, ToStore } from "../lib/editBridge";

/**
 * ATELIER — editor visual de la tienda.
 * A la derecha, la tienda real mostrando el borrador tal y como quedará publicado; a la izquierda, el panel
 * del elemento seleccionado. Solo entra quien inicia sesión con un correo de la tabla `sn_admins`; las reglas
 * de la base de datos impiden publicar o subir fotos a cualquier otra persona.
 */
const DRAFT_KEY = "sn_draft";
const GENDERS: [Gender, string][] = [["mujer", "Mujer"], ["hombre", "Hombre"], ["unisex", "Unisex"]];
const ART_NAMES: Record<ArtKind, string> = {
  bag: "Bolso", tote: "Cabas", clutch: "Pochette", trunk: "Baúl", wallet: "Cartera", cardholder: "Tarjetero", blazer: "Americana", coat: "Abrigo",
  shirt: "Camisa", dress: "Vestido", loafer: "Mocasín", heel: "Tacón", boot: "Botín", sneaker: "Zapatilla", belt: "Cinturón", scarf: "Pañuelo", sunglasses: "Gafas",
  watch: "Reloj", ring: "Anillo", necklace: "Collar", bracelet: "Pulsera", earrings: "Pendientes", perfume: "Perfume", candle: "Vela",
};

// ── Historial (deshacer / rehacer) ──
interface History { stack: Content[]; index: number; key: string; at: number }
type Commit = (change: (next: Content) => void, key?: string) => void;

function useHistory(initial: Content) {
  const [history, setHistoryState] = useState<History>({ stack: [initial], index: 0, key: "", at: 0 });
  // Copia síncrona del historial: así quien llama a `commit` ve el resultado al momento (p. ej. el id de una pieza nueva).
  const ref = useRef(history);
  const setHistory = useCallback((next: History) => { ref.current = next; setHistoryState(next); }, []);
  /** Aplica un cambio. Los cambios seguidos con la misma `key` (p. ej. escribir en un campo) cuentan como uno solo al deshacer. */
  const commit: Commit = useCallback((change, key = "") => {
    const state = ref.current;
    const next = clone(state.stack[state.index]);
    change(next);
    const now = Date.now();
    const stack = state.stack.slice(0, state.index + 1);
    if (key && key === state.key && now - state.at < 1500 && stack.length > 1) {
      stack[stack.length - 1] = next;
      setHistory({ stack, index: stack.length - 1, key, at: now });
      return;
    }
    const grown = [...stack, next].slice(-100);
    setHistory({ stack: grown, index: grown.length - 1, key, at: now });
  }, [setHistory]);
  const undo = useCallback(() => { const state = ref.current; setHistory({ ...state, index: Math.max(0, state.index - 1), key: "" }); }, [setHistory]);
  const redo = useCallback(() => { const state = ref.current; setHistory({ ...state, index: Math.min(state.stack.length - 1, state.index + 1), key: "" }); }, [setHistory]);
  const reset = useCallback((content: Content) => setHistory({ stack: [content], index: 0, key: "", at: 0 }), [setHistory]);
  return { draft: history.stack[history.index], commit, undo, redo, reset, canUndo: history.index > 0, canRedo: history.index < history.stack.length - 1 };
}

// ── Vista previa: la tienda real a pantalla completa (o en un teléfono a escala) ──
type Device = "desktop" | "mobile";
const PreviewFrame = ({ device, frame }: { device: Device; frame: React.RefObject<HTMLIFrameElement | null> }) => {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1200, height: 800 });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, (size.height - 48) / 844, (size.width - 32) / 390);
  return (
    <div className={`fx-stage is-${device}`} ref={box}>
      {device === "desktop"
        ? <iframe ref={frame} title="Vista previa de la tienda" src="/?atelier=1" className="fx-frame" />
        : (
          <div className="fx-phone" style={{ width: 390 * scale, height: 844 * scale }}>
            <iframe ref={frame} title="Vista previa de la tienda" src="/?atelier=1" style={{ width: 390, height: 844, transform: `scale(${scale})` }} />
          </div>
        )}
    </div>
  );
};

// ── Ventanas flotantes: se arrastran por la cabecera, se minimizan y se cierran ──
interface Point { x: number; y: number }
const WINDOW_WIDTH = 380;
const clampPoint = (point: Point, width = WINDOW_WIDTH): Point => ({
  x: Math.round(Math.min(Math.max(8, point.x), window.innerWidth - Math.min(width, 160))),
  y: Math.round(Math.min(Math.max(8, point.y), window.innerHeight - 52)),
});

function useDrag(position: Point, onMove: (point: Point) => void) {
  const offset = useRef<Point | null>(null);
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if ((event.target as HTMLElement).closest("button, a, input, select, textarea")) return;
      offset.current = { x: event.clientX - position.x, y: event.clientY - position.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (offset.current) onMove(clampPoint({ x: event.clientX - offset.current.x, y: event.clientY - offset.current.y }));
    },
    onPointerUp: () => { offset.current = null; },
  };
}

function FloatingWindow({ title, kicker, position, onMove, onClose, onBack, children, className = "" }: {
  title: string; kicker?: string; position: Point; onMove: (point: Point) => void; onClose: () => void; onBack?: () => void; children: ReactNode; className?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useDrag(position, onMove);
  return (
    <section className={`fx-window ${collapsed ? "is-collapsed" : ""} ${dragging ? "is-dragging" : ""} ${className}`} style={{ left: position.x, top: position.y, ["--y" as string]: `${position.y}px` }} role="dialog" aria-label={title}>
      <header className="fx-window-head"
        onPointerDown={(event) => { drag.onPointerDown(event); if (!(event.target as HTMLElement).closest("button, a, input, select, textarea")) setDragging(true); }}
        onPointerMove={drag.onPointerMove}
        onPointerUp={() => { drag.onPointerUp(); setDragging(false); }}>
        {onBack && <button className="fx-head-btn" onClick={onBack} aria-label="Atrás" title="Atrás">←</button>}
        <div className="fx-window-title">{kicker && <small>{kicker}</small>}<strong>{title || "Sin nombre"}</strong></div>
        <button className="fx-head-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Desplegar" : "Minimizar"} title={collapsed ? "Desplegar" : "Minimizar"}>{collapsed ? "▢" : "–"}</button>
        <button className="fx-head-btn" onClick={onClose} aria-label="Cerrar" title="Cerrar (Esc)">×</button>
      </header>
      {!collapsed && <div className="fx-window-body">{children}</div>}
    </section>
  );
}

/** Coloca la ventana junto al elemento: a su derecha si cabe, si no a su izquierda, y si no en el borde derecho. */
function placeBeside(rect: Box | null): Point {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const windowHeight = Math.min(680, height - 172); // deja libre la barra de abajo
  if (!rect) return clampPoint({ x: width - WINDOW_WIDTH - 24, y: 80 });
  let x: number;
  if (rect.left + rect.width + 16 + WINDOW_WIDTH <= width - 16) x = rect.left + rect.width + 16;
  else if (rect.left - 16 - WINDOW_WIDTH >= 16) x = rect.left - 16 - WINDOW_WIDTH;
  else x = width - WINDOW_WIDTH - 24;
  const y = Math.min(Math.max(rect.top, 72), height - windowHeight - 16);
  return clampPoint({ x, y });
}

// ── Puerta: sesión, permisos y carga de lo publicado ──
export default function Atelier() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [admin, setAdmin] = useState<boolean | undefined>(undefined);
  const revision = useRef<string | null>(null);
  const [base, setBase] = useState<Content | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    document.title = "Atelier — Sessanta Nove";
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  const userId = session?.user.id;
  useEffect(() => {
    setAdmin(undefined);
    if (!userId) return;
    void supabase.rpc("sn_is_admin").then(({ data, error }) => setAdmin(!error && data === true));
  }, [userId]);

  // Siempre se parte de lo publicado en Supabase (nunca de una copia local antigua), para no pisar cambios.
  const load = useCallback(async () => {
    setLoadError("");
    const { data, error } = await supabase.from("sn_content").select("id,data,updated_at").in("id", [CONTENT_ROW, "atelier"]);
    if (error) { setLoadError(error.message); return; }
    const main = data.find((row) => row.id === CONTENT_ROW);
    const complete = data.find((row) => row.id === "atelier") ?? main;
    const remote = normalizeContent(complete?.data);
    if (complete && !remote) { setLoadError("No se pudo leer el catálogo completo."); return; }
    revision.current = main?.updated_at ?? null;
    setBase(remote ?? clone(getPublished()));
  }, []);
  useEffect(() => { if (admin) void load(); }, [admin, load]);

  if (session === undefined || (session && admin === undefined)) return <Loading />;
  if (!session) return <Login />;
  if (!admin) {
    return (
      <main className="at-login"><div>
        <h1>Sin acceso</h1>
        <p className="muted">La cuenta {session.user.email} no está autorizada para editar la tienda.</p>
        <button className="btn btn-outline btn-block" onClick={() => void supabase.auth.signOut()}>Cerrar sesión</button>
      </div></main>
    );
  }
  if (loadError) {
    return (
      <main className="at-login"><div>
        <h1>No se pudo cargar la tienda</h1>
        <p className="muted">{loadError}</p>
        <button className="btn btn-solid btn-block" onClick={() => void load()}>Reintentar</button>
      </div></main>
    );
  }
  if (!base) return <Loading />;
  return <Studio session={session} base={base} revision={revision} />;
}

const Loading = () => <main className="page page-center"><span className="spinner" /></main>;

function Login() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
    setBusy(false);
    if (error) setMessage(error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : error.message === "Email not confirmed" ? "Confirma tu correo con el enlace que te enviamos." : error.message);
  };
  return (
    <main className="at-login">
      <form onSubmit={submit}>
        <span className="sn-mark" aria-hidden="true" />
        <h1>Atelier</h1>
        <p className="muted">Editor de Sessanta Nove</p>
        <Field label="Correo"><input name="email" type="email" required autoComplete="email" /></Field>
        <Field label="Contraseña"><input name="password" type="password" required autoComplete="current-password" /></Field>
        {message && <p className="notice" role="alert">{message}</p>}
        <button className="btn btn-solid btn-block" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
        <Link href="/" className="link">Volver a la tienda</Link>
      </form>
    </main>
  );
}

// ── Estudio ──
type Notice = { kind: "ok" | "error" | "busy"; text: string; issues?: Issue[] } | null;

function Studio({ session, base, revision }: { session: Session; base: Content; revision: { current: string | null } }) {
  const [published, setPublishedState] = useState(base);
  const restored = useMemo(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      const draft = saved?.draft ? normalizeContent(saved.draft) : null;
      return draft && JSON.stringify(draft) !== JSON.stringify(base) ? { draft, savedAt: Number(saved.savedAt) || 0 } : null;
    } catch { return null; }
  }, [base]);
  const { draft, commit, undo, redo, reset, canUndo, canRedo } = useHistory(restored?.draft ?? base);
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  const [selection, setSelection] = useState<Selection | null>(null);
  // Cambia al pasar a otro elemento (no al renombrarlo): así el formulario se reinicia y el cursor va al nombre.
  const [formNonce, setFormNonce] = useState(0);
  const [device, setDevice] = useState<Device>("desktop");
  const [editing, setEditing] = useState(true);
  // Ventanas flotantes: la del elemento (junto a él salvo que la hayas movido), la de contenido y la barra.
  const [inspector, setInspector] = useState<Point | null>(null);
  const pinned = useRef(false);
  const [layers, setLayers] = useState<Point | null>(null);
  const [toolbar, setToolbar] = useState<Point | null>(null);
  const toolbarDrag = useRef<Point | null>(null);
  const [hint, setHint] = useState(true);
  const [path, setPath] = useState("/");
  const [notice, setNotice] = useState<Notice>(null);
  const [menu, setMenu] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const latest = useRef({ draft, selection, path });
  latest.current = { draft, selection, path };

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(published), [draft, published]);
  const publishedIds = useMemo(() => new Set(published.products.map((product) => product.id)), [published]);
  const current = selection && exists(draft, selection) ? selection : null;

  const toStore = useCallback((message: ToStore) => frame.current?.contentWindow?.postMessage(message, window.location.origin), []);

  /** Selecciona algo. Desde el panel lleva la vista previa a la página donde se ve; desde la vista previa no la mueve. */
  const select = useCallback((next: Selection | null, from: "panel" | "preview" = "panel") => {
    if (targetOf(next) !== targetOf(latest.current.selection)) setFormNonce((value) => value + 1);
    latest.current.selection = next;
    setSelection(next);
    if (!next) { setInspector(null); pinned.current = false; return; }
    setInspector((value) => value ?? placeBeside(null));
    if (from === "panel") {
      const { draft: content, path: now } = latest.current;
      const page = pageOf(content, next);
      const onProductPage = next.kind === "product" && now === `/producto/${next.id}`;
      if (!onProductPage && now !== page) toStore({ type: "sn-goto", path: page });
    }
  }, [toStore]);

  // Borrador → vista previa (con un pequeño margen para no repintar en cada tecla).
  useEffect(() => {
    if (!ready.current) return;
    const timer = window.setTimeout(() => toStore({ type: "sn-draft", content: draft }), 60);
    return () => window.clearTimeout(timer);
  }, [draft, toStore]);
  useEffect(() => { toStore({ type: "sn-select", target: targetOf(current), reveal: true }); }, [toStore, current && targetOf(current)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { toStore({ type: "sn-mode", editing }); }, [editing, toStore]);

  // Guarda el borrador en este navegador para no perderlo si se cierra la pestaña.
  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, savedAt: Date.now() }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch { /* sin almacenamiento */ }
  }, [draft, dirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const fail = useCallback((text: string) => setNotice({ kind: "error", text }), []);
  useEffect(() => {
    if (notice?.kind !== "ok") return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const createProduct = useCallback((category: string) => {
    let id = "";
    commit((next) => { id = addProduct(next, category); });
    // `commit` es síncrono dentro del setState: el id ya está calculado cuando se ejecuta el siguiente render.
    window.setTimeout(() => select({ kind: "product", id }, "preview"), 0);
  }, [commit, select]);

  // Mensajes de la vista previa.
  useEffect(() => {
    const onMessage = async (event: MessageEvent<ToAtelier>) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const message = event.data;
      switch (message?.type) {
        case "sn-ready":
          ready.current = true;
          toStore({ type: "sn-draft", content: latest.current.draft });
          toStore({ type: "sn-mode", editing });
          toStore({ type: "sn-select", target: targetOf(latest.current.selection) });
          break;
        case "sn-location": {
          setPath(message.path);
          const match = message.path.match(/^\/producto\/([^/?#]+)/);
          if (match && latest.current.draft.products.some((product) => product.id === match[1])) select({ kind: "product", id: match[1] }, "preview");
          break;
        }
        case "sn-select": { const next = parseTarget(message.target); if (next) select(next, "preview"); break; }
        case "sn-add": {
          if (message.target === "category") { let slug = ""; commit((next) => { slug = addCategory(next); }); window.setTimeout(() => select({ kind: "category", slug }, "preview"), 0); }
          else if (message.target === "line") { let slug = ""; commit((next) => { slug = addLine(next); }); window.setTimeout(() => select({ kind: "line", slug }, "preview"), 0); }
          else if (message.target.startsWith("product:")) createProduct(message.target.slice(8));
          break;
        }
        case "sn-move": commit((next) => moveProductBefore(next, message.id, message.before)); break;
        case "sn-history": if (message.action === "undo") undo(); else redo(); break;
        case "sn-escape": select(null); break;
        case "sn-rect": {
          if (pinned.current || message.target !== targetOf(latest.current.selection) || !frame.current) break;
          // Pasa las coordenadas de dentro de la vista previa a las de la pantalla (el móvil va a escala).
          const box = frame.current.getBoundingClientRect();
          const scale = box.width / (frame.current.offsetWidth || box.width) || 1;
          const { rect } = message;
          setInspector(placeBeside({ left: box.left + rect.left * scale, top: box.top + rect.top * scale, width: rect.width * scale, height: rect.height * scale }));
          break;
        }
        case "sn-files": {
          const target = parseTarget(message.target);
          if (!target) break;
          select(target, "preview");
          setNotice({ kind: "busy", text: `Subiendo ${message.files.length > 1 ? `${message.files.length} fotos` : "la foto"}…` });
          try {
            const urls = await uploadAll(message.files.slice(0, 8));
            commit((next) => attachImages(next, target, urls));
            setNotice({ kind: "ok", text: "Foto añadida." });
          } catch (problem) {
            fail(problem instanceof Error ? problem.message : "No se pudo subir la foto.");
          }
          break;
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [commit, createProduct, editing, fail, select, toStore, undo, redo]);

  // Atajos: deshacer y rehacer.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target as HTMLElement).closest?.("input, textarea, select")) { select(null); return; }
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undo(); }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, select]);

  const publish = async () => {
    const issues = findIssues(draft);
    if (issues.length) { setNotice({ kind: "error", text: "Antes de publicar, corrige esto:", issues }); return; }
    if (draft.products.length > 600 || draft.categories.length > 16 || draft.lines.length > 12 || draft.categories.some((category) => (category.editorials?.length ?? 0) > 6)) {
      fail("Se superó el límite de 600 piezas, 16 categorías, 12 colecciones o 6 bloques por categoría. Los elementos ocultos también se conservan.");
      return;
    }
    const clean = normalizeContent(draft);
    if (!clean) { fail("El borrador no es válido."); return; }
    if (clean.products.length !== draft.products.length || clean.categories.length !== draft.categories.length || clean.lines.length !== draft.lines.length) {
      fail("Revisa las piezas, categorías y colecciones. Alguna perdería su ficha al publicar.");
      return;
    }
    setNotice({ kind: "busy", text: "Publicando…" });
    const visible = storefront(clean);
    const { data: updatedAt, error } = await supabase.rpc("sn_publish", {
      full_catalog: clean, storefront: visible, expected_at: revision.current,
    });
    if (error) { fail(error.code === "42501" ? "Tu cuenta no tiene permiso para publicar." : `No se pudo publicar: ${error.message}`); return; }
    revision.current = updatedAt;
    const check = await supabase.from("sn_content").select("id,data").in("id", [CONTENT_ROW, "atelier"]);
    const saved = (id: string) => normalizeContent(check.data?.find((row) => row.id === id)?.data);
    if (JSON.stringify(saved("atelier")) !== JSON.stringify(clean) ||
        JSON.stringify(saved(CONTENT_ROW)) !== JSON.stringify(normalizeContent(visible))) {
      fail("Se envió, pero no se pudo comprobar lo publicado. Recarga el Atelier para verificarlo.");
      return;
    }
    setPublished(visible);
    setPublishedState(clean);
    reset(clean);
    setShowRestored(false);
    setNotice({ kind: "ok", text: "Publicado. Los cambios ya están en la tienda." });
  };

  const discard = () => {
    if (!window.confirm("¿Descartar todos los cambios sin publicar?")) return;
    reset(clone(published));
    setShowRestored(false);
    setNotice(null);
  };

  const changePassword = async () => {
    setMenu(false);
    const password = window.prompt("Nueva contraseña (mínimo 8 caracteres):");
    if (password === null) return;
    if (password.length < 8) { fail("La contraseña debe tener al menos 8 caracteres."); return; }
    const { error } = await supabase.auth.updateUser({ password });
    setNotice(error ? { kind: "error", text: `No se pudo cambiar la contraseña: ${error.message}` } : { kind: "ok", text: "Contraseña cambiada." });
  };

  const panelProps = { draft, commit, select, fail, publishedIds, toStore, path };

  const kindLabel: Record<Selection["kind"], string> = { hero: "Portada", category: "Categoría", line: "Colección", product: "Pieza", editorial: "Bloque editorial" };
  const titleOf = (item: Selection): string => {
    switch (item.kind) {
      case "hero": return draft.hero.title;
      case "category": return draft.categories.find((category) => category.slug === item.slug)?.name ?? "";
      case "line": return draft.lines.find((line) => line.slug === item.slug)?.name ?? "";
      case "product": return draft.products.find((product) => product.id === item.id)?.name ?? "";
      case "editorial": return draft.categories.find((category) => category.slug === item.slug)?.editorials?.[item.index]?.title ?? "";
    }
  };
  const back = (item: Selection) => {
    if (item.kind === "product") select({ kind: "category", slug: draft.products.find((product) => product.id === item.id)?.category ?? "" });
    else if (item.kind === "editorial") select({ kind: "category", slug: item.slug });
    else { select(null); setLayers((value) => value ?? clampPoint({ x: 16, y: 16 })); }
  };
  const moveToolbar = {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest("button, a")) return;
      const box = event.currentTarget.getBoundingClientRect();
      toolbarDrag.current = { x: event.clientX - box.left, y: event.clientY - box.top };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (toolbarDrag.current) setToolbar(clampPoint({ x: event.clientX - toolbarDrag.current.x, y: event.clientY - toolbarDrag.current.y }, 300));
    },
    onPointerUp: () => { toolbarDrag.current = null; },
  };

  return (
    <div className="st fx">
      <PreviewFrame device={device} frame={frame} />

      <div className="fx-toolbar" style={toolbar ? { left: toolbar.x, top: toolbar.y, bottom: "auto", transform: "none" } : undefined} {...moveToolbar} role="toolbar" aria-label="Atelier">
        <span className="fx-grip" aria-hidden="true" title="Arrastra para mover" />
        <span className="sn-mark" aria-hidden="true" />
        <span className={`fx-status ${dirty ? "is-dirty" : ""}`}>{dirty ? "Sin publicar" : "Publicado"}</span>
        <button className="fx-tool is-icon" onClick={undo} disabled={!canUndo} title="Deshacer (Ctrl+Z)" aria-label="Deshacer">↶</button>
        <button className="fx-tool is-icon" onClick={redo} disabled={!canRedo} title="Rehacer (Ctrl+Shift+Z)" aria-label="Rehacer">↷</button>
        <span className="fx-sep" />
        <button className={`fx-tool ${layers ? "is-on" : ""}`} onClick={() => setLayers(layers ? null : clampPoint({ x: 16, y: 16 }))} aria-pressed={Boolean(layers)}>Contenido</button>
        <div className="fx-seg" role="radiogroup" aria-label="Modo">
          <button role="radio" aria-checked={editing} className={editing ? "is-on" : ""} onClick={() => setEditing(true)} title="Clic sobre la tienda para editar">Editar</button>
          <button role="radio" aria-checked={!editing} className={!editing ? "is-on" : ""} onClick={() => setEditing(false)} title="Muévete por la tienda como un cliente">Navegar</button>
        </div>
        <div className="fx-seg" role="radiogroup" aria-label="Dispositivo">
          <button role="radio" aria-checked={device === "desktop"} className={device === "desktop" ? "is-on" : ""} onClick={() => setDevice("desktop")}>Ordenador</button>
          <button role="radio" aria-checked={device === "mobile"} className={device === "mobile" ? "is-on" : ""} onClick={() => setDevice("mobile")}>Móvil</button>
        </div>
        <span className="fx-sep" />
        <button className="fx-tool" onClick={discard} disabled={!dirty}>Descartar</button>
        <button className="fx-tool is-solid" onClick={() => void publish()} disabled={!dirty || notice?.kind === "busy"}>Publicar</button>
        <div className="st-menu">
          <button className="fx-tool is-icon" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Cuenta">⋯</button>
          {menu && (
            <div className="st-menu-list fx-menu" onMouseLeave={() => setMenu(false)}>
              <span className="muted">{session.user.email}</span>
              <span className="muted small">Página: {path}</span>
              <a href="/" target="_blank" rel="noreferrer">Abrir la tienda publicada</a>
              <button onClick={() => { setToolbar(null); setLayers(null); setMenu(false); }}>Recolocar las ventanas</button>
              <button onClick={() => void changePassword()}>Cambiar contraseña</button>
              <button onClick={() => void supabase.auth.signOut()}>Cerrar sesión</button>
            </div>
          )}
        </div>
      </div>

      <div className="fx-toasts">
        {showRestored && restored && (
          <div className="fx-toast is-busy">
            <span>Hemos recuperado tu borrador sin publicar{restored.savedAt ? ` del ${new Date(restored.savedAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}` : ""}.</span>
            <button onClick={() => setShowRestored(false)}>Seguir con él</button>
            <button onClick={() => { reset(clone(published)); setShowRestored(false); }}>Empezar desde lo publicado</button>
          </div>
        )}
        {notice && (
          <div className={`fx-toast is-${notice.kind}`} role="status">
            {notice.kind === "busy" && <span className="spinner" />}
            <span>{notice.text}</span>
            {notice.issues && <ul>{notice.issues.slice(0, 6).map((issue, at) => <li key={at}><button onClick={() => select(issue.selection)}>{issue.text}</button></li>)}</ul>}
            {notice.kind !== "busy" && <button className="fx-toast-close" onClick={() => setNotice(null)} aria-label="Cerrar aviso">×</button>}
          </div>
        )}
        {hint && editing && !current && !notice && !showRestored && (
          <div className="fx-toast is-hint">
            <span>Haz clic en cualquier elemento para editarlo · Arrastra las piezas para ordenarlas · Suelta fotos encima</span>
            <button className="fx-toast-close" onClick={() => setHint(false)} aria-label="Ocultar ayuda">×</button>
          </div>
        )}
      </div>

      {layers && (
        <FloatingWindow className="is-layers" title="Contenido de la tienda" position={layers} onMove={setLayers} onClose={() => setLayers(null)}>
          <Overview {...panelProps} />
        </FloatingWindow>
      )}

      {current && inspector && (
        <FloatingWindow key={`${current.kind}-${formNonce}`} kicker={kindLabel[current.kind]} title={titleOf(current)} position={inspector}
          onMove={(point) => { pinned.current = true; setInspector(point); }} onClose={() => select(null)} onBack={() => back(current)}>
          {current.kind === "hero" && <HeroForm {...panelProps} />}
          {current.kind === "category" && <CategoryForm {...panelProps} slug={current.slug} createProduct={createProduct} />}
          {current.kind === "line" && <LineForm {...panelProps} slug={current.slug} />}
          {current.kind === "product" && <ProductForm {...panelProps} key={formNonce} id={current.id} onRenamed={(id) => { latest.current.selection = { kind: "product", id }; setSelection({ kind: "product", id }); }} />}
          {current.kind === "editorial" && <EditorialForm {...panelProps} slug={current.slug} index={current.index} />}
        </FloatingWindow>
      )}
    </div>
  );
}

interface PanelProps {
  draft: Content;
  commit: Commit;
  select: (next: Selection | null, from?: "panel" | "preview") => void;
  fail: (text: string) => void;
  publishedIds: Set<string>;
  toStore: (message: ToStore) => void;
  path: string;
}

const Thumb = ({ product }: { product: Product }) => (
  <span className="st-mini">{product.colors[0]?.images?.[0] ? <img src={product.colors[0].images[0]} alt="" /> : <Art kind={product.art} color={product.colors[0]} />}</span>
);

const Row = ({ onClick, children, aside }: { onClick: () => void; children: ReactNode; aside?: ReactNode }) => (
  <button type="button" className="st-row" onClick={onClick}><span className="st-row-main">{children}</span>{aside}<span className="st-chevron" aria-hidden="true">›</span></button>
);

function Visibility({ hidden, change, hint, inherited }: { inherited?: boolean; hidden?: boolean; change: (value?: boolean) => void; hint?: string }) {
  return <div className="st-visibility">
    <div className="st-inline">
      <strong>{hidden ? "Oculto en la tienda" : inherited ? "Oculto por el grupo" : "Visible en la tienda"}</strong>
      <button type="button" className="st-btn is-small" onClick={() => change(hidden ? undefined : true)}>{hidden ? "Mostrar" : inherited ? "Mantener oculto" : "Ocultar"}</button>
    </div>
    {hint && <p className="muted small">{hint}</p>}
  </div>;
}

function BannerForm({ banner, change, fail }: { banner?: Banner; change: (banner?: Banner) => void; fail: PanelProps["fail"] }) {
  return <Section title="Banner entre las piezas">
    {banner && <Visibility hidden={banner.hidden} change={(hidden) => change({ ...banner, hidden })} />}
    <ImageDrop label="Foto panorámica" images={banner ? [banner.image] : []} onError={fail}
      hint="Usa una foto horizontal con el motivo centrado. Se intercala en Destacados a partir de seis piezas."
      onChange={([image]) => change(image ? { ...banner, image } : undefined)} />
  </Section>;
}

const badge = (item: { hidden?: boolean }) => item.hidden && <em className="st-tag">Oculto</em>;
const productBadge = (draft: Content, product: Product) => product.hidden ? badge(product)
  : hiddenParent(draft, product) && <em className="st-tag">En grupo oculto</em>;

function Overview({ draft, commit, select }: PanelProps) {
  const [query, setQuery] = useState("");
  const [onlyHidden, setOnlyHidden] = useState(false);
  const term = query.trim().toLowerCase();
  const results = draft.products.filter((product) => (!onlyHidden || product.hidden || hiddenParent(draft, product)) && product.name.toLowerCase().includes(term));
  return (
    <div className="st-stack">
      <div className="st-intro">
        <h2>¿Qué quieres cambiar?</h2>
        <p className="muted">Elige aquí o haz clic directamente sobre la tienda de la derecha.</p>
      </div>
      <Field label="Buscar una pieza"><input type="search" value={query} placeholder="Nombre de la pieza…" onChange={(event) => setQuery(event.target.value)} /></Field>
      <Toggle label="Solo piezas ocultas" hint="Incluye las de categorías y colecciones ocultas. Los cambios se aplican al publicar." checked={onlyHidden} onChange={setOnlyHidden} />
      {(term || onlyHidden) && (
        <div className="st-list">
          {results.length ? results.map((product) => (
            <Row key={product.id} onClick={() => select({ kind: "product", id: product.id })} aside={<span className="muted">{formatPrice(product.price)}</span>}><Thumb product={product} />{product.name}{productBadge(draft, product)}</Row>
          )) : <p className="muted">No hay piezas que coincidan.</p>}
        </div>
      )}

      <Section title="Portada"><div className="st-list"><Row onClick={() => select({ kind: "hero" })}>Bienvenida y banner del catálogo{badge(draft.hero)}</Row></div></Section>

      <Section title="Categorías y piezas" action={<button className="st-link" onClick={() => { let slug = ""; commit((next) => { slug = addCategory(next); }); window.setTimeout(() => select({ kind: "category", slug }), 0); }}>+ Nueva</button>}>
        <div className="st-list">
          {draft.categories.map((category) => (
            <Row key={category.slug} onClick={() => select({ kind: "category", slug: category.slug })} aside={<span className="muted">{draft.products.filter((product) => product.category === category.slug).length} piezas</span>}>{category.name}{badge(category)}</Row>
          ))}
        </div>
      </Section>

      <Section title="Colecciones" action={<button className="st-link" onClick={() => { let slug = ""; commit((next) => { slug = addLine(next); }); window.setTimeout(() => select({ kind: "line", slug }), 0); }}>+ Nueva</button>}>
        <div className="st-list">
          {draft.lines.map((line) => <Row key={line.slug} onClick={() => select({ kind: "line", slug: line.slug })} aside={<span className="muted">{draft.products.filter((product) => product.line === line.slug).length} piezas</span>}>{line.name}{badge(line)}</Row>)}
        </div>
      </Section>
    </div>
  );
}

function HeroForm({ draft, commit, fail }: PanelProps) {
  const hero = draft.hero;
  return (
    <div className="st-stack">
      <h2>Portada</h2>
      <Visibility hidden={hero.hidden} change={(hidden) => commit((next) => { next.hero.hidden = hidden; })} hint="La bienvenida también se oculta si su enlace apunta a una sección oculta." />
      <ImageDrop label="Foto a pantalla completa" images={hero.image ? [hero.image] : []} onError={fail} hint="Horizontal, de al menos 1920 px. Sin foto se muestra el monograma."
        onChange={(urls) => commit((next) => { next.hero.image = urls[0] ?? ""; })} />
      <Text label="Etiqueta pequeña" value={hero.eyebrow} onChange={(value) => commit((next) => { next.hero.eyebrow = value; }, "hero-eyebrow")} />
      <Text label="Título" value={hero.title} onChange={(value) => commit((next) => { next.hero.title = value; }, "hero-title")} />
      <Text label="Texto del enlace" value={hero.cta} onChange={(value) => commit((next) => { next.hero.cta = value; }, "hero-cta")} />
      <Field label="El enlace lleva a">
        <select value={hero.href} onChange={(event) => commit((next) => { next.hero.href = event.target.value; })}>
          <option value="/coleccion">Toda la colección</option>
          <option value="/mujer">Mujer</option>
          <option value="/hombre">Hombre</option>
          {draft.lines.map((line) => <option key={line.slug} value={`/linea/${line.slug}`}>Colección {line.name}</option>)}
          {draft.categories.map((category) => <option key={category.slug} value={`/coleccion/${category.slug}`}>{category.name}</option>)}
        </select>
      </Field>
      <BannerForm banner={hero.banner} fail={fail} change={(banner) => commit((next) => { next.hero.banner = banner; })} />
    </div>
  );
}

function CategoryForm({ draft, commit, select, fail, slug, createProduct }: PanelProps & { slug: string; createProduct: (category: string) => void }) {
  const index = draft.categories.findIndex((category) => category.slug === slug);
  const category = draft.categories[index];
  const pieces = draft.products.filter((product) => product.category === slug);
  const set = (change: (entry: typeof category) => void, key?: string) => commit((next) => change(next.categories[index]), key);
  const remove = () => {
    if (pieces.length) { fail(`«${category.name}» tiene ${pieces.length} piezas. Muévelas a otra categoría o elimínalas antes.`); return; }
    if (window.confirm(`¿Eliminar la categoría «${category.name}»?`)) { commit((next) => { next.categories.splice(index, 1); }); select(null); }
  };
  return (
    <div className="st-stack">
      <span className="st-kicker">Categoría</span>
      <Visibility hidden={category.hidden} change={(hidden) => set((entry) => { entry.hidden = hidden; })} hint="Al ocultar este grupo se ocultan todas sus piezas. Al mostrarlo se conserva la visibilidad individual." />
      <Text big label="Nombre" value={category.name} onChange={(value) => set((entry) => { entry.name = value; }, `cat-name-${slug}`)} />

      <BannerForm banner={category.banner} fail={fail} change={(banner) => set((entry) => { entry.banner = banner; })} />
      <Section title={`Piezas (${pieces.length})`} action={<button className="st-btn is-solid is-small" onClick={() => createProduct(slug)}>+ Nueva pieza</button>}>
        <p className="muted small">El orden es el de la cuadrícula. También puedes arrastrar las piezas en la vista previa.</p>
        <div className="st-list">
          {pieces.map((product, position) => (
            <div key={product.id} className="st-row-wrap">
              <Row onClick={() => select({ kind: "product", id: product.id })} aside={<>{product.big && <em className="st-tag">2×2</em>}<span className="muted">{formatPrice(product.price)}</span></>}><Thumb product={product} />{product.name}{productBadge(draft, product)}</Row>
              <div className="st-order">
                <button disabled={position === 0} onClick={() => commit((next) => shiftProduct(next, product.id, -1))} aria-label={`Subir ${product.name}`}>↑</button>
                <button disabled={position === pieces.length - 1} onClick={() => commit((next) => shiftProduct(next, product.id, 1))} aria-label={`Bajar ${product.name}`}>↓</button>
              </div>
            </div>
          ))}
          {!pieces.length && <p className="muted">Todavía no hay piezas. Pulsa «+ Nueva pieza».</p>}
        </div>
      </Section>

      <Section title="Bloques editoriales" action={<button className="st-link" onClick={() => { set((entry) => { entry.editorials = [...(entry.editorials ?? []), { title: "Nuevo bloque", background: "linear-gradient(160deg, #e9dfcd, #f6f1e7)", position: 0 }]; }); window.setTimeout(() => select({ kind: "editorial", slug, index: (category.editorials ?? []).length }, "preview"), 0); }}>+ Añadir</button>}>
        <p className="muted small">Recuadros grandes (2×2) con foto o color, intercalados entre las piezas.</p>
        <div className="st-list">
          {(category.editorials ?? []).map((block, at) => <Row key={at} onClick={() => select({ kind: "editorial", slug, index: at }, "preview")} aside={<span className="muted">tras la pieza {block.position}</span>}>{block.title}{badge(block)}</Row>)}
        </div>
      </Section>

      <ImageDrop label="Foto en la portada" images={category.image ? [category.image] : []} onError={fail} hint="Vertical (4:5). Sin foto se usa la primera pieza de la categoría."
        onChange={(urls) => set((entry) => { entry.image = urls[0]; })} />

      <details className="st-more">
        <summary>Más opciones</summary>
        <Field label="Dirección (URL)" hint={`La categoría se abre en /coleccion/${slug}`}>
          <input key={slug} defaultValue={slug} onBlur={(event) => { const value = event.target.value; let fresh = slug; commit((next) => { fresh = renameCategory(next, slug, value); }); if (fresh !== slug) window.setTimeout(() => select({ kind: "category", slug: fresh }), 0); }} />
        </Field>
        <div className="st-inline">
          <span className="st-label">Posición en la portada</span>
          <button className="st-btn is-small" disabled={index === 0} onClick={() => commit((next) => move(next.categories, index, -1))}>← Antes</button>
          <button className="st-btn is-small" disabled={index === draft.categories.length - 1} onClick={() => commit((next) => move(next.categories, index, 1))}>Después →</button>
        </div>
        <button className="st-danger" onClick={remove}>Eliminar categoría</button>
      </details>
    </div>
  );
}

function EditorialForm({ draft, commit, select, fail, slug, index }: PanelProps & { slug: string; index: number }) {
  const categoryIndex = draft.categories.findIndex((category) => category.slug === slug);
  const category = draft.categories[categoryIndex];
  const block = category.editorials![index];
  const count = draft.products.filter((product) => product.category === slug).length;
  const set = (change: (entry: typeof block) => void, key?: string) => commit((next) => change(next.categories[categoryIndex].editorials![index]), key);
  return (
    <div className="st-stack">
      <span className="st-kicker">Bloque editorial · {category.name}</span>
      <Visibility hidden={block.hidden} change={(hidden) => set((entry) => { entry.hidden = hidden; })} />
      <Text big label="Título" value={block.title} onChange={(value) => set((entry) => { entry.title = value; }, `ed-title-${slug}-${index}`)} />
      <Text label="Texto" value={block.text ?? ""} onChange={(value) => set((entry) => { entry.text = value; }, `ed-text-${slug}-${index}`)} />
      <div className="st-inline">
        <span className="st-label">Posición: tras la pieza n.º {block.position}</span>
        <button className="st-btn is-small" disabled={block.position <= 0} onClick={() => set((entry) => { entry.position = Math.max(0, entry.position - 1); })}>← Antes</button>
        <button className="st-btn is-small" disabled={block.position >= count} onClick={() => set((entry) => { entry.position = Math.min(count, entry.position + 1); })}>Después →</button>
      </div>
      <ImageDrop label="Foto" images={block.image ? [block.image] : []} onError={fail} hint="Cuadrada. Sin foto se muestra el monograma sobre el color de fondo."
        onChange={(urls) => set((entry) => { entry.image = urls[0]; })} />
      <div className="st-inline">
        <Field label="Color de fondo"><input type="color" value={firstHex(block.background, "#ece5d8")} onChange={(event) => set((entry) => { entry.background = `linear-gradient(160deg, ${event.target.value}, ${shade(event.target.value, 0.12)})`; }, `ed-bg-${slug}-${index}`)} /></Field>
        <Toggle label="Texto en blanco" checked={Boolean(block.dark)} onChange={(checked) => set((entry) => { entry.dark = checked || undefined; })} />
      </div>
      <button className="st-danger" onClick={() => { commit((next) => { next.categories[categoryIndex].editorials!.splice(index, 1); }); select({ kind: "category", slug }); }}>Quitar bloque</button>
    </div>
  );
}

function LineForm({ draft, commit, select, fail, slug, toStore }: PanelProps & { slug: string }) {
  const index = draft.lines.findIndex((line) => line.slug === slug);
  const line = draft.lines[index];
  const count = draft.products.filter((product) => product.line === slug).length;
  const set = (change: (entry: typeof line) => void, key?: string) => commit((next) => change(next.lines[index]), key);
  return (
    <div className="st-stack">
      <span className="st-kicker">Colección</span>
      <Visibility hidden={line.hidden} change={(hidden) => set((entry) => { entry.hidden = hidden; })} hint="Al ocultar este grupo se ocultan todas sus piezas. Al mostrarlo se conserva la visibilidad individual." />
      <Text big label="Nombre" value={line.name} onChange={(value) => set((entry) => { entry.name = value; }, `line-name-${slug}`)} />
      <Text label="Etiqueta pequeña" value={line.eyebrow} onChange={(value) => set((entry) => { entry.eyebrow = value; }, `line-eyebrow-${slug}`)} />
      <Text label="Título del bloque en la portada" value={line.title} onChange={(value) => set((entry) => { entry.title = value; }, `line-title-${slug}`)} />
      <ImageDrop label="Foto del bloque" images={line.image ? [line.image] : []} onError={fail} hint="Horizontal, de al menos 1920 px. Sin foto se muestra el monograma sobre el color de fondo."
        onChange={(urls) => set((entry) => { entry.image = urls[0]; })} />
      <Field label="Color de fondo (sin foto)"><input type="color" value={firstHex(line.background, "#4a3324")} onChange={(event) => set((entry) => { entry.background = `radial-gradient(120% 90% at 60% 20%, ${event.target.value} 0%, ${shade(event.target.value, -0.5)} 60%, ${shade(event.target.value, -0.72)} 100%)`; }, `line-bg-${slug}`)} /></Field>
      <BannerForm banner={line.banner} fail={fail} change={(banner) => set((entry) => { entry.banner = banner; })} />
      <p className="muted small">{count} piezas pertenecen a esta colección; en la portada se muestran las 4 primeras. Asigna piezas a la colección desde cada pieza.</p>
      <div className="st-list">
        {draft.products.filter((product) => product.line === slug).map((product) => (
          <Row key={product.id} onClick={() => select({ kind: "product", id: product.id })}><Thumb product={product} />{product.name}{productBadge(draft, product)}</Row>
        ))}
      </div>
      <button className="st-btn" onClick={() => toStore({ type: "sn-goto", path: `/linea/${slug}` })}>Ver la página de la colección</button>
      <details className="st-more">
        <summary>Más opciones</summary>
        <Field label="Dirección (URL)" hint={`La colección se abre en /linea/${slug}`}>
          <input key={slug} defaultValue={slug} onBlur={(event) => { const value = event.target.value; let fresh = slug; commit((next) => { fresh = renameLine(next, slug, value); }); if (fresh !== slug) window.setTimeout(() => select({ kind: "line", slug: fresh }), 0); }} />
        </Field>
        <div className="st-inline">
          <span className="st-label">Posición en la portada</span>
          <button className="st-btn is-small" disabled={index === 0} onClick={() => commit((next) => move(next.lines, index, -1))}>↑ Antes</button>
          <button className="st-btn is-small" disabled={index === draft.lines.length - 1} onClick={() => commit((next) => move(next.lines, index, 1))}>↓ Después</button>
        </div>
        <button className="st-danger" onClick={() => { if (window.confirm(`¿Eliminar la colección «${line.name}»? Sus piezas se conservan.`)) { commit((next) => { next.products.forEach((product) => { if (product.line === slug) product.line = ""; }); next.lines.splice(index, 1); }); select(null); } }}>Eliminar colección</button>
      </details>
    </div>
  );
}

function ProductForm({ draft, commit, fail, publishedIds, toStore, path, id, onRenamed, select }: PanelProps & { id: string; onRenamed: (id: string) => void }) {
  const index = draft.products.findIndex((product) => product.id === id);
  const product = draft.products[index];
  const [active, setActive] = useState(0);
  const [sizeInput, setSizeInput] = useState("");
  const colorIndex = Math.min(active, product.colors.length - 1);
  const color = product.colors[colorIndex];
  const parent = hiddenParent(draft, product);
  const isNewPiece = !publishedIds.has(id);
  const set = (change: (entry: Product) => void, key?: string) => commit((next) => { const entry = next.products.find((item) => item.id === id); if (entry) change(entry); }, key);
  const setColor = (change: (entry: Product["colors"][number]) => void, key?: string) => set((entry) => change(entry.colors[colorIndex]), key);

  const rename = (name: string) => {
    let fresh = id;
    commit((next) => { fresh = renameProduct(next, id, name, publishedIds); }, `name-${index}`);
    if (fresh !== id) {
      if (path === `/producto/${id}`) toStore({ type: "sn-goto", path: `/producto/${fresh}` });
      onRenamed(fresh);
    }
  };
  const addSizes = (values: string[]) => set((entry) => { entry.sizes = [...new Set([...(entry.sizes ?? []), ...values.map((value) => value.trim()).filter(Boolean)])]; });
  const usedNames = new Set(product.colors.map((entry) => entry.name));

  return (
    <div className="st-stack">
      <div className="st-product-head">
        <span className="st-kicker">Pieza · {draft.categories.find((category) => category.slug === product.category)?.name}</span>
        <div className="st-inline">
          {path === `/producto/${id}`
            ? <button className="st-link" onClick={() => toStore({ type: "sn-goto", path: `/coleccion/${product.category}` })}>Ver en la cuadrícula</button>
            : <button className="st-link" onClick={() => toStore({ type: "sn-goto", path: `/producto/${id}` })}>Ver su ficha</button>}
        </div>
      </div>
      <Visibility inherited={Boolean(parent)} hidden={product.hidden} change={(hidden) => set((entry) => { entry.hidden = hidden; })}
        hint={parent ? `«${parent.name}» está oculto. La pieza solo aparecerá cuando ambos estén visibles.` : "El cambio se aplica al publicar. Conservas la ficha y sus fotos."} />
      <Text big autoFocus={isNewPiece && product.name === "Nueva pieza"} label="Nombre" value={product.name} onChange={rename} />
      <Price value={product.price} onChange={(value) => set((entry) => { entry.price = value; }, `price-${index}`)} />

      <Section title="Fotos y colores">
        <div className="st-colors" role="tablist" aria-label="Colores">
          {product.colors.map((entry, at) => (
            <button key={at} role="tab" aria-selected={at === colorIndex} className={`st-color ${at === colorIndex ? "is-on" : ""}`} onClick={() => setActive(at)} title={entry.name}>
              <span className="st-mini">{entry.images?.[0] ? <img src={entry.images[0]} alt="" /> : <Art kind={product.art} color={entry} />}</span>
              <span>{entry.name || "Sin nombre"}</span>
            </button>
          ))}
        </div>
        <ImageDrop multiple label={`Fotos en ${color.name || "este color"}`} images={color.images ?? []} onError={fail}
          hint="La primera es la que se ve en la cuadrícula; en la ficha se ven todas. Sin fotos se dibuja la ilustración."
          onChange={(urls) => setColor((entry) => { entry.images = urls.length ? urls : undefined; })} />
        <div className="st-inline">
          <Text label="Nombre del color" value={color.name} onChange={(value) => setColor((entry) => { entry.name = value; }, `color-name-${index}-${colorIndex}`)} />
          <Field label="Tono"><input type="color" value={color.hex} onChange={(event) => setColor((entry) => { entry.hex = event.target.value; }, `color-hex-${index}-${colorIndex}`)} /></Field>
        </div>
        <Toggle label="Estampado Monogramma" hint="Dibuja el monograma sobre la ilustración (si no hay fotos)." checked={Boolean(color.monogram)} onChange={(checked) => setColor((entry) => { entry.monogram = checked || undefined; })} />
        <div className="st-inline">
          <button className="st-btn is-small" disabled={colorIndex === 0} onClick={() => { set((entry) => move(entry.colors, colorIndex, -1)); setActive(colorIndex - 1); }}>← Antes</button>
          <button className="st-btn is-small" disabled={colorIndex === product.colors.length - 1} onClick={() => { set((entry) => move(entry.colors, colorIndex, 1)); setActive(colorIndex + 1); }}>Después →</button>
          {product.colors.length > 1 && <button className="st-danger is-inline" onClick={() => { set((entry) => { entry.colors.splice(colorIndex, 1); }); setActive(Math.max(0, colorIndex - 1)); }}>Quitar este color</button>}
        </div>
        <div className="st-field">
          <span className="st-label">Añadir otro color</span>
          <div className="st-swatches">
            {PALETTE.filter((entry) => !usedNames.has(entry.name)).map((entry) => (
              <button key={entry.name} type="button" title={entry.name} aria-label={`Añadir ${entry.name}`} className={entry.monogram ? "is-mono" : ""} style={{ backgroundColor: entry.hex }}
                onClick={() => { set((item) => { item.colors.push({ ...entry }); }); setActive(product.colors.length); }} />
            ))}
            <button type="button" className="st-swatch-custom" onClick={() => { set((item) => { item.colors.push({ name: `Color ${item.colors.length + 1}`, hex: "#c9ab72" }); }); setActive(product.colors.length); }}>+ Otro</button>
          </div>
        </div>
        <div className="st-field">
          <span className="st-label">Ilustración (cuando no hay fotos)</span>
          <div className="st-arts">
            {ART_KINDS.map((kind) => (
              <button key={kind} type="button" title={ART_NAMES[kind]} aria-label={ART_NAMES[kind]} aria-pressed={product.art === kind} className={product.art === kind ? "is-on" : ""} onClick={() => set((entry) => { entry.art = kind; })}>
                <Art kind={kind} color={color} />
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Dónde aparece">
        <Chips label="Categoría" value={product.category} options={draft.categories.map((category): [string, string] => [category.slug, category.name])} onChange={(value) => set((entry) => { entry.category = value; })} />
        <Chips label="Colección" value={product.line} options={[["", "Ninguna"], ...draft.lines.map((line): [string, string] => [line.slug, line.name])]} onChange={(value) => set((entry) => { entry.line = value; })} />
        {product.line && <Toggle label="Mostrar también en su categoría" hint="Apagado: la pieza solo aparece en su colección." checked={Boolean(product.inCategory)} onChange={(checked) => set((entry) => { entry.inCategory = checked || undefined; })} />}
        <Chips label="Para" value={product.gender} options={GENDERS} onChange={(value) => set((entry) => { entry.gender = value; })} />
        <Toggle label="Pieza grande (2×2)" hint="Ocupa el espacio de cuatro en la cuadrícula de su categoría." checked={Boolean(product.big)} onChange={(checked) => set((entry) => { entry.big = checked || undefined; })} />
        <Toggle label="Etiqueta «Nuevo»" checked={Boolean(product.isNew)} onChange={(checked) => set((entry) => { entry.isNew = checked || undefined; })} />
      </Section>

      <Section title="Descripción">
        <Area label="Texto" rows={4} value={product.description} onChange={(value) => set((entry) => { entry.description = value; }, `desc-${index}`)} placeholder="Cuéntale al cliente qué hace especial esta pieza." />
        <Area label="Detalles" hint="Uno por línea: material, medidas…" value={product.details.join("\n")} onChange={(value) => set((entry) => { entry.details = value.split("\n"); }, `details-${index}`)} />
      </Section>

      <Section title="Tallas">
        <div className="st-sizes">
          {(product.sizes ?? []).map((size) => <span key={size} className="st-size">{size}<button onClick={() => set((entry) => { entry.sizes = entry.sizes?.filter((value) => value !== size); if (!entry.sizes?.length) delete entry.sizes; })} aria-label={`Quitar talla ${size}`}>×</button></span>)}
          {!product.sizes?.length && <span className="muted small">Sin tallas: talla única.</span>}
        </div>
        {product.sizes?.map((size) => (
          <Field key={size} label={`Precio de ${size}`} hint="Vacío: usa el precio general.">
            <input type="number" min={1} value={product.sizePrices?.[size] ?? ""} onChange={(event) => {
              const value = Math.round(Number(event.target.value));
              set((entry) => {
                const prices = { ...entry.sizePrices };
                if (value > 0) prices[size] = value; else delete prices[size];
                entry.sizePrices = prices;
              }, `size-price-${index}-${size}`);
            }} />
          </Field>
        ))}
        <form className="st-inline" onSubmit={(event) => { event.preventDefault(); addSizes(sizeInput.split(",")); setSizeInput(""); }}>
          <input className="st-size-input" value={sizeInput} placeholder="Añadir talla (p. ej. M o 42)" onChange={(event) => setSizeInput(event.target.value)} />
          <button className="st-btn is-small" disabled={!sizeInput.trim()}>Añadir</button>
        </form>
        <div className="st-presets">
          {SIZE_PRESETS.map(([name, values]) => <button key={name} className="st-link" onClick={() => set((entry) => { entry.sizes = [...values]; })}>{name}</button>)}
          {product.sizes?.length ? <button className="st-link" onClick={() => set((entry) => { delete entry.sizes; })}>Quitar todas</button> : null}
        </div>
      </Section>

      <details className="st-more">
        <summary>Más opciones</summary>
        <Field label="Dirección (URL)" hint={isNewPiece ? "Se genera sola a partir del nombre hasta que publiques." : "Las piezas publicadas conservan su dirección para no romper enlaces."}>
          <input value={`/producto/${id}`} readOnly />
        </Field>
        <div className="st-inline">
          <button className="st-btn is-small" onClick={() => commit((next) => shiftProduct(next, id, -1))}>↑ Antes en la cuadrícula</button>
          <button className="st-btn is-small" onClick={() => commit((next) => shiftProduct(next, id, 1))}>↓ Después</button>
          <button className="st-btn is-small" onClick={() => { let copy: string | null = null; commit((next) => { copy = duplicateProduct(next, id); }); window.setTimeout(() => { if (copy) select({ kind: "product", id: copy }, "preview"); }, 0); }}>Duplicar</button>
        </div>
      </details>
      <button className="st-danger" onClick={() => { if (window.confirm(`¿Eliminar «${product.name}»?`)) { const category = product.category; commit((next) => { next.products.splice(next.products.findIndex((item) => item.id === id), 1); }); select({ kind: "category", slug: category }, "preview"); } }}>Eliminar pieza</button>
    </div>
  );
}
