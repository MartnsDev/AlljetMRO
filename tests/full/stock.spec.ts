import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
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
const lotData = (code: string, location = f.location.id) => ({
  catalog_id: f.catalog.id,
  code,
  location_id: location,
  condition: "pending",
  documentation: "pending",
});
const newLot = (r: APIRequestContext) =>
  create(r, "stock_lots", lotData(tag()));
const cmd = (lot_id: string, kind: string, quantity: number, other = {}) => ({
  action: "stock",
  data: { lot_id, kind, quantity, ...other },
  reason: "Validação isolada de estoque",
});
async function post(
  r: APIRequestContext,
  data: Awaited<ReturnType<typeof confirmed>>,
) {
  return r.post("/api/operations", { headers: { origin }, data });
}
async function prepare(page: Page) {
  const d = page.getByRole("dialog");
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Validação isolada de estoque");
  await d.getByRole("button", { name: "Revisar e confirmar" }).click();
  await d
    .locator('select[name="mechanic_id"]')
    .selectOption({ label: "César" });
  await d.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
}
async function confirmUI(page: Page, status = 200) {
  await prepare(page);
  const summary = page.getByRole("dialog").locator(".confirmation-summary");
  await expect(summary).not.toContainText("lot_id");
  if ((await summary.textContent())?.includes("Transferir material"))
    await expect(summary).toContainText(f.receiving.name);
  const pending = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/operations" &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirmar e registrar" })
    .click();
  const result = await pending;
  expect(result.status(), await result.text()).toBe(status);
  if (status === 200) await expect(page.getByRole("dialog")).toBeHidden();
  return (await result.json()).data;
}
async function open(page: Page, name: string, quantity?: string) {
  await page.getByRole("button", { name, exact: true }).click();
  if (quantity !== undefined)
    await page
      .getByRole("dialog")
      .getByRole("spinbutton", { name: "Quantidade", exact: true })
      .fill(quantity);
}
async function verifyUI(page: Page) {
  await open(page, "Conferir condição / documentação");
  const d = page.getByRole("dialog");
  await d
    .getByRole("combobox", { name: "Condição registrada", exact: true })
    .selectOption("serviceable");
  await d
    .getByRole("combobox", { name: "Documentação", exact: true })
    .selectOption("complete");
  await confirmUI(page);
  await expect(
    page.getByRole("button", { name: "Consumir saldo livre", exact: true }),
  ).toBeVisible();
}

test("stock: rejects invalid quantities and forged unrelated reservations without changing balance", async ({
  page,
}) => {
  const lot = await newLot(page.request);
  for (const quantity of [0, -1, 1e12 + 1, "NaN", null]) {
    const response = await page.request.post("/api/operations", {
      headers: { origin },
      data: {
        command: cmd(lot.id, "receive", quantity as number),
        operation_id: randomUUID(),
        confirmation_id: randomUUID(),
      },
    });
    expect(response.status(), await response.text()).toBe(400);
  }
  const response = await page.request.post("/api/operations", {
    headers: { origin },
    data: {
      command: cmd(lot.id, "receive", 1, { reservation_id: randomUUID() }),
      operation_id: randomUUID(),
      confirmation_id: randomUUID(),
    },
  });
  expect(response.status()).toBe(400);
  expect(await row("stock_lots", lot.id)).toMatchObject({
    quantity: 0,
    reserved: 0,
    version: 1,
  });
});

test("stock: transfer refuses different supplier and preserves both lots and operation audit", async ({
  page,
}) => {
  const source = await newLot(page.request);
  await available(page.request, source.id, 10);
  const destination = await create(page.request, "stock_lots", {
    ...lotData(source.code, f.receiving.id),
    supplier_id: f.org.id,
  });
  await action(page.request, "stock", {
    lot_id: destination.id,
    kind: "verify",
    quantity: 1,
    condition: "serviceable",
    documentation: "complete",
  });
  const before = await row("stock_lots", source.id),
    other = await row("stock_lots", destination.id);
  const payload = await confirmed(
    page.request,
    cmd(source.id, "transfer", 2, { destination_id: f.receiving.id }),
  );
  expect((await post(page.request, payload)).status()).toBe(409);
  expect(await row("stock_lots", source.id)).toMatchObject({
    quantity: before.quantity,
    version: before.version,
  });
  expect(await row("stock_lots", destination.id)).toMatchObject({
    quantity: other.quantity,
    version: other.version,
  });
  const movements = await admin()
    .from("stock_movements")
    .select("id")
    .eq("operation_id", payload.operation_id);
  expect(movements.error).toBeNull();
  expect(movements.data).toEqual([]);
});

test("stock: opposite concurrent transfers conserve stock and replay changes neither endpoint", async ({
  page,
}) => {
  const source = await newLot(page.request);
  const destination = await create(
    page.request,
    "stock_lots",
    lotData(source.code, f.receiving.id),
  );
  await available(page.request, source.id, 10);
  await available(page.request, destination.id, 10);
  const a = await confirmed(
    page.request,
    cmd(source.id, "transfer", 2, { destination_id: f.receiving.id }),
  );
  const b = await confirmed(
    page.request,
    cmd(destination.id, "transfer", 3, { destination_id: f.location.id }),
  );
  const responses = await Promise.all([
    post(page.request, a),
    post(page.request, b),
  ]);
  for (const response of responses)
    expect(response.status(), await response.text()).toBe(200);
  expect((await row("stock_lots", source.id)).quantity).toBe(11);
  expect((await row("stock_lots", destination.id)).quantity).toBe(9);
  expect((await post(page.request, a)).status()).toBe(200);
  expect((await row("stock_lots", source.id)).quantity).toBe(11);
  const ledger = await admin()
    .from("stock_movements")
    .select("lot_id,kind,reservation_id")
    .eq("operation_id", a.operation_id);
  expect(ledger.data).toEqual(
    expect.arrayContaining([
      { lot_id: source.id, kind: "transfer", reservation_id: null },
      { lot_id: destination.id, kind: "transfer_in", reservation_id: null },
    ]),
  );
  expect(ledger.data).toHaveLength(2);
});

test("stock: simultaneous reservations cannot overspend or settle the same reservation twice", async ({
  page,
}) => {
  const lot = await newLot(page.request);
  await available(page.request, lot.id, 8);
  const payloads = await Promise.all([
    confirmed(page.request, cmd(lot.id, "reserve", 5)),
    confirmed(page.request, cmd(lot.id, "reserve", 5)),
  ]);
  const responses = await Promise.all(
    payloads.map((p) => post(page.request, p)),
  );
  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
  const reservation = (await responses.find((r) => r.status() === 200)!.json())
    .data.reservation_id;
  expect(await row("stock_lots", lot.id)).toMatchObject({
    quantity: 8,
    reserved: 5,
  });
  const settlements = await Promise.all([
    confirmed(
      page.request,
      cmd(lot.id, "release", 5, { reservation_id: reservation }),
    ),
    confirmed(
      page.request,
      cmd(lot.id, "consume_reserved", 5, { reservation_id: reservation }),
    ),
  ]);
  const results = await Promise.all(
    settlements.map((p) => post(page.request, p)),
  );
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const final = await row("stock_lots", lot.id);
  expect(final.reserved).toBe(0);
  expect([3, 8]).toContain(final.quantity);
  await action(
    page.request,
    "stock",
    {
      lot_id: f.lot.id,
      kind: "release",
      quantity: 5,
      reservation_id: reservation,
    },
    409,
  );
});

test("stock: receipt, scoped reserve, blocked release, consumption and transfer work in the interface", async ({
  page,
}) => {
  test.setTimeout(180000);
  const lot = await newLot(page.request);
  await page.goto("/records/stock_lots/" + lot.id);
  await open(page, "Registrar entrada", "10.5");
  await confirmUI(page);
  await expect(
    page.getByRole("button", { name: "Consumir saldo livre", exact: true }),
  ).toHaveCount(0);
  await verifyUI(page);
  await open(page, "Reservar material", "3");
  await confirmUI(page);
  await open(page, "Registrar entrada", "1");
  await confirmUI(page);
  await expect(
    page.getByRole("button", { name: "Consumir esta reserva", exact: true }),
  ).toHaveCount(0);
  await open(page, "Liberar esta reserva");
  await expect(page.getByRole("dialog").getByRole("spinbutton")).toHaveCount(0);
  await confirmUI(page);
  expect(await row("stock_lots", lot.id)).toMatchObject({
    quantity: 11.5,
    reserved: 0,
  });
  await verifyUI(page);
  await open(page, "Reservar material", "2");
  await confirmUI(page);
  await open(page, "Consumir esta reserva");
  await confirmUI(page);
  expect(await row("stock_lots", lot.id)).toMatchObject({
    quantity: 9.5,
    reserved: 0,
  });
  const inactive = await create(page.request, "locations", {
    name: tag(),
    code: tag(),
    kind: "other",
    active: false,
  });
  await open(page, "Transferir material", "2");
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Local de destino", exact: true })
    .selectOption(f.receiving.id);
  await expect(
    page
      .getByRole("dialog")
      .getByRole("option", { name: inactive.name, exact: true }),
  ).toHaveCount(0);
  const transfer = await confirmUI(page);
  await expect(
    page.getByRole("link", { name: "Ver lote no destino da transferência" }),
  ).toHaveAttribute(
    "href",
    "/records/stock_lots/" + transfer.destination_lot_id,
  );
  expect((await row("stock_lots", lot.id)).quantity).toBe(7.5);
  await page
    .getByRole("link", { name: "Ver lote no destino da transferência" })
    .click();
  await expect(
    page.getByText("Recebimento de transferência", { exact: true }),
  ).toBeVisible();
  expect((await row("stock_lots", transfer.destination_lot_id)).quantity).toBe(
    2,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("stock: only reservations belonging to the displayed lot offer actions", async ({
  page,
}) => {
  const first = await newLot(page.request),
    other = await newLot(page.request);
  await available(page.request, first.id, 4);
  await available(page.request, other.id, 4);
  const reservation = await action(page.request, "stock", {
    lot_id: other.id,
    kind: "reserve",
    quantity: 2,
  });
  await page.goto("/records/stock_lots/" + first.id);
  await expect(
    page.getByRole("button", { name: "Liberar esta reserva", exact: true }),
  ).toHaveCount(0);
  await action(
    page.request,
    "stock",
    {
      lot_id: first.id,
      kind: "release",
      quantity: 2,
      reservation_id: reservation.reservation_id,
    },
    409,
  );
  expect((await row("stock_lots", other.id)).reserved).toBe(2);
});

test("stock: stale verification cannot approve a later receipt from another operator", async ({
  page,
}) => {
  const lot = await newLot(page.request);
  await available(page.request, lot.id, 10);
  await page.goto("/records/stock_lots/" + lot.id);
  await open(page, "Conferir condição / documentação");
  await action(page.request, "stock", {
    lot_id: lot.id,
    kind: "receive",
    quantity: 1,
  });
  await confirmUI(page, 409);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "O lote mudou",
  );
  expect(await row("stock_lots", lot.id)).toMatchObject({
    quantity: 11,
    condition: "pending",
    documentation: "pending",
  });
});

test("stock: retry after a lost committed response consumes only once", async ({
  page,
}) => {
  const lot = await newLot(page.request);
  await available(page.request, lot.id, 10);
  await page.goto("/records/stock_lots/" + lot.id);
  let lost = false;
  await page.route("**/api/operations", async (route) => {
    if (
      !lost &&
      route.request().postDataJSON()?.command?.data?.kind === "consume"
    ) {
      lost = true;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort("failed");
    } else await route.continue();
  });
  await open(page, "Consumir saldo livre", "2");
  await prepare(page);
  const d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  await expect(d.getByRole("alert")).toContainText("A resposta não chegou");
  expect((await row("stock_lots", lot.id)).quantity).toBe(8);
  const pending = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/operations",
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  expect((await pending).status()).toBe(200);
  await expect(d).toBeHidden();
  expect((await row("stock_lots", lot.id)).quantity).toBe(8);
  const movements = await admin()
    .from("stock_movements")
    .select("id")
    .eq("lot_id", lot.id)
    .eq("kind", "consume");
  expect(movements.data).toHaveLength(1);
});

test("stock: expired stock is visibly blocked and server rejects use", async ({
  page,
}) => {
  const lot = await create(page.request, "stock_lots", {
    ...lotData(tag()),
    expires_at: "2000-01-01",
  });
  await available(page.request, lot.id, 4);
  await page.goto("/records/stock_lots/" + lot.id);
  await expect(
    page.getByRole("list", { name: "Bloqueios do material" }),
  ).toContainText("Validade vencida");
  await expect(
    page.getByRole("button", { name: "Consumir saldo livre", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Transferir material", exact: true }),
  ).toHaveCount(0);
  await action(
    page.request,
    "stock",
    { lot_id: lot.id, kind: "consume", quantity: 1 },
    409,
  );
  expect((await row("stock_lots", lot.id)).quantity).toBe(4);
});

test("stock: archived catalog and inactive empty locations cannot accept new stock", async ({
  page,
}) => {
  const catalog = await create(page.request, "part_catalog", {
    name: tag(),
    part_number: tag(),
    unit: "un",
    minimum_stock: 0,
  });
  const lot = await create(page.request, "stock_lots", {
    ...lotData(tag()),
    catalog_id: catalog.id,
  });
  await available(page.request, lot.id, 5);
  await actionArchive(
    page.request,
    "part_catalog",
    catalog.id,
    catalog.version,
  );
  await action(
    page.request,
    "stock",
    { lot_id: lot.id, kind: "receive", quantity: 1 },
    409,
  );
  await page.goto("/records/stock_lots?q=" + encodeURIComponent(lot.code));
  const headings = await page.locator("thead th").allTextContents();
  const column = headings.findIndex((text) => text.startsWith("Disponível"));
  expect(column).toBeGreaterThanOrEqual(0);
  await expect(
    page
      .locator("tbody tr")
      .filter({ hasText: lot.code })
      .locator("td")
      .nth(column),
  ).toHaveText("0");
  const location = await create(page.request, "locations", {
    name: tag(),
    code: tag(),
    kind: "workshop",
    active: true,
  });
  const empty = await create(
    page.request,
    "stock_lots",
    lotData(tag(), location.id),
  );
  await actionArchive(page.request, "locations", location.id, location.version);
  await page.goto("/records/stock_lots/" + empty.id);
  await expect(
    page.getByRole("button", { name: "Registrar entrada", exact: true }),
  ).toHaveCount(0);
  await action(
    page.request,
    "stock",
    { lot_id: empty.id, kind: "receive", quantity: 1 },
    409,
  );
  expect((await row("stock_lots", empty.id)).quantity).toBe(0);
});
async function actionArchive(
  request: APIRequestContext,
  entity: string,
  id: string,
  version: number,
) {
  const payload = await confirmed(request, {
    action: "archive",
    entity,
    id,
    version,
    reason: "Arquivamento isolado de referência",
  });
  const response = await post(request, payload);
  expect(response.status(), await response.text()).toBe(200);
}
