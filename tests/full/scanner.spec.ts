import { test, expect, type Page } from "@playwright/test";
import bwipjs from "bwip-js/node";
import QRCode from "qrcode";
import sharp from "sharp";
import {
  admin,
  available,
  create,
  foundation,
  isolated,
  login,
  tag,
  action,
  row,
} from "./helpers";
let f: Awaited<ReturnType<typeof foundation>>, tool: Record<string, unknown>;
test.beforeAll(async ({ request }) => {
  isolated();
  f = await foundation(request);
  tool = await create(request, "tools", {
    name: "Leitor de teste isolado",
    code: ("SCAN-" + tag()).toUpperCase(),
    serial_number: "0000" + f.t,
    location_id: f.location.id,
    calibration_required: false,
  });
});
test.beforeEach(async ({ page }) => {
  await login(page.request);
  await page.goto("/scan");
});
async function manual(page: Page, value: string) {
  await page.locator('input[name="code"]').fill(value);
  await page.locator('input[name="code"]').press("Enter");
}
async function photo(page: Page, buffer: Buffer) {
  const gallery = page.getByLabel("Ler foto da galeria", { exact: true });
  // setInputFiles can target a disabled input before React hydrates; wait for readiness.
  await expect(gallery).toBeEnabled();
  await gallery.setInputFiles({
    name: "etiqueta.png",
    mimeType: "image/png",
    buffer,
  });
}
for (const format of ["qrcode", "code128", "code39", "ean13", "datamatrix"]) {
  test(`scanner: decodes an actual ${format} image locally`, async ({
    page,
    request,
  }) => {
    const code = format === "ean13" ? "7891234567895" : String(tool.code);
    if (format === "ean13") {
      const check = await admin()
        .from("tools")
        .select("id")
        .eq("code", code)
        .maybeSingle();
      if (!check.data)
        await create(request, "tools", {
          name: "EAN isolado",
          code,
          location_id: f.location.id,
          calibration_required: false,
        });
    }
    const png = await bwipjs.toBuffer({
      bcid: format,
      text: code,
      scale: 4,
      height: 22,
      padding: 20,
      backgroundcolor: "FFFFFF",
    });
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") posts.push(r.url());
    });
    await photo(page, png);
    await expect(page.locator(".scanner-result")).toHaveCount(1);
    await expect(page.locator(".scanner-result")).toContainText(code);
    expect(posts).toEqual([]);
  });
}
test("scanner: exact manual and keyboard-wedge reads preserve zeroes, ignore partial matches and never move stock", async ({
  page,
}) => {
  const before = await row("tools", String(tool.id));
  await manual(page, String(tool.serial_number));
  await expect(page.locator(".scanner-result")).toContainText(
    String(tool.code),
  );
  await expect(page).toHaveURL(/\/scan$/);
  expect((await row("tools", String(tool.id))).status).toBe(before.status);
  await manual(page, String(tool.serial_number).slice(0, -1));
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "Nenhum registro encontrado",
  );
  await expect(page.locator(".scanner-result")).toHaveCount(0);
});
test("scanner: ambiguous serials require an explicit choice", async ({
  page,
  request,
}) => {
  const serial = "DUP-" + tag();
  for (let i = 0; i < 2; i++)
    await create(request, "tools", {
      name: "Duplicado " + i,
      code: tag(),
      serial_number: serial,
      location_id: f.location.id,
      calibration_required: false,
    });
  await manual(page, serial);
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "Código duplicado ou ambíguo",
  );
  await expect(page.locator(".scanner-result")).toHaveCount(2);
  await expect(page).toHaveURL(/\/scan$/);
});
test("scanner: a repeated hardware Enter triggers only one lookup", async ({
  page,
}) => {
  let reads = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/scan") reads++;
  });
  await manual(page, String(tool.code));
  await expect(page.locator(".scanner-result")).toHaveCount(1);
  await page.locator('input[name="code"]').press("Enter");
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "já foi lida",
  );
  expect(reads).toBe(1);
});
test("scanner: unknown, foreign, script and oversized QR contents cannot redirect or query broadly", async ({
  page,
}) => {
  for (const code of [
    "javascript:alert(1)",
    "https://foreign.invalid/records/tools/" + tool.id,
    "/api/operations",
  ]) {
    await manual(page, code);
    await expect(page.locator(".scanner").getByRole("alert")).toContainText(
      "Etiqueta inválida",
    );
    await expect(page).toHaveURL(/\/scan$/);
  }
  const r = await page.request.get("/api/scan?code=" + "X".repeat(501));
  expect(r.status()).toBe(400);
  await manual(page, "NOT-FOUND-" + tag());
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "Nenhum registro encontrado",
  );
});
test("scanner: database and network failures are distinct from missing labels", async ({
  page,
}) => {
  await page.route("**/api/scan?**", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error:
          "Não foi possível consultar os registros. Confira a conexão e tente novamente.",
      },
    }),
  );
  await manual(page, String(tool.code));
  await expect(page.locator(".scanner").getByRole("alert")).toContainText(
    "consultar os registros",
  );
  await expect(page.locator(".scanner-result")).toHaveCount(0);
  await page.unroute("**/api/scan?**");
  await page.context().setOffline(true);
  await expect(page.locator(".scanner").getByRole("alert")).toContainText(
    "Sem conexão",
  );
  await page.context().setOffline(false);
  await manual(page, String(tool.code));
  await expect(page.locator(".scanner-result")).toHaveCount(1);
});
test("scanner: cancel and navigation discard a pending database response", async ({
  page,
}) => {
  let finish!: () => void;
  const waiting = new Promise<void>((r) => (finish = r));
  await page.route("**/api/scan?**", async (route) => {
    await waiting;
    await route.fulfill({ json: { matches: [], truncated: false } });
  });
  await manual(page, String(tool.code));
  await expect(
    page.getByRole("button", { name: "Cancelar leitura" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancelar leitura" }).click();
  finish();
  await expect(
    page.getByRole("button", { name: "Buscar código informado" }),
  ).toBeEnabled();
  await expect(page.locator(".scanner-result")).toHaveCount(0);
});
for (const defect of ["blank", "blurred", "partial"]) {
  test(`scanner: ${defect} images never invent an association`, async ({
    page,
  }) => {
    let image = await QRCode.toBuffer(
      (process.env.TEST_BASE_URL || "http://localhost:3100") +
        "/records/tools/" +
        tool.id,
      { width: 600, margin: 4 },
    );
    if (defect === "blank")
      image = await sharp({
        create: { width: 600, height: 600, channels: 3, background: "white" },
      })
        .png()
        .toBuffer();
    if (defect === "blurred")
      image = await sharp(image).blur(20).png().toBuffer();
    if (defect === "partial")
      image = await sharp(image)
        .extract({ left: 0, top: 0, width: 120, height: 600 })
        .png()
        .toBuffer();
    await photo(page, image);
    await expect(page.locator(".scanner").getByRole("alert")).toContainText(
      "legível",
    );
    await expect(page.locator(".scanner-result")).toHaveCount(0);
  });
}
test("scanner: material and serialized labels resolve existing records and expose their actual state", async ({
  page,
  request,
}) => {
  await available(request, f.lot.id, 7);
  const unit = await create(request, "part_instances", {
    catalog_id: f.catalog.id,
    serial_number: tag(),
    location_id: f.location.id,
    condition: "pending",
    documentation: "pending",
  });
  for (const [entity, id] of [
    ["stock_lots", f.lot.id],
    ["part_catalog", f.catalog.id],
    ["part_instances", unit.id],
  ]) {
    await manual(page, `/records/${entity}/${id}`);
    await expect(page.locator(".scanner-result")).toHaveCount(1);
    await expect(page.locator(".scanner-result")).toContainText(f.t);
    expect(
      (
        await request.get(
          `/api/labels?entity=${entity}&id=${id}&width=30&height=30`,
        )
      ).status(),
    ).toBe(200);
  }
  const after = await row("stock_lots", f.lot.id);
  expect(Number(after.quantity)).toBe(7);
});
test("scanner: opening the verified tool preserves confirmation and movement audit", async ({
  page,
  request,
}) => {
  await manual(page, String(tool.code));
  await page.getByRole("link", { name: "Abrir ficha", exact: true }).click();
  await expect(page).toHaveURL("/records/tools/" + tool.id);
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toBeVisible();
  await action(request, "tool_checkout", {
    tool_id: tool.id,
    destination: "Ensaio isolado do leitor",
  });
  await page.goto("/scan");
  await manual(page, String(tool.code));
  await expect(page.locator(".scanner-result")).toContainText("Em uso");
  await page.getByRole("link", { name: "Abrir ficha", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Devolver ferramenta", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toHaveCount(0);
  await action(request, "tool_return", {
    tool_id: tool.id,
    location_id: f.location.id,
    condition: "quarantine",
  });
  const { data: events, error } = await admin()
    .from("audit_events")
    .select("after_data,mechanic_id,operation_id")
    .eq("entity", "tools")
    .eq("entity_id", tool.id);
  expect(error).toBeNull();
  for (const status of ["in_use", "quarantine"]) {
    expect(
      events?.some(
        (event) =>
          event.after_data?.status === status &&
          event.mechanic_id &&
          event.operation_id,
      ),
    ).toBeTruthy();
  }
});
test("scanner: mobile, tablet and desktop fit both themes", async ({
  page,
}, info) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (t) => (document.documentElement.dataset.theme = t),
      theme,
    );
    for (const width of [320, 390, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width === 390)
        await page.screenshot({
          path: info.outputPath(`scanner-${theme}.png`),
          fullPage: true,
        });
    }
  }
});

for (const [name, message] of [
  ["NotFoundError", "Câmera não encontrada"],
  ["NotReadableError", "ocupada"],
  ["NotAllowedError", "Permita o acesso"],
]) {
  test(`scanner: reports ${name} while keeping manual and photo alternatives`, async ({
    page,
  }) => {
    await page.addInitScript(
      (name) =>
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: async () => {
            throw new DOMException("Camera test", name);
          },
        }),
      name,
    );
    await page.reload();
    await page
      .getByRole("button", { name: "Iniciar câmera", exact: true })
      .click();
    await expect(page.locator(".scanner").getByRole("alert")).toContainText(
      message,
    );
    await expect(page.locator('input[name="code"]')).toBeEnabled();
    await expect(
      page.getByLabel("Ler foto da galeria", { exact: true }),
    ).toBeEnabled();
  });
}
test("scanner: camera selection, torch and repeated close/navigation release every track", async ({
  page,
}) => {
  const supports = await page.evaluate(
    () => typeof HTMLCanvasElement.prototype.captureStream === "function",
  );
  test.skip(
    !supports,
    "This WebKit build cannot synthesize a canvas camera; real iOS hardware remains unverified.",
  );
  await page.addInitScript(() => {
    const state = window as unknown as {
      scannerStops: number;
      scannerConstraints: MediaStreamConstraints[];
      scannerTorch: boolean;
    };
    state.scannerStops = 0;
    state.scannerConstraints = [];
    Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
      configurable: true,
      value: async () => [
        { kind: "videoinput", deviceId: "back", label: "Traseira" },
        { kind: "videoinput", deviceId: "front", label: "Frontal" },
      ],
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (constraints: MediaStreamConstraints) => {
        state.scannerConstraints.push(constraints);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 200;
        const paint = () => {
          canvas.getContext("2d")!.fillStyle = "white";
          canvas.getContext("2d")!.fillRect(0, 0, 200, 200);
        };
        paint();
        const media = canvas.captureStream(10),
          timer = setInterval(paint, 100);
        const track = media.getVideoTracks()[0],
          stop = track.stop.bind(track);
        let stopped = false;
        track.stop = () => {
          if (!stopped) {
            state.scannerStops++;
            stopped = true;
          }
          clearInterval(timer);
          stop();
        };
        Object.defineProperty(track, "getCapabilities", {
          value: () => ({ torch: true, focusMode: ["continuous"] }),
        });
        Object.defineProperty(track, "getSettings", {
          value: () => ({
            deviceId:
              typeof constraints.video === "object" &&
              typeof constraints.video.deviceId === "object" &&
              !Array.isArray(constraints.video.deviceId)
                ? constraints.video.deviceId.exact
                : "back",
          }),
        });
        track.applyConstraints = async (c) => {
          for (const a of c?.advanced ?? []) {
            if ("torch" in a)
              state.scannerTorch = Boolean(
                (a as MediaTrackConstraintSet & { torch: boolean }).torch,
              );
          }
        };
        return media;
      },
    });
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Iniciar câmera", exact: true })
    .click();
  // Wait for the camera lifecycle, then locate the selector by its accessible role.
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "Câmera ativa",
  );
  await expect(
    page.getByRole("combobox", { name: "Câmera", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Câmera", exact: true })
    .selectOption("front");
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { scannerStops: number }).scannerStops,
      ),
    )
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Acender luz", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { scannerTorch: boolean }).scannerTorch,
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Encerrar câmera", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Câmera", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Câmera", exact: true })
    .selectOption("back");
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole("button", { name: "Iniciar câmera", exact: true })
      .click();
    await expect(page.locator(".scanner").getByRole("status")).toContainText(
      "Câmera ativa",
    );
    await page
      .getByRole("button", { name: "Encerrar câmera", exact: true })
      .click();
  }
  await page
    .getByRole("button", { name: "Iniciar câmera", exact: true })
    .click();
  await expect(page.locator(".scanner").getByRole("status")).toContainText(
    "Câmera ativa",
  );
  const menu = page.getByRole("button", { name: "Abrir menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page
    .getByRole("navigation", { name: "Navegação principal" })
    .getByRole("link", { name: "Visão geral", exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(
    await page.evaluate(() => {
      const s = window as unknown as {
        scannerStops: number;
        scannerConstraints: unknown[];
      };
      return s.scannerStops === s.scannerConstraints.length;
    }),
  ).toBe(true);
});
test("scanner: hidden tabs stop the camera and cancel pending permission", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = window as unknown as { scannerRequested: boolean };
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: () => {
        state.scannerRequested = true;
        return new Promise<MediaStream>(() => {});
      },
    });
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Iniciar câmera", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { scannerRequested: boolean }).scannerRequested,
      ),
    )
    .toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(
    page.getByRole("button", { name: "Iniciar câmera", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Iniciar câmera", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Encerrar câmera", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(
    page.getByRole("button", { name: "Iniciar câmera", exact: true }),
  ).toBeVisible();
});

test("scanner: EAN-13 keeps its leading zero instead of becoming another identifier", async ({
  page,
  request,
}) => {
  const code = "0123456789012";
  const found = await admin()
    .from("tools")
    .select("id")
    .eq("code", code)
    .maybeSingle();
  if (!found.data)
    await create(request, "tools", {
      name: "EAN com zero isolado",
      code,
      location_id: f.location.id,
      calibration_required: false,
    });
  const image = await bwipjs.toBuffer({
    bcid: "ean13",
    text: code,
    scale: 4,
    height: 22,
    padding: 20,
    backgroundcolor: "FFFFFF",
  });
  await photo(page, image);
  await expect(page.locator(".scanner-result")).toHaveCount(1);
  await expect(page.locator(".scanner-result")).toContainText(code);
});
test("scanner: empty or invalid images fail clearly without a database request", async ({
  page,
}) => {
  let lookups = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/scan") lookups++;
  });
  await photo(page, Buffer.from("not a real image"));
  await expect(page.locator(".scanner").getByRole("alert")).toContainText(
    "abrir a foto",
  );
  expect(lookups).toBe(0);
});
test("scanner: generated compact labels fit the paper and encode the precise record", async ({
  page,
}) => {
  await page.goto(
    `/api/labels?entity=stock_lots&id=${f.lot.id}&width=30&height=30`,
  );
  await expect(page.locator("img.qr")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator("img.qr")
        .evaluate((n) => (n as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  expect(
    await page.locator(".label").evaluate((element) => {
      const box = element.getBoundingClientRect();
      return [...element.children].every((child) => {
        const r = child.getBoundingClientRect();
        return (
          r.left >= box.left - 1 &&
          r.right <= box.right + 1 &&
          r.top >= box.top - 1 &&
          r.bottom <= box.bottom + 1
        );
      });
    }),
  ).toBe(true);
  const url = await page.locator("img.qr").getAttribute("src");
  const png = Buffer.from(url!.split(",")[1], "base64");
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { decodeQrPixels } = await import("../../src/lib/domain/qr-pixels");
  expect(
    decodeQrPixels(new Uint8ClampedArray(data), info.width, info.height),
  ).toBe(
    `${process.env.TEST_BASE_URL || "http://localhost:3100"}/records/stock_lots/${f.lot.id}`,
  );
});
