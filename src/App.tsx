import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import { Footer, Header } from "./components/Chrome";
import { MonogramDefs } from "./components/MonogramDefs";
import { CartProvider } from "./lib/cart";
import { SUPABASE_URL } from "../shared/config";
import { loadPublishedContent, useContentVersion } from "./lib/content";
import { EMBEDDED, hasAtelierSession, reportLocation, startBridge } from "./lib/editBridge";
import { startMotion } from "./lib/motion";
import { Checkout, PaymentResult, SimulatedPayment } from "./pages/Pay";
import { Collection, Favorites, Home, ProductPage } from "./pages/Shop";

// El modo Creador se descarga solo cuando se entra en /atelier.
const Atelier = lazy(() => import("./pages/Atelier"));

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => { if (!window.location.hash) window.scrollTo(0, 0); }, [location]);
  return null;
}

export function NotFound() {
  if (EMBEDDED) return <main className="page page-center">
    <h1 className="display">Esta página no está visible</h1>
    <p>Revisa la pieza, su categoría y su colección en Contenido.</p>
    <Link href="/coleccion" className="btn btn-outline">Ver la colección</Link>
  </main>;
  return (
    <main className="page page-center">
      <span className="eyebrow">Error 404</span>
      <h1 className="display">Esta página no existe</h1>
      <Link href="/coleccion" className="btn btn-outline">Volver a la colección</Link>
    </main>
  );
}

/** Entrada de la casa: la marca aparece y se retira, una vez por visita. */
function Intro() {
  const [phase, setPhase] = useState<"on" | "out" | "off">(() => {
    if (EMBEDDED) return "off";
    try {
      if (sessionStorage.getItem("sn_intro")) return "off";
      sessionStorage.setItem("sn_intro", "1");
    } catch { return "off"; }
    document.documentElement.classList.add("has-intro");
    return "on";
  });
  useEffect(() => {
    if (phase === "off") return;
    const leave = window.setTimeout(() => setPhase("out"), 1300);
    const done = window.setTimeout(() => setPhase("off"), 2300);
    return () => { window.clearTimeout(leave); window.clearTimeout(done); };
  }, [phase]);
  if (phase === "off") return null;
  return (
    <div className={`intro ${phase === "out" ? "is-out" : ""}`} aria-hidden="true" onClick={() => setPhase("off")}>
      <span className="sn-mark" />
      <span className="intro-word">Sessanta Nove</span>
    </div>
  );
}

/** Acceso rápido al Atelier: solo aparece en el navegador donde ya se ha iniciado sesión como creador. */
function AtelierPill() {
  const [visible] = useState(() => !EMBEDDED && hasAtelierSession(SUPABASE_URL));
  return visible ? <Link href="/atelier" className="atelier-pill">Editar en el Atelier</Link> : null;
}

export default function App() {
  const version = useContentVersion();
  const [location, navigate] = useLocation();
  // Esperamos la publicación actual para no mostrar fugazmente piezas que se acaban de ocultar.
  const [ready, setReady] = useState(EMBEDDED);
  useEffect(() => {
    if (!EMBEDDED) void loadPublishedContent().finally(() => setReady(true));
  }, []);
  useEffect(() => startBridge(navigate), [navigate]);
  useEffect(() => startMotion(), []);
  useEffect(() => { reportLocation(location); }, [location]);

  if (location.startsWith("/atelier")) {
    return <><MonogramDefs /><Suspense fallback={<main className="page page-center"><span className="spinner" /></main>}><Atelier /></Suspense></>;
  }

  if (!ready) return <><Intro /><main className="page page-center"><span className="spinner" /></main></>;

  return (
    <>
      <Intro />
      <CartProvider>
        <ScrollToTop />
        <MonogramDefs />
        <a className="skip-link" href="#contenido">Saltar al contenido</a>
        <Header />
        <div id="contenido" key={EMBEDDED ? "atelier" : version}>
          <div className="page-fade" key={location}>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/coleccion">{() => <Collection key="todo" />}</Route>
            <Route path="/coleccion/:slug">{(params) => <Collection key={params.slug} category={params.slug} />}</Route>
            <Route path="/linea/:slug/:gender?">{(params) => <Collection key={`${params.slug}-${params.gender}`} line={params.slug} gender={params.gender} />}</Route>
            <Route path="/mujer">{() => <Collection key="mujer" gender="mujer" />}</Route>
            <Route path="/hombre">{() => <Collection key="hombre" gender="hombre" />}</Route>
            <Route path="/producto/:id">{(params) => <ProductPage id={params.id} key={params.id} />}</Route>
            <Route path="/favoritos" component={Favorites} />
            <Route path="/checkout" component={Checkout} />
            <Route path="/pago/resultado" component={PaymentResult} />
            <Route path="/pago/simulado" component={SimulatedPayment} />
            <Route component={NotFound} />
          </Switch>
          </div>
        </div>
        <Footer />
        <AtelierPill />
      </CartProvider>
    </>
  );
}
