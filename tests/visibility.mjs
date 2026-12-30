import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false } });
const catalog = await server.ssrLoadModule("/shared/catalog.ts");
const { priceOrder, syncCatalog } = await server.ssrLoadModule("/server/orders.ts");
const { normalizeContent, storefront, applyContent, getProduct, skuOf } = catalog;
const example = () => normalizeContent({
  hero: { title: "Avance de mayo", href: "/linea/mayo", banner: { image: "/viaje.webp" } },
  lines: [{ name: "Mayo", slug: "mayo", image: "/mayo.webp" }],
  categories: [{ name: "Bolsos", slug: "bolsos", banner: { image: "/bolsos.webp" }, editorials: [
    { title: "Adelanto", hidden: true }, { title: "Piel" },
  ] }],
  products: ["uno", "dos", "tres"].map((id, i) => ({
    id, name: id, price: 100, category: "bolsos", line: i < 2 ? "mayo" : "", inCategory: true,
    colors: [{ name: "Nero", hex: "#000000", images: [`/${id}.webp`] }],
  })),
});

try {
  await test("Ocultar una colección retira sus enlaces, fotos y piezas sin alterar el original", () => {
    const full = example();
    full.lines[0].hidden = true;
    full.products[1].hidden = true;
    const snapshot = structuredClone(full);
    const publicData = storefront(full);
    assert.deepEqual(full, snapshot);
    assert.deepEqual(publicData.products.map(p => p.id), ["tres"]);
    assert.doesNotMatch(JSON.stringify(publicData), /mayo|uno.webp|dos.webp|Adelanto/);
    assert.equal(publicData.hero.hidden, true);
    assert.equal(publicData.hero.banner.image, "/viaje.webp");
    assert.equal(applyContent(JSON.parse(JSON.stringify(publicData))), true);
    assert.equal(skuOf(getProduct("tres")), "SN0A03");
    assert.throws(() => priceOrder([{ id: "uno", color: "Nero", qty: 1 }]), /no está disponible/);
    full.lines[0].hidden = false;
    assert.equal(applyContent(full), true);
    assert.equal(getProduct("dos"), undefined);
    assert.deepEqual(getProduct("uno").colors[0].images, ["/uno.webp"]);
    assert.equal(skuOf(getProduct("tres")), "SN0A03");
    assert.equal(priceOrder([{ id: "uno", color: "Nero", qty: 1 }]).total, 100);
  });
  await test("Una categoría vacía o un banner oculto se pueden volver a mostrar", () => {
    const full = example();
    full.categories[0].hidden = true;
    assert.ok(applyContent(storefront(full)));
    assert.equal(catalog.products.length, 0);
    assert.equal(catalog.categories.length, 0);
    full.categories[0].hidden = false;
    full.categories[0].banner.hidden = true;
    assert.ok(applyContent(full));
    assert.equal(catalog.products.length, 3);
    assert.equal(catalog.categories[0].banner, undefined);
    assert.equal(catalog.categories[0].editorials[0].title, "Piel");
    assert.equal(full.categories[0].banner.image, "/bolsos.webp");
  });
  await test("El cobro vuelve a consultar la disponibilidad y se detiene si falla la lectura", async (t) => {
    const full = example();
    const request = t.mock.method(global, "fetch", async () => Response.json([{ data: storefront(full) }]));
    await syncCatalog();
    assert.ok(getProduct("uno"));
    full.lines[0].hidden = true;
    await syncCatalog();
    assert.equal(getProduct("uno"), undefined);
    request.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    await assert.rejects(syncCatalog(), /disponibilidad/);
  });
} finally {
  await server.close();
}
