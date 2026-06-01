import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const DEFAULT_TASKS = [
  "Kickoff call",
  "Requirements gathering",
  "Account & environment setup",
  "Build / configure",
  "QA & client review",
  "Handoff & training",
];

export const createProjectFromTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    name: z.string().min(1).max(120),
    contact_id: z.string().uuid().optional(),
    due_date: z.string().nullable().optional(),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
    tasks: z.array(z.string().min(1).max(140)).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: project, error } = await supabase.from("projects").insert({
      name: data.name,
      owner_id: userId,
      contact_id: data.contact_id ?? null,
      due_date: data.due_date ?? null,
      priority: data.priority,
      status: "planning",
    }).select("id").single();
    if (error || !project) throw new Error(error?.message ?? "Failed to create project");

    const titles = data.tasks?.length ? data.tasks : DEFAULT_TASKS;
    const taskRows = titles.map((title) => ({
      project_id: project.id, owner_id: userId, title, status: "todo",
    }));
    const { error: tErr } = await supabase.from("project_tasks").insert(taskRows);
    if (tErr) throw new Error(tErr.message);
    return { id: project.id };
  });
