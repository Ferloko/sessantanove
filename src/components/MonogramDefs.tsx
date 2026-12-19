/** La misma repetición del Monogramma que se utiliza en los fondos de la tienda. */
export function MonogramDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <pattern id="sn-mono" width="46" height="46" patternUnits="userSpaceOnUse">
          <image href="/brand/monogramma.webp" width="46" height="46" />
        </pattern>
      </defs>
    </svg>
  );
}
