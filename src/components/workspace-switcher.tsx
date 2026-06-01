import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ChevronsUpDown, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listMyWorkspaces } from "@/lib/workspace.functions";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "inboxly:active_workspace";

export function getActiveWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function WorkspaceSwitcher() {
  const fetchWorkspaces = useServerFn(listMyWorkspaces);
  const { data } = useQuery({
    queryKey: ["my-workspaces"],
    queryFn: () => fetchWorkspaces(),
    staleTime: 60_000,
  });
  const workspaces = data?.workspaces ?? [];
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const stored = getActiveWorkspaceId();
    if (stored && workspaces.some((w) => w.owner_id === stored)) {
      setActive(stored);
    } else if (workspaces.length > 0) {
      setActive(workspaces[0].owner_id);
    }
  }, [workspaces]);

  const select = (id: string) => {
    setActive(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent("workspace:changed", { detail: { id } }));
  };

  if (workspaces.length <= 1) return null;

  const current = workspaces.find((w) => w.owner_id === active) ?? workspaces[0];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2 max-w-[220px]">
          <Building2 className="h-4 w-4 shrink-0" />
          <span className="truncate text-xs">{current.name}</span>
          <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs">Switch workspace</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {workspaces.map((w) => (
          <DropdownMenuItem
            key={w.owner_id}
            onClick={() => select(w.owner_id)}
            className="flex items-start gap-2"
          >
            <Check
              className={cn(
                "mt-1 h-3.5 w-3.5",
                w.owner_id === active ? "opacity-100" : "opacity-0",
              )}
            />
            <div className="flex-1 min-w-0">
              <div className="truncate text-sm">{w.name}</div>
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {w.role}
              </div>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
