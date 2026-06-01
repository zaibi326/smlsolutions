import { createFileRoute } from "@tanstack/react-router";
import { runAppointmentReminders, runEscalations, runOverdueReminderWarnings } from "@/lib/appointment-reminders.server";


export const Route = createFileRoute("/api/public/hooks/run-appointment-reminders")({
  server: {
    handlers: {
      POST: async () => {
        try {
          const [reminders, escalations, overdue] = await Promise.all([
            runAppointmentReminders(),
            runEscalations(),
            runOverdueReminderWarnings(),
          ]);
          return new Response(
            JSON.stringify({ ok: true, ...reminders, ...escalations, ...overdue }),

            { headers: { "Content-Type": "application/json" } },
          );
        } catch (e) {
          return new Response(
            JSON.stringify({ ok: false, error: (e as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }
      },
    },
  },
});
