import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Bookmark, ChevronDown, Plus, Trash2 } from "lucide-react";
import { listSavedViews, saveView, deleteSavedView } from "@/lib/saved-views.functions";
import { toast } from "sonner";

interface Props {
  scope: "inbox" | "pipeline" | "contacts";
  currentFilters: Record<string, any>;
  onApply: (filters: Record<string, any>) => void;
}

export function SavedViewsMenu({ scope, currentFilters, onApply }: Props) {
  const qc = useQueryClient();
  const fetchList = useServerFn(listSavedViews);
  const create = useServerFn(saveView);
  const del = useServerFn(deleteSavedView);

  const { data } = useQuery({
    queryKey: ["saved-views", scope],
    queryFn: () => fetchList({ data: { scope } }),
    staleTime: 30_000,
  });

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await create({ data: { scope, name: name.trim(), filters: currentFilters } });
      toast.success("View saved");
      setOpen(false);
      setName("");
      qc.invalidateQueries({ queryKey: ["saved-views", scope] });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await del({ data: { id } });
    qc.invalidateQueries({ queryKey: ["saved-views", scope] });
    toast.success("View deleted");
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1.5">
            <Bookmark className="h-3.5 w-3.5" />
            Views
            <ChevronDown className="h-3 w-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Saved views</DropdownMenuLabel>
          {(data?.views ?? []).length === 0 && (
            <div className="px-2 py-3 text-xs text-muted-foreground text-center">No saved views yet</div>
          )}
          {data?.views?.map((v: any) => (
            <DropdownMenuItem key={v.id} className="flex items-center justify-between gap-2" onSelect={(e) => { e.preventDefault(); onApply(v.filters); }}>
              <span className="truncate">{v.name}</span>
              <Trash2
                className="h-3.5 w-3.5 opacity-50 hover:opacity-100 hover:text-destructive"
                onClick={(e) => { e.stopPropagation(); handleDelete(v.id); }}
              />
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setOpen(true); }}>
            <Plus className="h-3.5 w-3.5 mr-2" /> Save current filters
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save view</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="My hot leads"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSave()}
            autoFocus
            maxLength={60}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving || !name.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
