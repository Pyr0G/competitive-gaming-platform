import type { MessageKey } from "../../i18n";

export const alertTemplates = [
  { id: "rename", hours: 24, text: "mod.preset.rename" },
  { id: "logo", hours: 24, text: "mod.preset.logo" },
  { id: "roster", hours: 48, text: "mod.preset.roster" },
  { id: "conduct", hours: 72, text: "mod.preset.conduct" },
] as const satisfies readonly { id: string; hours: number; text: MessageKey }[];

export const alertDeadlines = [24, 48, 72, 168] as const;
