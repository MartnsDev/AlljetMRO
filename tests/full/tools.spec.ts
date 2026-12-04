import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import {
  admin,
  isolated,
  foundation,
  create,
  action,
  row,
  login,
  confirmed,
  tag,
} from "./helpers";
const origin = process.env.TEST_BASE_URL || "http://localhost:3100";
let f: Awaited<ReturnType<typeof foundation>>;
test.beforeAll(async ({ request }) => {
  isolated();
  f = await foundation(request);
});
test.beforeEach(async ({ page }) => {
  await login(page.request);
});
async function tool(
  request: APIRequestContext,
  data: Record<string, unknown> = {},
) {
  return create(request, "tools", {
    name: "Guarda " + tag(),
    code: tag(),
    location_id: f.location.id,
    calibration_required: false,
    ...data,
  });
}
async function loan(id: unknown) {
  const { data, error } = await admin()
    .from("tool_checkouts")
    .select("*")
    .eq("tool_id", id)
    .is("returned_at", null)
    .single();
  expect(error).toBeNull();
  return data!;
}
async function confirmUi(page: Page) {
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Revisar e confirmar", exact: true })
    .click();
  await dialog
    .getByLabel("Responsável informado", { exact: true })
    .selectOption({ label: "César" });
  await dialog.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
  await dialog
    .getByRole("button", { name: "Confirmar e registrar", exact: true })
    .click();
  return dialog;
}
async function beginCheckout(page: Page, id: unknown) {
  await page.goto(`/records/tools/${id}`);
  await page
    .getByRole("button", { name: "Retirar ferramenta", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("textbox", { name: "Destino / finalidade", exact: true })
    .fill("Bancada de manutenção isolada");
  await page
    .getByRole("dialog")
    .getByLabel("Motivo / resumo da alteração")
    .fill("Verificação isolada de guarda");
}
test("tools: UI checkout and return preserve custody, confirmation and deliberate release", async ({
  page,
  request,
}) => {
  const t = await tool(request);
  await beginCheckout(page, t.id);
  expect((await row("tools", t.id)).status).toBe("available");
  await expect(await confirmUi(page)).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Devolver ferramenta", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Guarda e movimentação da ferramenta" }),
  ).toContainText("César");
  await expect(
    page.getByRole("button", { name: "Registrar calibração", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Devolver ferramenta", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Local de guarda", exact: true })
    .selectOption(f.receiving.id);
  await expect(
    dialog.getByRole("combobox", { name: "Estado na devolução", exact: true }),
  ).toHaveValue("quarantine");
  await dialog
    .getByLabel("Motivo / resumo da alteração")
    .fill("Recebido na guarda, aguarda conferência");
  expect((await row("tools", t.id)).status).toBe("in_use");
  await expect(await confirmUi(page)).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toHaveCount(0);
  expect(await row("tools", t.id)).toMatchObject({
    status: "quarantine",
    location_id: f.receiving.id,
  });
  const { count } = await admin()
    .from("tool_discrepancies")
    .select("id", { count: "exact", head: true })
    .eq("tool_id", t.id);
  expect(count).toBe(0);
  await action(request, "tool_condition", {
    tool_id: t.id,
    status: "available",
  });
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toBeVisible();
  const { data: audit, error } = await admin()
    .from("audit_events")
    .select("after_data,mechanics(name),operation_id")
    .eq("entity", "tool_checkouts")
    .eq(
      "entity_id",
      (
        await admin()
          .from("tool_checkouts")
          .select("id")
          .eq("tool_id", t.id)
          .single()
      ).data!.id,
    );
  expect(error).toBeNull();
  expect(audit?.length).toBe(2);
  expect(
    audit!.every(
      (e) =>
        e.operation_id &&
        (e.mechanics as unknown as { name: string }).name === "César",
    ),
  ).toBe(true);
});
test("tools: stale return cannot close a subsequent checkout", async ({
  page,
  request,
}) => {
  const t = await tool(request);
  await action(request, "tool_checkout", {
    tool_id: t.id,
    destination: "Retirada original",
  });
  const old = await loan(t.id);
  await page.goto(`/records/tools/${t.id}`);
  await page
    .getByRole("button", { name: "Devolver ferramenta", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Local de guarda", exact: true })
    .selectOption(f.location.id);
  await page
    .getByRole("dialog")
    .getByLabel("Motivo / resumo da alteração")
    .fill("Tela antiga aberta durante nova retirada");
  await action(request, "tool_return", {
    tool_id: t.id,
    checkout_id: old.id,
    location_id: f.location.id,
    condition: "quarantine",
  });
  await action(request, "tool_condition", {
    tool_id: t.id,
    status: "available",
  });
  await action(request, "tool_checkout", {
    tool_id: t.id,
    destination: "Nova retirada correta",
  });
  const current = await loan(t.id);
  expect(current.id).not.toBe(old.id);
  await confirmUi(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "retirada já foi devolvida ou substituída",
  );
  expect((await loan(t.id)).id).toBe(current.id);
  expect((await row("tools", t.id)).status).toBe("in_use");
});
test("tools: concurrency permits one checkout and one return, with safe idempotent replay", async ({
  request,
}) => {
  const t = await tool(request);
  const c = {
    action: "tool_checkout",
    data: { tool_id: t.id, destination: "Corrida isolada" },
    reason: "Verificar exclusão de retiradas concorrentes",
  };
  const payloads = [await confirmed(request, c), await confirmed(request, c)];
  const results = await Promise.all(
    payloads.map((p) =>
      request.post("/api/operations", { headers: { origin }, data: p }),
    ),
  );
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const open = await loan(t.id);
  const winner = payloads[results.findIndex((r) => r.status() === 200)];
  expect(
    (
      await request.post("/api/operations", {
        headers: { origin },
        data: winner,
      })
    ).status(),
  ).toBe(200);
  expect((await loan(t.id)).id).toBe(open.id);
  const ret = {
    action: "tool_return",
    data: {
      tool_id: t.id,
      checkout_id: open.id,
      location_id: f.location.id,
      condition: "available",
    },
    reason: "Recebimento não significa liberação automática",
  };
  const returns = [
    await confirmed(request, ret),
    await confirmed(request, ret),
  ];
  const returned = await Promise.all(
    returns.map((p) =>
      request.post("/api/operations", { headers: { origin }, data: p }),
    ),
  );
  expect(returned.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winningReturn = returns[returned.findIndex((r) => r.status() === 200)];
  expect(
    (
      await request.post("/api/operations", {
        headers: { origin },
        data: winningReturn,
      })
    ).status(),
  ).toBe(200);
  expect((await row("tools", t.id)).status).toBe("quarantine");
});
test("tools: past deadlines and inactive return locations cannot mutate custody", async ({
  request,
}) => {
  const t = await tool(request);
  await action(
    request,
    "tool_checkout",
    {
      tool_id: t.id,
      destination: "Destino isolado",
      due_at: "2000-01-01T12:00:00Z",
    },
    400,
  );
  expect((await row("tools", t.id)).status).toBe("available");
  const inactive = await create(request, "locations", {
    name: tag(),
    code: tag(),
    kind: "workshop",
    active: false,
  });
  await action(request, "tool_checkout", {
    tool_id: t.id,
    destination: "Destino isolado",
  });
  const open = await loan(t.id);
  await action(
    request,
    "tool_return",
    {
      tool_id: t.id,
      checkout_id: open.id,
      location_id: inactive.id,
      condition: "quarantine",
    },
    409,
  );
  expect((await loan(t.id)).id).toBe(open.id);
  const choices = await request.get("/api/options/locations?active=true");
  expect(choices.status()).toBe(200);
  expect(
    (await choices.json()).data.some(
      (choice: { id: string }) => choice.id === inactive.id,
    ),
  ).toBe(false);
});
test("tools: pending calibration and kit membership block UI withdrawal", async ({
  page,
  request,
}) => {
  const t = await tool(request, { calibration_required: true });
  await page.goto(`/records/tools/${t.id}`);
  await expect(
    page.getByRole("region", { name: "Guarda e movimentação da ferramenta" }),
  ).toContainText("calibração está vencida ou não foi informada");
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toHaveCount(0);
  await action(
    request,
    "tool_checkout",
    { tool_id: t.id, destination: "Tentativa inválida" },
    409,
  );
  const member = await tool(request);
  const kit = await create(request, "tool_kits", {
    name: tag(),
    code: tag(),
    require_check: true,
  });
  await create(request, "tool_kit_items", {
    kit_id: kit.id,
    tool_id: member.id,
  });
  await page.goto(`/records/tools/${member.id}`);
  await expect(
    page.getByRole("region", { name: "Guarda e movimentação da ferramenta" }),
  ).toContainText("pertence a um kit");
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toHaveCount(0);
  await action(request, "kit_checkout", {
    kit_id: kit.id,
    checked_tool_ids: [member.id],
    destination: "Ensaio de kit completo",
  });
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Guarda e movimentação da ferramenta" }),
  ).toContainText("Cadastro associado a kit");
  await action(request, "kit_return", {
    kit_id: kit.id,
    checked_tool_ids: [member.id],
    location_id: f.location.id,
  });
});
test("tools: lost response and repeated submission retry the same operation once", async ({
  page,
  request,
}) => {
  const t = await tool(request);
  let first = true,
    operations = 0,
    confirmations = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/confirm") confirmations++;
  });
  await page.route("**/api/operations", async (route) => {
    operations++;
    const response = await route.fetch();
    if (first) {
      first = false;
      await route.abort("failed");
    } else await route.fulfill({ response });
  });
  await beginCheckout(page, t.id);
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Revisar e confirmar", exact: true })
    .click();
  await dialog
    .getByLabel("Responsável informado", { exact: true })
    .selectOption({ label: "César" });
  await dialog.getByLabel("Redigite a senha geral").fill(process.env.TEST_PIN!);
  await dialog.locator("form").evaluate((form) => {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  await expect(dialog.getByRole("alert")).toContainText(
    "A resposta não chegou",
  );
  expect(operations).toBe(1);
  expect(confirmations).toBe(1);
  expect((await row("tools", t.id)).status).toBe("in_use");
  await dialog
    .getByRole("button", { name: "Confirmar e registrar", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(operations).toBe(2);
  const { count } = await admin()
    .from("tool_checkouts")
    .select("id", { count: "exact", head: true })
    .eq("tool_id", t.id);
  expect(count).toBe(1);
});

test("tools: rejected latest calibration blocks release until a new acceptance", async ({
  page,
  request,
}) => {
  const t = await tool(request, { calibration_required: true });
  const calibration = {
    tool_id: t.id,
    performed_at: "2026-01-01",
    due_at: "2099-01-01",
    certificate_reference: "CERT-LOCAL-" + tag(),
  };
  await action(request, "calibration", { ...calibration, result: "accepted" });
  await action(request, "tool_condition", {
    tool_id: t.id,
    status: "available",
  });
  await action(request, "calibration", { ...calibration, result: "rejected" });
  await action(
    request,
    "tool_condition",
    { tool_id: t.id, status: "available" },
    409,
  );
  await action(
    request,
    "tool_checkout",
    { tool_id: t.id, destination: "Retirada proibida" },
    409,
  );
  await page.goto(`/records/tools/${t.id}`);
  await expect(
    page.getByRole("region", { name: "Guarda e movimentação da ferramenta" }),
  ).toContainText("última calibração aceita");
  await expect(
    page.getByRole("button", { name: "Retirar ferramenta", exact: true }),
  ).toHaveCount(0);
  await action(request, "calibration", { ...calibration, result: "accepted" });
  await action(request, "tool_condition", {
    tool_id: t.id,
    status: "available",
  });
  await action(request, "tool_checkout", {
    tool_id: t.id,
    destination: "Retirada após nova aceitação",
  });
  expect((await row("tools", t.id)).status).toBe("in_use");
});
