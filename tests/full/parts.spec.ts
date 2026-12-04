import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import {
  confirmed,
  create,
  foundation,
  isolated,
  login,
  operate,
  row,
  admin,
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
async function confirmUI(page: Page) {
  const d = page.getByRole("dialog");
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Validação isolada de peças");
  await d.getByRole("button", { name: "Revisar e confirmar" }).click();
  await d
    .locator('select[name="mechanic_id"]')
    .selectOption({ label: "César" });
  await d.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
  const pending = page.waitForResponse(
    (r) =>
      /\/api\/(operations|documents\/upload)$/.test(
        new URL(r.url()).pathname,
      ) && r.request().method() === "POST",
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  const r = await pending;
  expect(r.status(), await r.text()).toBe(200);
  await expect(d).toBeHidden();
  return (await r.json()).data;
}
const command = (entity: string, data: Record<string, unknown>) => ({
  action: "create",
  entity,
  data,
  reason: "Validação concorrente isolada",
});
async function race(
  request: APIRequestContext,
  commands: Record<string, unknown>[],
) {
  const payloads = await Promise.all(
    commands.map((c) => confirmed(request, c)),
  );
  const results = await Promise.all(
    payloads.map((data) =>
      request.post("/api/operations", { headers: { origin }, data }),
    ),
  );
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  return (await results.find((r) => r.status() === 200)!.json()).data;
}
const unit = (catalog_id: string, sn: string) => ({
  catalog_id,
  serial_number: sn,
  location_id: f.location.id,
  condition: "pending",
  documentation: "pending",
});

test("parts: concurrent normalized catalog and serial duplicates are rejected", async ({
  page,
}) => {
  const pn = tag();
  const catalog = await race(page.request, [
    command("part_catalog", {
      name: pn,
      part_number: pn,
      unit: "un",
      minimum_stock: 0,
    }),
    command("part_catalog", {
      name: pn,
      part_number: " " + pn.toLowerCase() + " ",
      manufacturer: null,
      unit: "un",
      minimum_stock: 0,
    }),
  ]);
  await race(page.request, [
    command("part_instances", unit(catalog.id, "0000-ABC")),
    command("part_instances", unit(catalog.id, " 0000-abc ")),
  ]);
  const different = await create(
    page.request,
    "part_instances",
    unit(catalog.id, "0-ABC"),
  );
  expect(different.serial_number).toBe("0-ABC");
});

test("parts: same PN and serial across manufacturers require explicit catalog choice", async ({
  page,
}) => {
  const pn = tag(),
    sn = "0000";
  const units = [];
  for (const manufacturer of ["Maker A", "Maker B"]) {
    const c = await create(page.request, "part_catalog", {
      name: pn,
      part_number: pn,
      manufacturer,
      unit: "un",
      minimum_stock: 0,
    });
    units.push(await create(page.request, "part_instances", unit(c.id, sn)));
  }
  await page.goto(
    "/records/part_instances?" +
      new URLSearchParams({ part_number: pn.toLowerCase(), serial_number: sn }),
  );
  const section = page.getByRole("region", { name: "Identificação da peça" });
  await expect(
    section.getByText("Identificação ambígua: confira as fichas"),
  ).toBeVisible();
  for (const u of units)
    await expect(
      section.locator(`a[href="/records/part_instances/${u.id}"]`),
    ).toBeVisible();
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("combobox", { name: "Item do catálogo", exact: true }),
  ).toHaveValue("");
});

test("parts: exact punctuation is preserved and oversized identifiers are never cut", async ({
  page,
}) => {
  const pn = "PN_%<tag>" + tag();
  await page.goto(
    "/records/part_catalog?" + new URLSearchParams({ part_number: pn }),
  );
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("textbox", { name: "Part Number", exact: true }),
  ).toHaveValue(pn);
  await page.goto(
    "/records/part_catalog?" +
      new URLSearchParams({ part_number: pn + "X".repeat(201) }),
  );
  await expect(
    page.getByRole("alert").filter({ hasText: "Identificação inválida" }),
  ).toContainText("Nenhum valor foi cortado ou associado");
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("textbox", { name: "Part Number", exact: true }),
  ).toHaveValue("");
  const fullPN = "P".repeat(200);
  await page.goto(
    "/records/part_catalog?" + new URLSearchParams({ part_number: fullPN }),
  );
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("textbox", { name: "Part Number", exact: true }),
  ).toHaveValue(fullPN);
  expect(
    (
      await dialog
        .getByRole("textbox", { name: "Descrição", exact: true })
        .inputValue()
    ).length,
  ).toBeLessThanOrEqual(200);
  await page.goto(
    "/records/part_instances?" +
      new URLSearchParams({
        part_number: fullPN,
        serial_number: "S".repeat(200),
      }),
  );
  await expect(
    page.getByRole("region", { name: "Identificação da peça" }),
  ).toContainText(fullPN);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("parts: catalog identity cannot change but descriptive editing remains available", async ({
  page,
}) => {
  const pn = tag();
  const c = await create(page.request, "part_catalog", {
    name: pn,
    part_number: pn,
    manufacturer: "Maker",
    unit: "un",
    minimum_stock: 0,
  });
  await operate(
    page.request,
    {
      action: "update",
      entity: "part_catalog",
      id: c.id,
      version: c.version,
      data: {
        name: pn,
        part_number: pn + "-CHANGED",
        manufacturer: "Maker",
        unit: "un",
        minimum_stock: 0,
      },
      reason: "Tentativa de mudar identidade",
    },
    409,
  );
  expect((await row("part_catalog", c.id)).part_number).toBe(pn);
  await page.goto("/records/part_catalog/" + c.id);
  await page
    .getByRole("button", { name: "Editar cadastro", exact: true })
    .click();
  const d = page.getByRole("dialog");
  await expect(
    d.getByRole("textbox", { name: "Part Number", exact: true }),
  ).toHaveCount(0);
  await expect(
    d.getByRole("textbox", { name: "Fabricante", exact: true }),
  ).toHaveCount(0);
  await d
    .getByRole("textbox", { name: "Descrição", exact: true })
    .fill("Descrição revisada");
  await confirmUI(page);
  expect((await row("part_catalog", c.id)).name).toBe("Descrição revisada");
});

test("parts: created unit opens its own record and document stays private pending verification", async ({
  page,
}) => {
  const sn = "0000-" + tag();
  await page.goto(
    "/records/part_instances?" +
      new URLSearchParams({
        part_number: f.catalog.part_number,
        serial_number: sn,
        catalog_id: f.catalog.id,
      }),
  );
  await page
    .getByRole("button", { name: "Novo cadastro", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Localização", exact: true })
    .selectOption(f.location.id);
  const u = await confirmUI(page);
  await expect(page).toHaveURL("/records/part_instances/" + u.id);
  await page
    .getByRole("button", {
      name: "Cadastrar documento desta peça",
      exact: true,
    })
    .click();
  const doc = await confirmUI(page);
  await page
    .getByRole("button", {
      name: "Confirmar vínculo do documento",
      exact: true,
    })
    .click();
  await confirmUI(page);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page
    .getByLabel("Nova versão (PDF, PNG ou JPEG; até 4 MB)")
    .setInputFiles({
      name: "document.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  await page
    .getByRole("button", { name: "Adicionar versão privada", exact: true })
    .click();
  await confirmUI(page);
  await expect(
    page.getByRole("status").filter({ hasText: "Arquivo enviado e salvo" }),
  ).toBeVisible();
  const version = await admin()
    .from("document_versions")
    .select("id,scan_status")
    .eq("document_id", doc.id)
    .single();
  expect(version.error).toBeNull();
  expect(version.data!.scan_status).toBe("pending");
  expect(
    (await page.request.get("/api/documents/" + version.data!.id)).status(),
  ).toBe(403);
  expect((await row("part_instances", u.id)).documentation).toBe("pending");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("parts: duplicate document links and reassignment are blocked; archival preserves the document", async ({
  page,
}) => {
  const u = await create(
    page.request,
    "part_instances",
    unit(f.catalog.id, tag()),
  );
  const other = await create(
    page.request,
    "part_instances",
    unit(f.catalog.id, tag()),
  );
  const doc = await create(page.request, "documents", {
    name: tag(),
    category: "internal",
  });
  const data = {
    document_id: doc.id,
    entity: "part_instances",
    entity_id: u.id,
  };
  const link = await race(page.request, [
    command("document_links", data),
    command("document_links", data),
  ]);
  await operate(
    page.request,
    {
      action: "update",
      entity: "document_links",
      id: link.id,
      version: link.version,
      data: { ...data, entity_id: other.id },
      reason: "Tentativa de reatribuir documento",
    },
    409,
  );
  await page.goto("/records/document_links/" + link.id);
  await expect(
    page.getByRole("link", { name: "Ver ficha vinculada" }),
  ).toHaveAttribute("href", "/records/part_instances/" + u.id);
  await page
    .getByRole("button", { name: "Arquivar vínculo", exact: true })
    .click();
  await confirmUI(page);
  expect((await row("document_links", link.id)).archived_at).toBeTruthy();
  expect((await row("documents", doc.id)).archived_at).toBeNull();
  const fresh = await create(page.request, "document_links", data);
  expect(fresh.id).not.toBe(link.id);
});
