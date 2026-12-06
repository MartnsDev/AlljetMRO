import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import sharp from "sharp";
import { randomUUID, createHash } from "node:crypto";
import {
  foundation,
  isolated,
  login,
  create,
  action,
  row,
  admin,
  confirmed,
  tag,
} from "./helpers";
import { dayKeySP } from "../../src/lib/utils";
let f: Awaited<ReturnType<typeof foundation>>;
const origin = process.env.TEST_BASE_URL || "http://localhost:3100";
test.beforeAll(async ({ request }) => {
  isolated();
  f = await foundation(request);
});
test.beforeEach(async ({ page }) => {
  await login(page.request);
});
async function unit(request: APIRequestContext) {
  return create(request, "part_instances", {
    catalog_id: f.catalog.id,
    serial_number: tag(),
    location_id: f.location.id,
    condition: "serviceable",
    documentation: "complete",
  });
}
async function base(id: string) {
  const u = await row("part_instances", id);
  return { part_id: id, version: u.version };
}
async function install(
  request: APIRequestContext,
  id: string,
  position = tag(),
) {
  await action(request, "component_install", {
    ...(await base(id)),
    aircraft_id: f.aircraft.id,
    position,
    installed_at: dayKeySP(),
  });
  const { data, error } = await admin()
    .from("component_installations")
    .select("*")
    .eq("part_id", id)
    .is("closed_at", null)
    .single();
  expect(error).toBeNull();
  return data!;
}
async function confirmUI(page: Page) {
  const d = page.getByRole("dialog");
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Rastreabilidade de componentes TESTE");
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
async function photo(
  request: APIRequestContext,
  id: string,
  episode: string | null,
  caption = "Plaqueta original",
) {
  const bytes = await sharp({
    create: { width: 80, height: 40, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const command = {
    action: "component_photo",
    data: {
      ...(await base(id)),
      installation_id: episode,
      document_id: randomUUID(),
      caption,
      kind: "plate",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      mime_type: "image/png",
      size_bytes: bytes.length,
    },
    reason: "Registro fotográfico TESTE",
  };
  const payload = await confirmed(request, command);
  const send = () =>
    request.post("/api/documents/upload", {
      headers: { origin },
      multipart: {
        payload: JSON.stringify(payload),
        file: { name: "photo.png", mimeType: "image/png", buffer: bytes },
      },
    });
  const r = await send();
  expect(r.status(), await r.text()).toBe(200);
  const saved = await admin()
    .from("component_photos")
    .select("*,document_versions(*)")
    .eq("part_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  expect(saved.error).toBeNull();
  return { saved: saved.data!, send };
}
async function clean(version: { id: string; sha256: string }) {
  const r = await admin().rpc("record_document_scan", {
    p_version: version.id,
    p_sha: version.sha256,
    p_clean: true,
  });
  expect(r.error).toBeNull();
}

test("components: new serial opens individual record with optional metadata and installation", async ({
  page,
}) => {
  await page.goto("/components/new");
  await page.getByRole("button", { name: "Novo cadastro" }).click();
  const d = page.getByRole("dialog");
  await d.locator('select[name="catalog_id"]').selectOption(f.catalog.id);
  await d.locator('input[name="serial_number"]').fill(tag());
  await d.locator('select[name="location_id"]').selectOption(f.location.id);
  await d.locator('select[name="condition"]').selectOption("serviceable");
  await d.locator('select[name="documentation"]').selectOption("complete");
  await confirmUI(page);
  await expect(page).toHaveURL(/\/records\/part_instances\/[a-f0-9-]+$/);
  const id = page.url().split("/").pop()!;
  await page
    .getByRole("button", { name: "Editar dados do componente" })
    .click();
  await d.getByLabel("Nome", { exact: true }).fill("Pitot " + f.t);
  await d.getByLabel("Código interno").fill("PITOT-" + id.slice(0, 8));
  await d.getByLabel("Capítulo ATA").fill("34");
  await d.getByLabel("Sistema", { exact: true }).fill("Instrumentos");
  await expect(d.getByLabel("Horas comprovadas")).toHaveValue("");
  await confirmUI(page);
  await page
    .getByRole("button", { name: "Registrar instalação", exact: true })
    .click();
  await d.locator('select[name="aircraft_id"]').selectOption(f.aircraft.id);
  await d.getByLabel("Posição de instalação").fill(tag());
  await confirmUI(page);
  expect((await row("part_instances", id)).logistics).toBe("installed");
  await page.goto(`/records/aircraft/${f.aircraft.id}`);
  await expect(
    page
      .locator("#componentes")
      .getByRole("heading", { name: "Componentes Instalados" }),
  ).toBeVisible();
  await page
    .getByLabel("Pesquisar componentes")
    .fill("PITOT-" + id.slice(0, 8));
  await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
  await expect(page.locator(".component-card")).toHaveCount(1);
  await page.getByLabel("Visualização").selectOption("table");
  await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
  await expect(page.locator("#componentes table")).toContainText(
    "Pitot " + f.t,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("components: private photo waits for scanning, supports principal, correction and QR", async ({
  page,
  browser,
}) => {
  const u = await unit(page.request);
  const e = await install(page.request, u.id);
  const a = await photo(page.request, u.id, e.id);
  const image = a.saved.document_versions;
  const pending = await page.request.get(`/api/documents/${image.id}`);
  expect(pending.status()).toBe(403);
  // Simulated trusted scanner verdict only; this is not an antivirus certification.
  await clean(image);
  const bytes = await page.request.get(`/api/documents/${image.id}`);
  expect(bytes.status()).toBe(200);
  expect(bytes.headers()["cache-control"]).toContain("no-store");
  const anon = await browser.newContext();
  expect(
    (await anon.request.get(origin + `/api/documents/${image.id}`)).status(),
  ).toBe(401);
  await anon.close();
  await page.goto(`/records/part_instances/${u.id}`);
  await page
    .getByRole("button", { name: "Ampliar: Plaqueta original" })
    .click();
  await expect(page.getByRole("dialog").getByRole("img")).toBeVisible();
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page
    .getByRole("button", { name: "Corrigir descrição da foto" })
    .click();
  await page
    .getByRole("dialog")
    .locator('textarea[name="caption"]')
    .fill("Plaqueta corrigida");
  await confirmUI(page);
  await expect(page.locator(".component-photo")).toContainText(
    "Plaqueta corrigida",
  );
  const again = await a.send();
  expect(again.status()).toBe(200);
  const photos = await admin()
    .from("component_photos")
    .select("id")
    .eq("part_id", u.id);
  expect(photos.data).toHaveLength(1);
  const scan = await page.request.get(
    "/api/scan?" +
      new URLSearchParams({ code: `/records/part_instances/${u.id}` }),
  );
  expect(scan.status()).toBe(200);
  expect((await scan.json()).matches[0].href).toBe(
    `/records/part_instances/${u.id}`,
  );
  expect(
    (
      await page.request.get(`/api/labels?entity=part_instances&id=${u.id}`)
    ).status(),
  ).toBe(200);
});
test("components: camera/gallery queue compresses two photos without another installation", async ({
  page,
}) => {
  const u = await unit(page.request);
  await install(page.request, u.id);
  await page.goto(`/records/part_instances/${u.id}`);
  await page.getByText("Atualizar fotografias", { exact: true }).click();
  await expect(page.getByLabel("Tirar foto", { exact: true })).toHaveAttribute(
    "capture",
    "environment",
  );
  const bytes = await sharp({
    create: { width: 3200, height: 1000, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await page.getByLabel("Selecionar fotos da galeria").setInputFiles([
    { name: "one.png", mimeType: "image/png", buffer: bytes },
    { name: "two.png", mimeType: "image/png", buffer: bytes },
  ]);
  for (const caption of ["Visão geral", "Localização"]) {
    await page
      .getByRole("button", { name: "Registrar fotografia privada" })
      .click();
    await page
      .getByRole("dialog")
      .getByLabel("Descrição da fotografia")
      .fill(caption);
    await confirmUI(page);
  }
  const r = await admin()
    .from("component_photos")
    .select("*,document_versions(*)")
    .eq("part_id", u.id);
  expect(r.data).toHaveLength(2);
  for (const p of r.data!) {
    expect(p.document_versions.mime_type).toBe("image/jpeg");
    expect(p.document_versions.size_bytes).toBeLessThanOrEqual(4194304);
    await clean(p.document_versions);
  }
  await page.reload();
  await expect(page.locator(".component-photo img")).toHaveCount(2);
  await expect
    .poll(() =>
      page
        .locator(".component-photo img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(3000);
  expect(
    (
      await admin()
        .from("component_installations")
        .select("id")
        .eq("part_id", u.id)
    ).data,
  ).toHaveLength(1);
  await page.getByRole("button", { name: "Definir como principal" }).click();
  await confirmUI(page);
  await expect(
    page.locator(".component-photo").filter({ hasText: "Localização" }),
  ).toContainText("Principal");
});
test("components: replacement UI preserves old episode and compares before/after photos", async ({
  page,
}) => {
  const old = await unit(page.request),
    next = await unit(page.request);
  const position = tag();
  const e = await install(page.request, old.id, position);
  const before = await photo(page.request, old.id, e.id, "Antes da troca");
  await clean(before.saved.document_versions);
  await page.goto(`/records/part_instances/${old.id}`);
  await page.getByText("Substituir componente", { exact: true }).click();
  await page
    .getByLabel("Pesquisar nova unidade no estoque")
    .fill(next.serial_number);
  await page.getByRole("button", { name: "Buscar unidade disponível" }).click();
  await page
    .getByRole("combobox", { name: "Nova unidade", exact: true })
    .selectOption(next.id);
  await page
    .getByRole("button", { name: "Confirmar substituição do componente" })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Destino do componente removido")
    .selectOption(f.receiving.id);
  await page
    .getByRole("dialog")
    .getByLabel("Condição do removido")
    .selectOption("quarantine");
  await confirmUI(page);
  await expect(page).toHaveURL(new RegExp(next.id));
  const current = (
    await admin()
      .from("component_installations")
      .select("*")
      .eq("part_id", next.id)
      .is("closed_at", null)
      .single()
  ).data!;
  const after = await photo(
    page.request,
    next.id,
    current.id,
    "Depois da troca",
  );
  await clean(after.saved.document_versions);
  expect((await row("part_instances", old.id)).condition).toBe("quarantine");
  expect((await row("part_instances", old.id)).documentation).toBe("pending");
  await page.goto(
    "/components/positions?" +
      new URLSearchParams({ aircraft: f.aircraft.id, position }),
  );
  await expect(page.locator(".component-comparison>section")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Ampliar: Antes da troca" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ampliar: Depois da troca" }),
  ).toBeVisible();
  await page.screenshot({
    path: `test-results/components-comparison-${test.info().project.name}.png`,
    fullPage: true,
  });
  expect(
    (
      await admin()
        .from("component_photos")
        .select("installation_id")
        .eq("id", before.saved.id)
        .single()
    ).data?.installation_id,
  ).toBe(e.id);
});
test("components: invalid images and forged photo metadata never reach storage", async ({
  page,
}) => {
  const u = await unit(page.request);
  await page.goto(`/records/part_instances/${u.id}`);
  await page.getByText("Atualizar fotografias", { exact: true }).click();
  await page.getByLabel("Selecionar fotos da galeria").setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("not an image"),
  });
  await expect(
    page.locator(".component-upload").getByRole("alert"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Registrar fotografia privada" }),
  ).toHaveCount(0);
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const command = {
    action: "component_photo",
    data: {
      ...(await base(u.id)),
      installation_id: null,
      document_id: randomUUID(),
      caption: "Inválida",
      kind: "detail",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      mime_type: "image/png",
      size_bytes: bytes.length,
    },
    reason: "Arquivo inválido TESTE",
  };
  const payload = await confirmed(page.request, command);
  const r = await page.request.post("/api/documents/upload", {
    headers: { origin },
    multipart: {
      payload: JSON.stringify(payload),
      file: { name: "bad.png", mimeType: "image/png", buffer: bytes },
    },
  });
  expect(r.status()).toBe(400);
  expect(
    (await admin().from("component_photos").select("id").eq("part_id", u.id))
      .data,
  ).toHaveLength(0);
});
test("components: failed network acknowledgement retries a photo exactly once", async ({
  page,
}) => {
  const u = await unit(page.request);
  await page.goto(`/records/part_instances/${u.id}`);
  await page.getByText("Atualizar fotografias", { exact: true }).click();
  const bytes = await sharp({
    create: { width: 50, height: 25, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  await page
    .getByLabel("Selecionar fotos da galeria")
    .setInputFiles({ name: "retry.png", mimeType: "image/png", buffer: bytes });
  await page
    .getByRole("button", { name: "Registrar fotografia privada" })
    .click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Descrição da fotografia").fill("Foto com repetição");
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Conexão interrompida TESTE");
  await d.getByRole("button", { name: "Revisar e confirmar" }).click();
  await d
    .locator('select[name="mechanic_id"]')
    .selectOption({ label: "César" });
  await d.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
  await page.route(
    "**/api/documents/upload",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  await expect(d.getByRole("alert")).toBeVisible();
  const done = page.waitForResponse(
    (r) => r.url().endsWith("/api/documents/upload") && r.status() === 200,
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  await done;
  await expect(d).toBeHidden();
  expect(
    (await admin().from("component_photos").select("id").eq("part_id", u.id))
      .data,
  ).toHaveLength(1);
});

test("components: metadata is escaped and filters tolerate repeated parameters", async ({
  page,
}) => {
  const u = await unit(page.request);
  const malicious = '<img src=x onerror="window.__component_xss=1">';
  await action(page.request, "component_profile", {
    ...(await base(u.id)),
    profile: {
      name: malicious,
      notes: "<script>window.__component_xss=1</script>",
    },
  });
  await page.goto(`/records/part_instances/${u.id}`);
  await expect(
    page.locator("#componente").getByText(malicious, { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "__component_xss")),
  ).toBeUndefined();
  await page.goto("/components?q=one&q=two&state=all");
  await expect(page.locator("#componentes")).toBeVisible();
});

test("components: stale photo is rejected before storage and main image must belong to the unit", async ({
  page,
}) => {
  const a = await unit(page.request),
    b = await unit(page.request);
  const ep = await install(page.request, a.id);
  const image = await photo(page.request, a.id, ep.id);
  await action(
    page.request,
    "component_main_photo",
    { ...(await base(b.id)), photo_id: image.saved.id },
    404,
  );
  const bytes = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const documentId = randomUUID();
  const d = {
    ...(await base(b.id)),
    installation_id: null,
    document_id: documentId,
    caption: "Foto em tela desatualizada",
    kind: "general",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mime_type: "image/png",
    size_bytes: bytes.length,
  };
  const payload = await confirmed(page.request, {
    action: "component_photo",
    data: d,
    reason: "Versão anterior TESTE",
  });
  await action(page.request, "component_profile", {
    ...(await base(b.id)),
    profile: { name: "Atualizado por outro operador" },
  });
  const r = await page.request.post("/api/documents/upload", {
    headers: { origin },
    multipart: {
      payload: JSON.stringify(payload),
      file: { name: "photo.png", mimeType: "image/png", buffer: bytes },
    },
  });
  expect(r.status()).toBe(409);
  const stored = await admin()
    .storage.from("operational-documents")
    .list(documentId);
  expect(stored.error).toBeNull();
  expect(stored.data).toHaveLength(0);
});
test("components: cards and table keep light and dark layouts within the viewport", async ({
  page,
}) => {
  const u = await unit(page.request);
  await install(page.request, u.id);
  const url = `/records/aircraft/${f.aircraft.id}?q=${u.serial_number}`;
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(
      (t) => localStorage.setItem("lavilli-theme", t),
      theme,
    );
    await page.goto(url);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator(".component-card")).toHaveCount(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
    await page.getByLabel("Visualização").selectOption("table");
    await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
    await expect(page.locator("#componentes table")).toContainText(
      u.serial_number,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await expect(page).toHaveURL(/view=table/);
  await page.locator("#componentes").screenshot({
    path: `test-results/components-dark-${test.info().project.name}.png`,
  });
});
