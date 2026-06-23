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

declare global {
  interface Window {
    FB?: any;
    fbAsyncInit?: () => void;
  }
}

function loadFbSdk(appId: string, version: string): Promise<void> {
  return new Promise((resolve) => {
    if (window.FB) return resolve();
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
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

export function MetaEmbeddedSignupButton({ onConnected }: { onConnected?: () => void }) {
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
      if (typeof event.data !== "string") return;
      if (!event.origin.endsWith("facebook.com")) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg?.type === "WA_EMBEDDED_SIGNUP" && msg?.event === "FINISH") {
          sessionData.current = {
            waba_id: msg?.data?.waba_id,
            phone_number_id: msg?.data?.phone_number_id,
          };
        }
      } catch { /* not our message */ }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  const handleClick = async () => {
    if (!cfg?.configured || !cfg.appId || !cfg.configId) {
      toast.error("Meta Embedded Signup not configured", {
        description: "Ask your admin to add META_APP_ID, META_APP_SECRET and META_CONFIG_ID.",
      });
      return;
    }
    setBusy(true);
    try {
      await loadFbSdk(cfg.appId, cfg.graphVersion);
      const FB = window.FB;
      if (!FB) throw new Error("Facebook SDK failed to load");

      const response: any = await new Promise((resolve) => {
        FB.login(
          (r: any) => resolve(r),
          {
            config_id: cfg.configId,
            response_type: "code",
            override_default_response_type: true,
            extras: { setup: {}, version: "v3", featureType: "whatsapp_business_app_onboarding" },
          },
        );
      });

      const code = response?.authResponse?.code;
      if (!code) {
        toast.message("Embedded Signup cancelled");
        return;
      }

      const result = await exchange({
        data: {
          code,
          waba_id: sessionData.current.waba_id ?? null,
          phone_number_id: sessionData.current.phone_number_id ?? null,
        },
      });
      toast.success(`Connected: ${result.business_name ?? result.display_phone_number ?? "WhatsApp"}`);
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["integration-health"] });
      onConnected?.();
    } catch (e: any) {
      toast.error("Embedded Signup failed", { description: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        onClick={handleClick}
        disabled={busy || isLoading || !cfg?.configured}
        className="bg-[#1877F2] text-white hover:bg-[#1877F2]/90"
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Facebook className="mr-2 h-4 w-4" />}
        Connect with Facebook
      </Button>
      {!isLoading && !cfg?.configured && (
        <p className="flex items-start gap-1 text-xs text-amber-600">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          Embedded Signup needs META_APP_ID, META_APP_SECRET and META_CONFIG_ID secrets. Use Manual Setup below for now.
        </p>
      )}
    </div>
  );
}
