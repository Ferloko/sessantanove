/**
 * Puente entre la tienda y el Atelier.
 *
 * El Atelier muestra la tienda real dentro de un <iframe> (`/?atelier`). En ese modo la tienda:
 *  - recibe el borrador en cada cambio y lo pinta como la versión final;
 *  - avisa al Atelier de qué elemento se ha pulsado (`data-edit`), de los «+ Añadir» (`data-add`),
 *    de las piezas arrastradas para reordenar y de las fotos que se sueltan encima;
 *  - resalta el elemento seleccionado.
 * Solo se aceptan mensajes del propio dominio y de la ventana padre.
 */
import type { Content } from "../../shared/catalog";
import { previewDraft } from "./content";

export const EMBEDDED = typeof window !== "undefined" && window.parent !== window && new URLSearchParams(window.location.search).has("atelier");

export type ToAtelier =
  | { type: "sn-ready" }
  | { type: "sn-location"; path: string }
  | { type: "sn-select"; target: string }
  | { type: "sn-add"; target: string }
  | { type: "sn-move"; id: string; before: string }
  | { type: "sn-files"; target: string; files: File[] }
  | { type: "sn-history"; action: "undo" | "redo" }
  | { type: "sn-rect"; target: string; rect: Box }
  | { type: "sn-escape" };

export interface Box { top: number; left: number; width: number; height: number }

export type ToStore =
  | { type: "sn-draft"; content: Content }
  | { type: "sn-goto"; path: string }
  | { type: "sn-select"; target: string | null; reveal?: boolean }
  | { type: "sn-mode"; editing: boolean };

const send = (message: ToAtelier) => window.parent.postMessage(message, window.location.origin);
export const reportLocation = (path: string) => { if (EMBEDDED) send({ type: "sn-location", path }); };

let editing = true;
let selected: string | null = null;

function paintSelection() {
  document.querySelectorAll(".is-selected").forEach((element) => {
    if (element.getAttribute("data-edit") !== selected) element.classList.remove("is-selected");
  });
  if (selected) document.querySelectorAll(`[data-edit="${CSS.escape(selected)}"]`).forEach((element) => element.classList.add("is-selected"));
}

/** Lleva el elemento seleccionado a la vista. Devuelve true si ha tenido que desplazarse. */
function reveal(): boolean {
  if (!selected) return false;
  const element = document.querySelector(`[data-edit="${CSS.escape(selected)}"]`);
  if (!element) return false;
  const box = element.getBoundingClientRect();
  if (box.top >= 70 && box.bottom <= window.innerHeight) return false;
  element.scrollIntoView({ block: "center", behavior: "smooth" });
  return true;
}

/** Envía al Atelier la posición en pantalla del elemento seleccionado, para colocar su ventana al lado. */
function sendRect(target = selected, element?: Element | null) {
  if (!target) return;
  const node = element ?? document.querySelector(`[data-edit="${CSS.escape(target)}"]`);
  if (!node) return;
  const box = node.getBoundingClientRect();
  send({ type: "sn-rect", target, rect: { top: box.top, left: box.left, width: box.width, height: box.height } });
}

/** Arranca el modo edición dentro del iframe. `navigate` cambia de página sin recargar. */
export function startBridge(navigate: (path: string) => void): () => void {
  if (!EMBEDDED) return () => undefined;
  document.documentElement.classList.add("is-editing", "is-embedded");

  const onMessage = (event: MessageEvent<ToStore>) => {
    if (event.origin !== window.location.origin || event.source !== window.parent) return;
    const message = event.data;
    if (message?.type === "sn-draft") previewDraft(message.content);
    else if (message?.type === "sn-goto") navigate(message.path);
    else if (message?.type === "sn-select") {
      selected = message.target;
      paintSelection();
      if (message.reveal) window.setTimeout(() => { const moved = reveal(); window.setTimeout(() => sendRect(), moved ? 750 : 0); }, 250);
      else sendRect();
    } else if (message?.type === "sn-mode") {
      editing = message.editing;
      document.documentElement.classList.toggle("is-editing", editing);
    }
  };

  // En modo edición, pulsar un elemento lo selecciona en el Atelier en lugar de navegar.
  const onClick = (event: MouseEvent) => {
    if (!editing) return;
    const target = event.target as HTMLElement;
    const add = target.closest<HTMLElement>("[data-add]");
    if (add) { event.preventDefault(); event.stopPropagation(); send({ type: "sn-add", target: add.dataset.add! }); return; }
    const editable = target.closest<HTMLElement>("[data-edit]");
    if (!editable) return;
    // Los controles propios de la pieza (colores, favorito, flechas) siguen funcionando.
    if (!target.closest(".cell-dots, .wish, .cell-arrow")) { event.preventDefault(); event.stopPropagation(); }
    send({ type: "sn-select", target: editable.dataset.edit! });
    sendRect(editable.dataset.edit!, editable);
  };

  // Arrastrar piezas para reordenar y soltar fotos encima de cualquier elemento editable.
  let dragging: string | null = null;
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
  const dropZone = (event: DragEvent) => (event.target as HTMLElement).closest<HTMLElement>("[data-edit]");
  const clearMarks = () => document.querySelectorAll(".is-drop-target").forEach((element) => element.classList.remove("is-drop-target"));
  const onDragStart = (event: DragEvent) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-edit^="product:"]');
    if (!editing || !cell) return;
    dragging = cell.dataset.edit!.slice(8);
    event.dataTransfer?.setData("text/plain", dragging);
    cell.classList.add("is-dragging");
  };
  const onDragOver = (event: DragEvent) => {
    if (!editing) return;
    const zone = dropZone(event);
    const accepts = zone && (hasFiles(event) || (dragging && zone.dataset.edit!.startsWith("product:") && zone.dataset.edit !== `product:${dragging}`));
    clearMarks();
    if (!accepts) return;
    event.preventDefault();
    zone.classList.add("is-drop-target");
  };
  const onDrop = (event: DragEvent) => {
    if (!editing) return;
    const zone = dropZone(event);
    clearMarks();
    if (!zone) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith("image/"));
    if (files.length) send({ type: "sn-files", target: zone.dataset.edit!, files });
    else if (dragging && zone.dataset.edit!.startsWith("product:")) send({ type: "sn-move", id: dragging, before: zone.dataset.edit!.slice(8) });
  };
  const onDragEnd = () => { dragging = null; clearMarks(); document.querySelectorAll(".is-dragging").forEach((element) => element.classList.remove("is-dragging")); };
  // Evita que soltar una foto fuera de un elemento abra la imagen en el iframe.
  const block = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };

  // Deshacer / rehacer funcionan aunque el foco esté en la vista previa.
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") { send({ type: "sn-escape" }); return; }
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z" || key === "y") { event.preventDefault(); send({ type: "sn-history", action: key === "y" || event.shiftKey ? "redo" : "undo" }); }
  };

  // Vuelve a marcar la selección cuando la página se repinta con el borrador.
  const observer = new MutationObserver(paintSelection);
  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener("message", onMessage);
  window.addEventListener("keydown", onKey);
  document.addEventListener("click", onClick, true);
  document.addEventListener("dragstart", onDragStart);
  document.addEventListener("dragover", onDragOver);
  document.addEventListener("drop", onDrop);
  document.addEventListener("dragend", onDragEnd);
  window.addEventListener("dragover", block);
  window.addEventListener("drop", block);
  send({ type: "sn-ready" });
  return () => {
    observer.disconnect();
    window.removeEventListener("message", onMessage);
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("dragstart", onDragStart);
    document.removeEventListener("dragover", onDragOver);
    document.removeEventListener("drop", onDrop);
    document.removeEventListener("dragend", onDragEnd);
    window.removeEventListener("dragover", block);
    window.removeEventListener("drop", block);
  };
}

/** Clave donde supabase-js guarda la sesión: si existe, este navegador ha entrado alguna vez al Atelier. */
export function hasAtelierSession(supabaseUrl: string): boolean {
  try {
    return Boolean(localStorage.getItem(`sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`));
  } catch {
    return false;
  }
}

export type { Content };
