import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listContacts from "./tools/list-contacts";
import createContact from "./tools/create-contact";
import listAppointments from "./tools/list-appointments";
import listProjects from "./tools/list-projects";
import getDashboardStats from "./tools/get-dashboard-stats";

// The OAuth issuer MUST be the direct Supabase host, not the .lovable.cloud proxy.
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "sml-solutions-mcp",
  title: "SML Solutions",
  version: "0.1.0",
  instructions:
    "Access your SML Solutions CRM: list and create contacts/leads, check upcoming appointments, list projects, and view dashboard stats. All actions run as the signed-in user with row-level security enforced.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listContacts, createContact, listAppointments, listProjects, getDashboardStats],
});
