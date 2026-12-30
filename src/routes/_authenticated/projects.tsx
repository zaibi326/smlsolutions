import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listProjects,
  upsertProject,
  deleteProject,
  listProjectTasks,
  upsertProjectTask,
  deleteProjectTask,
  reopenProject,
} from "@/lib/projects.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, CheckCircle2, Circle, Loader2, FolderKanban } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => ({ meta: [{ title: "Projects — SML Solutions" }] }), component: ProjectsPage });

const STATUS_COLORS: Record<string, string> = {
  planning: "bg-slate-500/15 text-slate-300",
  active: "bg-emerald-500/15 text-emerald-300",
  on_hold: "bg-amber-500/15 text-amber-300",
  completed: "bg-blue-500/15 text-blue-300",
};
const PRIORITY_COLORS: Record<string, string> = {
  low: "bg-muted text-muted-foreground",
  medium: "bg-blue-500/15 text-blue-300",
  high: "bg-orange-500/15 text-orange-300",
  urgent: "bg-red-500/15 text-red-300",
};

function ProjectsPage() {
  const list = useServerFn(listProjects);
  const save = useServerFn(upsertProject);
  const del = useServerFn(deleteProject);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["projects"], queryFn: () => list() });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const projects = data?.projects ?? [];
  const selected = projects.find((p: any) => p.id === selectedId);

  const onSave = async (form: any) => {
    try {
      await save({ data: form });
      toast.success("Project saved");
      setOpen(false);
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["projects"] });
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const onDelete = async (id: string) => {
    if (!confirm("Delete this project?")) return;
    await del({ data: { id } });
    toast.success("Deleted");
    if (selectedId === id) setSelectedId(null);
    qc.invalidateQueries({ queryKey: ["projects"] });
  };

  return (
    <div className="flex h-full">
      <div className="flex-1 overflow-auto p-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold flex items-center gap-2">
              <FolderKanban className="h-6 w-6 text-primary" /> Projects
            </h1>
            <p className="text-sm text-muted-foreground">Operations & client delivery tracker</p>
          </div>
          <Button onClick={() => { setEditing(null); setOpen(true); }}>
            <Plus className="mr-2 h-4 w-4" /> New project
          </Button>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : projects.length === 0 ? (
          <Card className="p-12 text-center">
            <FolderKanban className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">No projects yet. Create your first one.</p>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p: any) => (
              <Card
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`cursor-pointer p-4 transition hover:border-primary/50 ${selectedId === p.id ? "border-primary" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-medium truncate flex-1">{p.name}</h3>
                  <Badge className={PRIORITY_COLORS[p.priority]}>{p.priority}</Badge>
                </div>
                {p.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{p.description}</p>}
                <div className="mt-3 flex items-center justify-between">
                  <Badge variant="outline" className={STATUS_COLORS[p.status]}>{p.status.replace("_", " ")}</Badge>
                  {p.due_date && <span className="text-xs text-muted-foreground">{p.due_date}</span>}
                </div>
                <div className="mt-2 flex justify-end gap-1">
                  <button className="text-xs text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); setEditing(p); setOpen(true); }}>Edit</button>
                  <button className="text-xs text-destructive hover:underline" onClick={(e) => { e.stopPropagation(); onDelete(p.id); }}>Delete</button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <aside className="hidden w-96 shrink-0 overflow-auto border-l border-border bg-card p-5 lg:block">
          <ProjectTasks key={selected.id} project={selected} />
        </aside>
      )}

      <ProjectDialog
        open={open}
        onOpenChange={(v: boolean) => { setOpen(v); if (!v) setEditing(null); }}
        initial={editing}
        onSubmit={onSave}
      />
    </div>
  );
}

function ProjectDialog({ open, onOpenChange, initial, onSubmit }: any) {
  const [form, setForm] = useState<any>({
    name: "", description: "", status: "planning", priority: "medium", due_date: "",
  });
  // sync when editing changes
  if (initial && form.id !== initial.id) {
    setForm({
      id: initial.id,
      name: initial.name ?? "",
      description: initial.description ?? "",
      status: initial.status ?? "planning",
      priority: initial.priority ?? "medium",
      due_date: initial.due_date ?? "",
    });
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{initial ? "Edit project" : "New project"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input placeholder="Project name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Textarea placeholder="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="planning">Planning</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="on_hold">On hold</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
              </SelectContent>
            </Select>
            <Select value={form.priority} onValueChange={(v) => setForm({ ...form, priority: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Input type="date" value={form.due_date ?? ""} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => onSubmit({ ...form, due_date: form.due_date || null })} disabled={!form.name.trim()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ProjectTasks({ project }: { project: any }) {
  const list = useServerFn(listProjectTasks);
  const save = useServerFn(upsertProjectTask);
  const del = useServerFn(deleteProjectTask);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["project-tasks", project.id],
    queryFn: () => list({ data: { project_id: project.id } }),
  });
  const [title, setTitle] = useState("");
  const tasks = data?.tasks ?? [];

  const add = async () => {
    if (!title.trim()) return;
    await save({ data: { project_id: project.id, title: title.trim(), status: "todo" } });
    setTitle("");
    qc.invalidateQueries({ queryKey: ["project-tasks", project.id] });
  };
  const toggle = async (t: any) => {
    await save({ data: { id: t.id, project_id: project.id, title: t.title, status: t.status === "done" ? "todo" : "done" } });
    qc.invalidateQueries({ queryKey: ["project-tasks", project.id] });
  };
  const remove = async (id: string) => {
    await del({ data: { id } });
    qc.invalidateQueries({ queryKey: ["project-tasks", project.id] });
  };

  return (
    <div>
      <h3 className="font-display text-lg font-semibold">{project.name}</h3>
      <p className="mb-4 text-xs text-muted-foreground">{tasks.length} tasks</p>
      <div className="mb-3 flex gap-2">
        <Input placeholder="Add a task…" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <Button size="sm" onClick={add}>Add</Button>
      </div>
      <ul className="space-y-1">
        {tasks.map((t: any) => (
          <li key={t.id} className="group flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5">
            <button onClick={() => toggle(t)} className="text-muted-foreground hover:text-primary">
              {t.status === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Circle className="h-4 w-4" />}
            </button>
            <span className={`flex-1 text-sm ${t.status === "done" ? "line-through text-muted-foreground" : ""}`}>{t.title}</span>
            <button onClick={() => remove(t.id)} className="opacity-0 group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5 text-destructive" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
