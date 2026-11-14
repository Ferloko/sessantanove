import { useRef, useState, type ReactNode } from "react";
import { uploadAll } from "./supabase";

export const Field = ({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) => (
  <label className={`st-field ${wide ? "is-wide" : ""}`}><span className="st-label">{label}</span>{children}{hint && <small>{hint}</small>}</label>
);

export function Text({ label, value, onChange, hint, placeholder, autoFocus, big }: { label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; placeholder?: string; autoFocus?: boolean; big?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      <input className={big ? "is-big" : ""} value={value} placeholder={placeholder} autoFocus={autoFocus}
        onFocus={(event) => { if (autoFocus) event.currentTarget.select(); }} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

export const Area = ({ label, value, onChange, hint, rows = 3, placeholder }: { label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; rows?: number; placeholder?: string }) => (
  <Field label={label} hint={hint}><textarea rows={rows} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></Field>
);

export function Price({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <Field label="Precio">
      <span className="st-price"><span>$</span>
        <input inputMode="numeric" value={value ? String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : ""} placeholder="0"
          onChange={(event) => onChange(Number(event.target.value.replace(/\D/g, "").slice(0, 7)) || 0)} />
      </span>
    </Field>
  );
}

/** Botones tipo «píldora» para elegir una opción. */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className="st-field">
      <span className="st-label">{label}</span>
      <div className="st-chips" role="radiogroup" aria-label={label}>
        {options.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={value === id} className={value === id ? "is-on" : ""} onClick={() => onChange(id)}>{name}</button>)}
      </div>
    </div>
  );
}

export const Toggle = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <label className="st-toggle">
    <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span className="st-switch" aria-hidden="true" />
    <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
  </label>
);

export const Section = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <section className="st-section"><header><h3>{title}</h3>{action}</header>{children}</section>
);

/**
 * Zona de fotos: arrastra archivos encima o pulsa para elegirlos. Con `multiple` admite hasta 8 fotos,
 * que se pueden reordenar (la primera es la principal) o quitar.
 */
export function ImageDrop({ images, onChange, multiple = false, hint, onError, label }: {
  images: string[]; onChange: (images: string[]) => void; multiple?: boolean; hint?: string; label: string; onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  const room = multiple ? 8 - images.length : 1;

  const take = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []).filter((file) => file.type.startsWith("image/")).slice(0, Math.max(room, 0));
    if (!files.length) return;
    setBusy(files.length);
    try {
      const urls = await uploadAll(files);
      onChange(multiple ? [...images, ...urls].slice(0, 8) : urls.slice(0, 1));
    } catch (problem) {
      onError(problem instanceof Error ? problem.message : "No se pudo subir la foto.");
    } finally {
      setBusy(0);
      if (input.current) input.current.value = "";
    }
  };
  const shift = (index: number, direction: -1 | 1) => {
    const next = [...images];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="st-field">
      <span className="st-label">{label}</span>
      <div className={`st-drop ${over ? "is-over" : ""} ${images.length ? "has-images" : ""}`}
        onDragOver={(event) => { if (Array.from(event.dataTransfer.types).includes("Files")) { event.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => { event.preventDefault(); setOver(false); void take(event.dataTransfer.files); }}>
        {images.map((url, index) => (
          <figure key={url} className="st-thumb">
            <img src={url} alt="" />
            {multiple && index === 0 && <figcaption>Principal</figcaption>}
            <div className="st-thumb-tools">
              {multiple && index > 0 && <button type="button" onClick={() => shift(index, -1)} aria-label="Mover antes">←</button>}
              {multiple && index < images.length - 1 && <button type="button" onClick={() => shift(index, 1)} aria-label="Mover después">→</button>}
              <button type="button" onClick={() => onChange(images.filter((_, at) => at !== index))} aria-label="Quitar foto">×</button>
            </div>
          </figure>
        ))}
        {room > 0 && (
          <button type="button" className="st-drop-add" disabled={busy > 0} onClick={() => input.current?.click()}>
            {busy ? <><span className="spinner" />Subiendo {busy > 1 ? `${busy} fotos` : "foto"}…</> : <><strong>{images.length ? "+ Añadir" : "Arrastra fotos aquí"}</strong><span>{images.length ? "" : "o pulsa para elegirlas"}</span></>}
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple={multiple} hidden onChange={(event) => void take(event.target.files)} />
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}
