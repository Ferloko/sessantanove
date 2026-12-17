import { createServer } from "vite";
import assert from "node:assert/strict";
import test from "node:test";

const server = await createServer({ configFile:false, optimizeDeps:{noDiscovery:true}, server:{ middlewareMode:true, hmr:false } });
const { confirm } = await server.ssrLoadModule("/server/ledger.ts");
const original = global.fetch;
Object.assign(process.env, {
  FLEECA_MODE:"1", FLEECA_API_KEY:"test", FLEECA_BASE_URL:"https://bank.invalid",
  DISCORD_WEBHOOK_URL:"https://discord.invalid", SUPABASE_URL:"https://db.invalid",
  SN_ORDERS_ENABLED:"1", SUPABASE_SERVICE_ROLE_KEY:"test"
});
const order = {paymentId:"abc", total:100, lines:[], customer:{name:"Test"}};
let amount=99, mode="live", notices=0, claimed=false, notified=false;
global.fetch = async (input, init) => {
  const url = new URL(input);
  if (url.host==="bank.invalid") return Response.json({status:"payment_successful",amount,mode});
  if (url.host==="discord.invalid") {
    notices++;
    return new Response(null,{status:notices===1 ? 503 : 204});
  }
  assert.equal(url.host,"db.invalid");
  const body=JSON.parse(init.body);
  if (body.notice_claimed_at) {
    assert.equal(url.searchParams.get("notified"),"eq.false");
    if (claimed || notified) return Response.json([]);
    claimed=true;
    return Response.json([{payment_id:"abc"}]);
  }
  if ("notified" in body) { notified=body.notified; claimed=false; }
  return new Response(null,{status:204});
};
try {
  await test("Importe incorrecto y sandbox en producción",async()=>{
    assert.equal((await confirm(order,true)).status,"failed");
    amount=100; mode="sandbox";
    assert.equal((await confirm(order,true)).status,"failed");
    assert.equal(notices,0);
  });
  await test("Discord 503 permite reintentar sin perder el pago",async()=>{
    mode="live";
    assert.equal((await confirm(order,true)).status,"paid");
    assert.equal(notices,1);
    assert.equal(claimed,false);
    assert.equal(notified,false);
  });
  await test("Dos consultas simultáneas y una repetida",async()=>{
    await Promise.all([confirm(order,true),confirm(order,true)]);
    await confirm(order,true);
    assert.equal(notified,true);
    assert.equal(notices,2);
  });
} finally { global.fetch=original; await server.close(); }
