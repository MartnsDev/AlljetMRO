import { test, expect } from "@playwright/test";

test("access layout fits desktop and mobile, Alljet assets and PWA render, theme persists", async ({
  page,
  request,
}, testInfo) => {
  await request.get("/api/auth/status");
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "Bem-vindo à Alljet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Alljet Manutenção", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: "Alljet Manutenção", exact: true })
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.name).toBe("Alljet MRO");
  expect(manifest.description).toBe(
    "Sistema integrado de gestão de manutenção aeronáutica.",
  );
  for (const asset of [
    "/alljet-logo.png",
    "/brand/aircraft-maintenance.jpg",
    "/icon.svg",
    ...manifest.icons.map((icon: { src: string }) => icon.src),
  ]) {
    const response = await request.get(asset);
    expect(response.status(), asset).toBe(200);
    expect(response.headers()["content-type"], asset).toMatch(/^image\//);
  }
  await expect
    .poll(() =>
      page
        .locator(".access-story-photo")
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.locator("body")).not.toContainText(/Lavilli/i);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const theme = await page.locator("html").getAttribute("data-theme");
  await page
    .getByRole("button", { name: "Alternar tema claro e escuro" })
    .click();
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-theme",
    theme ?? "light",
  );
  const next = await page.locator("html").getAttribute("data-theme");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", next!);
  await page.screenshot({
    path: testInfo.outputPath(`access-${next}.png`),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Alternar tema claro e escuro" })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("access-light.png"),
    fullPage: true,
  });
});
test("fresh browser shows only mechanic and shared password", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page.locator("form.access-form")).toHaveAttribute(
    "method",
    "post",
  );
  await expect(page.getByLabel("Quem está acessando?")).toBeVisible();
  await expect(
    page.getByLabel("Senha do hangar", { exact: true }),
  ).toHaveAttribute("type", "password");
  await expect(page.getByLabel(/Código administrativo/)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Entrar no hangar", exact: true }),
  ).toBeEnabled();
});
