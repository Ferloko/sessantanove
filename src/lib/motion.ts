/**
 * Animaciones de la tienda:
 *  - `data-reveal`: el elemento aparece suavemente al entrar en pantalla (con `--d` para escalonar).
 *  - `data-parallax`: el fondo se desplaza más despacio que la página (portadas).
 * Con «reducir movimiento» en el sistema se usan fundidos suaves y no hay parallax.
 */
export function startMotion(): () => void {
  // Con «reducir movimiento» se mantienen los fundidos (CSS) pero no el parallax.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (!("IntersectionObserver" in window)) {
    document.documentElement.classList.add("no-motion");
    return () => undefined;
  }

  const watched = new WeakSet<Element>();
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      // Atributo (no clase) para que React no lo borre al repintar el elemento.
      entry.target.setAttribute("data-shown", "");
      reveal.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.06 });

  const scan = () => {
    document.querySelectorAll("[data-reveal]:not([data-shown])").forEach((element) => {
      if (watched.has(element)) return;
      watched.add(element);
      reveal.observe(element);
    });
  };
  scan();
  const mutations = new MutationObserver(scan);
  mutations.observe(document.body, { childList: true, subtree: true });

  let frame = 0;
  const parallax = () => {
    if (reduced.matches) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const height = window.innerHeight;
      document.querySelectorAll<HTMLElement>("[data-parallax]").forEach((element) => {
        const box = element.parentElement!.getBoundingClientRect();
        if (box.bottom < 0 || box.top > height) return;
        const progress = 1 - 2 * (box.top + box.height) / (height + box.height);
        const shift = element.dataset.parallax === "banner" ? progress * box.height * 0.11 : -box.top * 0.22;
        element.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      });
    });
  };
  parallax();
  window.addEventListener("scroll", parallax, { passive: true });
  window.addEventListener("resize", parallax);

  return () => {
    reveal.disconnect();
    mutations.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", parallax);
    window.removeEventListener("resize", parallax);
  };
}
