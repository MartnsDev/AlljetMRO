import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import {
  action,
  admin,
  available,
  confirmed,
  create,
  foundation,
  isolated,
  login,
  row,
  tag,
} from "./helpers";
let f: Awaited<ReturnType<typeof foundation>>;
const origin = process.env.TEST_BASE_URL || "http://localhost:3100";
test.beforeAll(async ({ request }) => {
  isolated();
  f = await foundation(request);
});
test.beforeEach(async ({ page }) => {
  await login(page.request);
});
async function lot(request: APIRequestContext, location = f.location.id) {
  const code = "000-INV-" + tag();
  return create(request, "stock_lots", {
    catalog_id: f.catalog.id,
    code,
    location_id: location,
    condition: "pending",
    documentation: "pending",
  });
}
async function inventory(request: APIRequestContext, location = f.location.id) {
  return create(request, "physical_counts", {
    name: tag(),
    location_id: location,
  });
}
const count = (
  r: APIRequestContext,
  parent: string,
  lot: string,
  counted: number,
) => action(r, "inventory_count", { count_id: parent, lot_id: lot, counted });
async function prepare(page: Page) {
  const d = page.getByRole("dialog");
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Conferência física isolada");
  await d.getByRole("button", { name: "Revisar e confirmar" }).click();
  await d
    .locator('select[name="mechanic_id"]')
    .selectOption({ label: "César" });
  await d.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
}
async function confirmUI(page: Page, status = 200) {
  await prepare(page);
  const response = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/operations" &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirmar e registrar" })
    .click();
  const result = await response;
  expect(result.status(), await result.text()).toBe(status);
  if (status === 200) await expect(page.getByRole("dialog")).toBeHidden();
  return (await result.json()).data;
}
async function post(
  request: APIRequestContext,
  payload: Awaited<ReturnType<typeof confirmed>>,
) {
  return request.post("/api/operations", {
    headers: { origin },
    data: payload,
  });
}

test("inventory: UI creates the actual session, requires an explicit physical count and closes after reconciliation", async ({
  page,
}) => {
  const material = await lot(page.request);
  await available(page.request, material.id, 10);
  await page.goto("/records/physical_counts");
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  let d = page.getByRole("dialog");
  await d.getByRole("textbox", { name: "Nome", exact: true }).fill(tag());
  await d
    .getByRole("combobox", { name: "Localização", exact: true })
    .selectOption(f.location.id);
  const parent = await confirmUI(page);
  await expect(page).toHaveURL("/records/physical_counts/" + parent.id);
  const panel = page.getByRole("region", { name: "Conferência do inventário" });
  await expect(
    panel.getByRole("button", { name: "Encerrar inventário", exact: true }),
  ).toHaveCount(0);
  const candidate = panel.getByRole("article", {
    name: "Lote para contagem: " + material.code,
  });
  await candidate
    .getByRole("button", { name: "Registrar contagem", exact: true })
    .click();
  d = page.getByRole("dialog");
  await expect(
    d.getByRole("spinbutton", { name: "Quantidade encontrada", exact: true }),
  ).toHaveValue("");
  await d
    .getByRole("spinbutton", { name: "Quantidade encontrada", exact: true })
    .fill("8");
  const item = await confirmUI(page);
  expect((await row("stock_lots", material.id)).quantity).toBe(10);
  const counted = panel.getByRole("article", {
    name: "Contagem: " + material.code,
  });
  await counted
    .getByRole("button", { name: "Conciliar divergência", exact: true })
    .click();
  await confirmUI(page);
  expect((await row("stock_lots", material.id)).quantity).toBe(8);
  expect((await row("physical_count_items", item.id)).reconciled).toBe(true);
  await panel
    .getByRole("button", { name: "Encerrar inventário", exact: true })
    .click();
  await confirmUI(page);
  await expect(panel.getByRole("status")).toContainText("Inventário encerrado");
  await expect(
    panel.getByRole("button", { name: "Registrar contagem", exact: true }),
  ).toHaveCount(0);
  expect((await row("physical_counts", parent.id)).status).toBe("closed");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("inventory: same balance after two movements requires a recount and preserves old values", async ({
  page,
}) => {
  const material = await lot(page.request);
  await available(page.request, material.id, 10);
  const parent = await inventory(page.request);
  const item = await count(page.request, parent.id, material.id, 8);
  await page.goto("/records/physical_count_items/" + item.id);
  await action(page.request, "stock", {
    lot_id: material.id,
    kind: "discard",
    quantity: 1,
  });
  await action(page.request, "stock", {
    lot_id: material.id,
    kind: "receive",
    quantity: 1,
  });
  await page
    .getByRole("button", { name: "Conciliar divergência", exact: true })
    .click();
  await confirmUI(page, 409);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "O lote foi movimentado",
  );
  expect((await row("stock_lots", material.id)).quantity).toBe(10);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Conciliar divergência", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Registrar recontagem", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("spinbutton", { name: "Quantidade encontrada", exact: true })
    .fill("7.5");
  await confirmUI(page);
  await page
    .getByRole("button", { name: "Conciliar divergência", exact: true })
    .click();
  await confirmUI(page);
  expect((await row("stock_lots", material.id)).quantity).toBe(7.5);
  const audit = await admin()
    .from("audit_events")
    .select("before_data,after_data")
    .eq("entity_id", item.id);
  expect(audit.error).toBeNull();
  expect(
    audit.data?.some(
      (event) =>
        event.before_data?.counted === 8 && event.after_data?.counted === 7.5,
    ),
  ).toBe(true);
});

test("inventory: surplus remains pending and counts below reservations cannot consume reserved material", async ({
  page,
}) => {
  const material = await lot(page.request);
  await available(page.request, material.id, 10);
  const parent = await inventory(page.request);
  const item = await count(page.request, parent.id, material.id, 12);
  await action(page.request, "inventory_reconcile", { id: item.id });
  expect(await row("stock_lots", material.id)).toMatchObject({
    quantity: 12,
    condition: "pending",
    documentation: "pending",
  });
  await action(
    page.request,
    "stock",
    { lot_id: material.id, kind: "consume", quantity: 1 },
    409,
  );
  const reserved = await lot(page.request);
  await available(page.request, reserved.id, 10);
  await action(page.request, "stock", {
    lot_id: reserved.id,
    kind: "reserve",
    quantity: 3,
  });
  const missing = await count(page.request, parent.id, reserved.id, 2);
  await action(page.request, "inventory_reconcile", { id: missing.id }, 409);
  await page.goto("/records/physical_count_items/" + missing.id);
  await expect(
    page.getByRole("region", { name: "Revisão da contagem" }),
  ).toContainText("Quantidade encontrada menor que o saldo reservado");
  await expect(
    page.getByRole("button", { name: "Conciliar divergência", exact: true }),
  ).toHaveCount(0);
  expect(await row("stock_lots", reserved.id)).toMatchObject({
    quantity: 10,
    reserved: 3,
  });
});

test("inventory: reviewed item version prevents reconciling a later recount", async ({
  page,
}) => {
  const material = await lot(page.request);
  await available(page.request, material.id, 10);
  const parent = await inventory(page.request);
  const item = await count(page.request, parent.id, material.id, 8);
  await action(page.request, "inventory_recount", {
    id: item.id,
    version: 1,
    counted: 9,
  });
  await action(
    page.request,
    "inventory_reconcile",
    { id: item.id, version: 1 },
    409,
  );
  expect((await row("stock_lots", material.id)).quantity).toBe(10);
  expect(await row("physical_count_items", item.id)).toMatchObject({
    counted: 9,
    reconciled: false,
  });
});

test("inventory: wrong location, stale count version and closed session fail without adjustments", async ({
  page,
}) => {
  const material = await lot(page.request);
  const other = await lot(page.request, f.receiving.id);
  const parent = await inventory(page.request);
  await action(page.request, "inventory_close", { id: parent.id }, 409);
  await action(
    page.request,
    "inventory_count",
    { count_id: parent.id, lot_id: other.id, counted: 0 },
    409,
  );
  await action(page.request, "stock", {
    lot_id: material.id,
    kind: "receive",
    quantity: 1,
  });
  await action(
    page.request,
    "inventory_count",
    { count_id: parent.id, lot_id: material.id, lot_version: 1, counted: 0 },
    409,
  );
  const item = await count(page.request, parent.id, material.id, 0);
  await action(page.request, "inventory_reconcile", { id: item.id });
  await action(page.request, "inventory_close", { id: parent.id });
  await action(
    page.request,
    "inventory_count",
    { count_id: parent.id, lot_id: other.id, counted: 0 },
    409,
  );
  await action(
    page.request,
    "inventory_recount",
    { id: item.id, counted: 0 },
    409,
  );
  await action(page.request, "inventory_reconcile", { id: item.id }, 409);
  expect((await row("stock_lots", material.id)).quantity).toBe(0);
  expect((await row("stock_lots", other.id)).quantity).toBe(0);
});

test("inventory: closing and a new count serialize on the same session", async ({
  page,
}) => {
  const parent = await inventory(page.request),
    ready = await lot(page.request),
    fresh = await lot(page.request);
  const item = await count(page.request, parent.id, ready.id, 0);
  await action(page.request, "inventory_reconcile", { id: item.id });
  const close = await confirmed(page.request, {
    action: "inventory_close",
    data: { id: parent.id },
    reason: "Encerramento concorrente isolado",
  });
  const counting = await confirmed(page.request, {
    action: "inventory_count",
    data: {
      count_id: parent.id,
      lot_id: fresh.id,
      lot_version: fresh.version,
      counted: 0,
    },
    reason: "Contagem concorrente isolada",
  });
  const results = await Promise.all([
    post(page.request, close),
    post(page.request, counting),
  ]);
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const final = await row("physical_counts", parent.id);
  const pending = await admin()
    .from("physical_count_items")
    .select("id")
    .eq("count_id", parent.id)
    .eq("reconciled", false);
  expect(pending.error).toBeNull();
  if (final.status === "closed") expect(pending.data).toHaveLength(0);
  else expect(pending.data).toHaveLength(1);
});

test("inventory: retry after a lost reconciliation response adjusts the stock only once", async ({
  page,
}) => {
  const material = await lot(page.request);
  await available(page.request, material.id, 10);
  const parent = await inventory(page.request);
  const item = await count(page.request, parent.id, material.id, 8);
  await page.goto("/records/physical_count_items/" + item.id);
  let lost = false;
  await page.route("**/api/operations", async (route) => {
    if (
      !lost &&
      route.request().postDataJSON()?.command?.action === "inventory_reconcile"
    ) {
      lost = true;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  await page
    .getByRole("button", { name: "Conciliar divergência", exact: true })
    .click();
  await prepare(page);
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  await expect(d.getByRole("alert")).toContainText("A resposta não chegou");
  expect((await row("stock_lots", material.id)).quantity).toBe(8);
  const pending = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/operations",
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  expect((await pending).status()).toBe(200);
  await expect(d).toBeHidden();
  const changes = await admin()
    .from("stock_movements")
    .select("quantity")
    .eq("lot_id", material.id)
    .eq("kind", "count_adjustment");
  expect(changes.error).toBeNull();
  expect(changes.data).toEqual([{ quantity: -2 }]);
});

test("inventory: pagination reaches lots beyond the first page and malformed page values remain bounded", async ({
  page,
}) => {
  const location = await create(page.request, "locations", {
    name: tag(),
    code: tag(),
    kind: "workshop",
    active: true,
  });
  const parent = await inventory(page.request, location.id);
  const prefix = tag();
  let last;
  for (let index = 0; index < 26; index++)
    last = await create(page.request, "stock_lots", {
      catalog_id: f.catalog.id,
      code: prefix + "-" + String(index).padStart(2, "0"),
      location_id: location.id,
      condition: "pending",
      documentation: "pending",
    });
  await page.goto("/records/physical_counts/" + parent.id);
  const navigation = page.getByRole("navigation", {
    name: "Páginas dos lotes",
  });
  await navigation.getByRole("link", { name: "Próxima", exact: true }).click();
  await expect(
    page.getByRole("article", { name: "Lote para contagem: " + last!.code }),
  ).toBeVisible();
  await page.goto(
    "/records/physical_counts/" +
      parent.id +
      "?lots_page=-4&items_page=not-a-page",
  );
  await expect(
    page.getByRole("navigation", { name: "Páginas dos lotes" }),
  ).toContainText("Página 1 de 2");
});

test("inventory: empty sessions close explicitly and protect the location while open", async ({
  page,
}) => {
  const location = await create(page.request, "locations", {
    name: tag(),
    code: tag(),
    kind: "workshop",
    active: true,
  });
  const parent = await inventory(page.request, location.id);
  const archive = {
    action: "archive",
    entity: "locations",
    id: location.id,
    version: 1,
    reason: "Arquivamento isolado",
  };
  const before = await post(
    page.request,
    await confirmed(page.request, archive),
  );
  expect(before.status()).toBe(409);
  await page.goto("/records/physical_counts/" + parent.id);
  await page
    .getByRole("button", { name: "Encerrar sessão sem contagens", exact: true })
    .click();
  await confirmUI(page);
  const items = await admin()
    .from("physical_count_items")
    .select("id")
    .eq("count_id", parent.id);
  expect(items.error).toBeNull();
  expect(items.data).toEqual([]);
  expect((await row("physical_counts", parent.id)).status).toBe("closed");
  const after = await post(
    page.request,
    await confirmed(page.request, archive),
  );
  expect(after.status(), await after.text()).toBe(200);
});
