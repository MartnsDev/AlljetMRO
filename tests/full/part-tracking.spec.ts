import { test, expect, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";
import {
  isolated,
  foundation,
  login,
  confirmed,
  admin,
  row,
  tag,
} from "./helpers";
const origin = process.env.TEST_BASE_URL || "http://localhost:3100";
let f: Awaited<ReturnType<typeof foundation>>, bytes: Buffer;
test.beforeAll(async ({ request }) => {
  isolated();
  f = await foundation(request);
  bytes = await sharp({
    create: { width: 100, height: 60, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
});
test.beforeEach(async ({ page }) => {
  await login(page.request);
});
function photos() {
  const p = {
    document_id: randomUUID(),
    caption: "Peça Pitot",
    kind: "general",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    mime_type: "image/png",
    size_bytes: bytes.length,
  };
  return [
    p,
    {
      ...p,
      document_id: randomUUID(),
      caption: "Local atual",
      kind: "location",
    },
  ];
}
async function batch(
  request: APIRequestContext,
  action: string,
  data: Record<string, unknown>,
) {
  const payload = await confirmed(request, {
    action,
    data,
    reason: "Rastreabilidade completa TESTE",
  });
  const send = () =>
    request.post("/api/parts/update", {
      headers: { origin },
      multipart: {
        payload: JSON.stringify(payload),
        ...Object.fromEntries(
          (data.photos as unknown[]).map((_, i) => [
            "file" + i,
            { name: "photo.png", mimeType: "image/png", buffer: bytes },
          ]),
        ),
      },
    });
  const response = await send();
  expect(response.status(), await response.text()).toBe(200);
  return { data: (await response.json()).data, send };
}
async function scanPhotos(id: string) {
  const r = await admin()
    .from("component_photos")
    .select("document_versions(id,sha256)")
    .eq("part_id", id);
  expect(r.error).toBeNull();
  for (const p of r.data || []) {
    const version = p.document_versions as unknown as {
      id: string;
      sha256: string;
    };
    const result = await admin().rpc("record_document_scan", {
      p_version: version.id,
      p_sha: version.sha256,
      p_clean: true,
    });
    expect(result.error).toBeNull();
  }
}
test("tracking: multipart registration, current visit photos, move, idempotency, private signing and preserved history", async ({
  page,
  browser,
}) => {
  const sn = tag(),
    initial = {
      name: "Pitot " + sn,
      part_number: f.t,
      serial_number: sn,
      initial_state: "stored",
      location_id: f.location.id,
      condition: "pending",
      documentation: "pending",
      work_status: "not_informed",
      linked_aircraft_id: f.aircraft.id,
      photos: photos(),
    };
  const registered = await batch(page.request, "part_register", initial),
    id = registered.data.id;
  expect((await registered.send()).status()).toBe(200);
  const initialRows = await admin()
    .from("component_photos")
    .select("*")
    .eq("part_id", id);
  expect(initialRows.data).toHaveLength(2);
  await scanPhotos(id);
  await page.goto("/search?q=" + sn);
  await expect(page.locator("article").filter({ hasText: sn })).toContainText(
    f.t,
  );
  const unit = await row("part_instances", id);
  const moved = await batch(page.request, "part_location_update", {
    name: initial.name,
    part_id: id,
    version: unit.version,
    location_id: f.receiving.id,
    condition: "pending",
    documentation: "pending",
    work_status: "in_maintenance",
    linked_aircraft_id: f.aircraft.id,
    photos: photos(),
  });
  expect((await moved.send()).status()).toBe(200);
  expect((await row("part_instances", id)).location_key).not.toBe(
    unit.location_key,
  );
  const all = await admin()
    .from("component_photos")
    .select("*")
    .eq("part_id", id);
  expect(all.data).toHaveLength(4);
  await scanPhotos(id);
  await page.goto("/search?q=" + sn);
  const card = page.locator("article").filter({ hasText: sn });
  await expect(card).toContainText(f.t + " retorno");
  await expect(card).toContainText("Em manutenção");
  const latest = all.data!.find(
    (p) => p.location_key !== unit.location_key && p.kind === "location",
  )!;
  const signed = await page.request.get(
    "/api/documents/" + latest.document_version_id + "?signed=1",
  );
  expect(signed.status(), await signed.text()).toBe(200);
  expect(signed.headers()["cache-control"]).toContain("no-store");
  const anonymous = await browser.newContext();
  expect(
    (
      await anonymous.request.get(
        origin + "/api/documents/" + latest.document_version_id + "?signed=1",
      )
    ).status(),
  ).toBe(401);
  await anonymous.close();
  await page.goto("/records/part_instances/" + id);
  const panel = page.locator("#rastreabilidade");
  await expect(panel).toContainText(f.t + " retorno");
  await panel.getByRole("tab", { name: "Histórico completo" }).click();
  await expect(panel).toContainText("Rastreabilidade completa TESTE");
  await panel
    .getByRole("link", { name: /Abrir versão/ })
    .first()
    .click();
  await expect(panel).toContainText("Fotografias anteriores");
  await expect(panel).toContainText("Fotografias desta versão");
  const history = await admin()
    .from("part_revisions")
    .select("before_data,after_data,actor_name")
    .eq("part_id", id);
  expect(history.error).toBeNull();
  expect(history.data!.every((h) => h.actor_name === "César")).toBe(true);
  expect(
    history.data!.some(
      (h) =>
        h.before_data?.unit.location_id === f.location.id &&
        h.after_data.unit.location_id === f.receiving.id,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("tracking: mobile camera/gallery compression and complete registration use authenticated actor", async ({
  page,
}) => {
  await page.goto("/parts/new");
  await page.getByRole("button", { name: "Cadastrar peça com fotos" }).click();
  const d = page.getByRole("dialog"),
    sn = tag();
  await d.getByLabel("Nome da peça", { exact: true }).fill("Pitot " + sn);
  await d.getByLabel("Part Number", { exact: true }).fill("PN-" + sn);
  await d.getByLabel("Serial Number", { exact: true }).fill(sn);
  await d.getByLabel("Buscar hangar, baia, carrinho ou gaveta").fill(f.t);
  await expect(
    d.getByLabel("Destino").locator("option[value='" + f.location.id + "']"),
  ).toBeAttached();
  await d.getByLabel("Destino").selectOption(f.location.id);
  await expect(d.getByLabel("Tirar foto").first()).toHaveAttribute(
    "capture",
    "environment",
  );
  await d
    .getByLabel("Selecionar da galeria")
    .first()
    .setInputFiles({ name: "piece.png", mimeType: "image/png", buffer: bytes });
  await expect(d.locator("img")).toHaveCount(1);
  await d
    .getByLabel("Selecionar da galeria")
    .nth(1)
    .setInputFiles({ name: "place.png", mimeType: "image/png", buffer: bytes });
  await expect(d.locator("img")).toHaveCount(2);
  await d
    .getByLabel("Motivo / resumo da alteração")
    .fill("Cadastro completo com fotos TESTE");
  await d.getByRole("button", { name: "Revisar e confirmar" }).click();
  await expect(d.locator('select[name="mechanic_id"]')).toHaveCount(0);
  await expect(d).toContainText("César");
  await expect(d).toContainText(f.t);
  await d.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
  const saved = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/parts/update" &&
      r.request().method() === "POST",
  );
  await d.getByRole("button", { name: "Confirmar e registrar" }).click();
  const response = await saved;
  expect(response.status(), await response.text()).toBe(200);
  await expect(page).toHaveURL(/records\/part_instances\/[a-f0-9-]+$/);
  const id = page.url().split("/").pop()!,
    r = await admin()
      .from("component_photos")
      .select("document_versions(size_bytes,mime_type)")
      .eq("part_id", id);
  expect(r.data).toHaveLength(2);
  for (const p of r.data!) {
    const version = p.document_versions as unknown as {
      size_bytes: number;
      mime_type: string;
    };
    expect(version.mime_type).toBe("image/jpeg");
    expect(version.size_bytes).toBeLessThanOrEqual(1048576);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
