import { expect, it } from "vitest";
import { parseCommand } from "../src/lib/domain/commands";
import { operationHash } from "../src/lib/domain/security";
const tool = "00000000-0000-4000-8000-000000000001";
const loan = "00000000-0000-4000-8000-000000000002";
const command = {
  action: "tool_return",
  reason: "Recebimento conferido",
  data: {
    tool_id: tool,
    checkout_id: loan,
    location_id: tool,
    condition: "quarantine",
  },
};
it("requires the exact checkout and binds it to the confirmation hash", () => {
  expect(parseCommand(command)).toEqual(command);
  const { checkout_id: omitted, ...withoutLoan } = command.data;
  expect(omitted).toBe(loan);
  expect(() => parseCommand({ ...command, data: withoutLoan })).toThrow();
  expect(operationHash({ operation_id: tool, command })).not.toBe(
    operationHash({
      operation_id: tool,
      command: { ...command, data: { ...command.data, checkout_id: tool } },
    }),
  );
});
it("rejects invalid loan identifiers and actor injection", () => {
  for (const data of [
    { ...command.data, checkout_id: "another-loan" },
    { ...command.data, mechanic_id: tool },
  ])
    expect(() => parseCommand({ ...command, data })).toThrow();
});
