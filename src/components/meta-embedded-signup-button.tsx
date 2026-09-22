// "Connect with Facebook" button for Meta WhatsApp Embedded Signup.
// Loads the Facebook JS SDK on demand, opens FB.login with the configured
// Tech Provider config_id, then hands the returned auth code + selected
// WABA/phone to the server for exchange.
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Loader2, Facebook, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import {
  getEmbeddedSignupConfig,
  exchangeEmbeddedSignup,
} from "@/lib/meta-embedded-signup.functions";

interface FacebookSdk {
  init(options: { appId: string; autoLogAppEvents?: boolean; xfbml?: boolean; version: string }): void;
  login(
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

function loadFbSdk(appId: string, version: string): Promise<void> {
  return new Promise((resolve) => {
    if (window.FB) return resolve();
    window.fbAsyncInit = () => {
      window.FB?.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve();
    };
    const id = "facebook-jssdk";
    if (document.getElementById(id)) return;
    const script = document.createElement("script");
    script.id = id;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.src = `https://connect.facebook.net/en_US/sdk.js`;
    document.body.appendChild(script);
  });
}

export function MetaEmbeddedSignupButton({
  onConnected,
  label = "Connect with Meta",
  size = "default",
  className = "",
  showConfigWarning = true,
}: {
  onConnected?: () => void;
  label?: string;
  size?: "default" | "sm" | "lg";
  className?: string;
  showConfigWarning?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const sessionData = useRef<{ waba_id?: string; phone_number_id?: string }>({});
  const qc = useQueryClient();
  const exchange = useServerFn(exchangeEmbeddedSignup);

  const { data: cfg, isLoading } = useQuery({
    queryKey: ["meta-es-config"],
    queryFn: () => getEmbeddedSignupConfig(),
    staleTime: 60_000,
  });

  // Listen for the WABA/phone selection event Meta posts from the popup.
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (!event.origin.endsWith("facebook.com")) return;
      try {
        const msg = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (msg?.type === "WA_EMBEDDED_SIGNUP" && (msg?.event === "FINISH" || msg?.data?.waba_id)) {
          sessionData.current = {
            waba_id: msg?.data?.waba_id,
            phone_number_id: msg?.data?.phone_number_id,
          };
        }
      } catch {
        /* not our message */
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  const handleClick = async () => {
    if (!cfg?.configured || !cfg.appId || !cfg.configId) {
      toast.error("Meta Embedded Signup not configured", {
        description: "Platform credentials (META_APP_ID and META_CONFIG_ID) are missing. Check Advanced Setup below.",
      });
      return;
    }
    setBusy(true);
    try {
      await loadFbSdk(cfg.appId, cfg.graphVersion);
      const FB = window.FB;
      if (!FB) throw new Error("Facebook SDK failed to load");

      const response = await new Promise<{ authResponse?: { code?: string } }>((resolve) => {
        FB.login(
          (r) => resolve(r),
          {
            config_id: cfg.configId,
            response_type: "code",
            override_default_response_type: true,
            extras: {
              setup: {},
              featureType: "whatsapp_business_app_onboarding",
              sessionInfoVersion: "3",
            },
          },
        );
      });

      const code = response?.authResponse?.code;
      if (!code) {
        toast.message("Meta signup cancelled or closed");
        return;
      }

      toast.loading("Connecting WhatsApp Business account...", { id: "meta-connect" });
      const result = await exchange({
        data: {
          code,
          waba_id: sessionData.current.waba_id ?? null,
          phone_number_id: sessionData.current.phone_number_id ?? null,
        },
      });

      toast.success(`WhatsApp Connected: ${result.verified_name ?? result.business_name ?? result.display_phone_number ?? "Business Account"}`, { id: "meta-connect" });
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["wa-cloud-status"] });
      qc.invalidateQueries({ queryKey: ["integration-health"] });
      onConnected?.();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "An unexpected error occurred";
      toast.error("Embedded Signup failed", {
        id: "meta-connect",
        description: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        size={size}
        onClick={handleClick}
        disabled={busy || isLoading || !cfg?.configured}
        className={`bg-[#1877F2] text-white hover:bg-[#1877F2]/90 font-medium shadow-sm transition-all ${className}`}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Facebook className="mr-2 h-4 w-4 fill-white" />}
        {busy ? "Connecting..." : label}
      </Button>
      {!isLoading && !cfg?.configured && showConfigWarning && (
        <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Meta Embedded Signup requires META_APP_ID, META_APP_SECRET and META_CONFIG_ID. Set these in environment variables or use the Advanced Manual Setup below.
        </p>
      )}
    </div>
  );
}
