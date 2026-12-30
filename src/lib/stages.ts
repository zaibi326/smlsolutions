// The one list of pipeline stages. Every screen and server function uses it, so
// a lead can never be saved into a stage the pipeline board does not show.
export const STAGES = [
  "new",
  "contacted",
  "qualified",
  "appointment_scheduled",
  "proposal_sent",
  "invoice_sent",
  "deposit_paid",
  "project_active",
  "won",
  "lost",
] as const;
export type Stage = (typeof STAGES)[number];

const OLD_NAMES: Record<string, Stage> = {
  proposal: "proposal_sent",
  follow_up: "contacted",
  booked: "won",
  closed: "won",
};

/** Maps old or unknown stage names onto a stage the board shows. */
export function normalizeStage(stage: string | null | undefined): Stage {
  const s = (stage ?? "new").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if ((STAGES as readonly string[]).includes(s)) return s as Stage;
  return OLD_NAMES[s] ?? "new";
}
