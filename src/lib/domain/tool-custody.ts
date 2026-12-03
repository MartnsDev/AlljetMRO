export type ToolCustody = {
  inKit: boolean;
  checkout: null | {
    id: string;
    createdAt: string;
    dueAt: string | null;
    destination: string;
    mechanic: string;
    aircraft: string | null;
  };
  blockedReasons: string[];
};
