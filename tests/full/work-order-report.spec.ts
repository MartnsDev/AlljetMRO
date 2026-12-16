import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { randomUUID } from "node:crypto";
import { admin, create, isolated, login, row, tag } from "./helpers";

test.beforeEach(() => isolated());
test("rejects anonymous exports and invalid identifiers and pages", async ({
  request,
}) => {
  const url = "/api/work-orders/" + randomUUID() + "/report";
  expect((await request.get(url)).status()).toBe(401);
  await login(request);
  expect((await request.get("/api/work-orders/invalid/report")).status()).toBe(
    400,
  );
  expect((await request.get(url + "?page=0")).status()).toBe(400);
  expect((await request.get(url + "?page=1&page=2")).status()).toBe(400);
  expect((await request.get(url)).status()).toBe(404);
});
test("downloads the individual OS through its form without changing the order", async ({
  page,
}) => {
  await login(page.request);
  const order = await create(page.request, "work_orders", {
    name: tag(),
    description: "Inspeção completa de teste",
    priority: "normal",
  });
  const before = await row("work_orders", order.id);
  const inserted = await admin()
    .from("maintenance_tasks")
    .insert(
      Array.from({ length: 26 }, (_, index) => ({
        name: "Tarefa TESTE " + index,
        work_order_id: order.id,
        description: "P/N 000001234 | Série 000005678",
      })),
    );
  expect(inserted.error).toBeNull();
  await page.goto("/records/work_orders/" + order.id);
  const field = page.getByLabel(
    "Página do relatório (até 25 registros por seção)",
  );
  await expect(field).toBeVisible();
  await field.fill("2");
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Baixar relatório da OS (PDF)" })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(
    "alljet-mro-os-" + before.number + "-p2.pdf",
  );
  expect(await download.failure()).toBeNull();
  const response = await page.request.get(
    "/api/work-orders/" + order.id + "/report?page=2",
  );
  expect(response.status(), await response.text()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const pdf = await PDFDocument.load(await response.body());
  expect(pdf.getTitle()).toContain(String(before.number));
  expect(pdf.getPageCount()).toBeGreaterThan(0);
  expect(await row("work_orders", order.id)).toEqual(before);
  const audited = await admin()
    .from("audit_events")
    .select("id")
    .eq("entity_id", order.id)
    .eq("action", "export");
  expect(audited.error).toBeNull();
  expect(audited.data!.length).toBeGreaterThanOrEqual(2);
});
