import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "manager" | "sales" | "member";

export function useRole() {
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { if (active) { setRoles([]); setLoading(false); } return; }
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
      if (active) {
        setRoles((data ?? []).map((r: any) => r.role as AppRole));
        setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  return {
    roles,
    loading,
    isAdmin: roles.includes("admin"),
    isManager: roles.includes("manager") || roles.includes("admin"),
    hasAny: (need: AppRole[]) => need.some((r) => roles.includes(r)),
  };
}

export function RoleGate({
  roles: required,
  fallback,
  children,
}: { roles: AppRole[]; fallback?: React.ReactNode; children: React.ReactNode }) {
  const { hasAny, loading } = useRole();
  if (loading) return null;
  if (!hasAny(required)) {
    return (
      <>{fallback ?? (
        <div className="p-8 text-center text-muted-foreground">
          <p className="text-sm">Access restricted. Required role: {required.join(" or ")}</p>
        </div>
      )}</>
    );
  }
  return <>{children}</>;
}
