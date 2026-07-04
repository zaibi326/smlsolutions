import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Copy, Check, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";

export const Route = createFileRoute("/connect")({
  head: () => ({
    meta: [
      { title: "Connect your AI assistant — SML Solutions" },
      {
        name: "description",
        content:
          "Connect ChatGPT or Claude to your SML Solutions workspace using the built-in MCP server.",
      },
      { property: "og:title", content: "Connect your AI assistant — SML Solutions" },
      {
        property: "og:description",
        content:
          "Give ChatGPT or Claude secure access to your contacts, appointments and projects.",
      },
      { property: "og:type", content: "website" },
    ],
  }),
  component: ConnectPage,
});

function ConnectPage() {
  const [mcpUrl, setMcpUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMcpUrl(new URL("/mcp", window.location.origin).toString());
  }, []);

  async function copy() {
    if (!mcpUrl) return;
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopied(true);
      toast.success("MCP URL copied");
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy — select and copy manually.");
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <Link
          to="/"
          className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <h1 className="font-display text-4xl font-semibold tracking-tight">
          Connect your AI assistant
        </h1>
        <p className="mt-3 text-base text-muted-foreground">
          Give ChatGPT or Claude secure access to your SML Solutions workspace. The
          assistant can look up contacts, create leads, check appointments and read
          project status — acting as you, using your permissions.
        </p>

        <Card className="mt-8 p-6">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Your MCP server URL
          </div>
          <div className="mt-2 flex items-stretch gap-2">
            <code className="flex-1 truncate rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm">
              {mcpUrl || "…"}
            </code>
            <Button onClick={copy} disabled={!mcpUrl} className="gap-2">
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            You'll paste this URL into your assistant's connector settings below.
            You'll be asked to sign in and approve access the first time.
          </p>
        </Card>

        <section className="mt-10">
          <h2 className="font-display text-2xl font-semibold">Connect ChatGPT</h2>
          <ol className="mt-4 space-y-3 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">1.</span> Open{" "}
              <a
                className="text-primary underline underline-offset-4"
                href="https://chatgpt.com/#settings/Connectors/Advanced"
                target="_blank"
                rel="noreferrer"
              >
                ChatGPT → Settings → Connectors → Advanced
              </a>{" "}
              and turn on <span className="font-medium text-foreground">Developer mode</span>
              . Read the risk notice shown there before enabling.
            </li>
            <li>
              <span className="font-medium text-foreground">2.</span> Back in a chat,
              open the composer's <span className="font-medium text-foreground">"+"</span>{" "}
              menu and enable <span className="font-medium text-foreground">Developer mode</span>.
            </li>
            <li>
              <span className="font-medium text-foreground">3.</span> Click{" "}
              <span className="font-medium text-foreground">Add sources</span>, then{" "}
              <span className="font-medium text-foreground">Connect more</span>.
            </li>
            <li>
              <span className="font-medium text-foreground">4.</span> Name the
              connector (for example, "SML Solutions") and paste the MCP URL above.
            </li>
            <li>
              <span className="font-medium text-foreground">5.</span> Ask ChatGPT to
              use it — e.g. "Show my upcoming appointments from SML Solutions."
            </li>
          </ol>
        </section>

        <section className="mt-10">
          <h2 className="font-display text-2xl font-semibold">Connect Claude</h2>
          <ol className="mt-4 space-y-3 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">1.</span> Open{" "}
              <a
                className="text-primary underline underline-offset-4"
                href="https://claude.ai/customize/connectors?modal=add-custom-connector"
                target="_blank"
                rel="noreferrer"
              >
                Claude → Custom connectors → Add
              </a>
              .
            </li>
            <li>
              <span className="font-medium text-foreground">2.</span> Name the
              connector (for example, "SML Solutions") and paste the MCP URL above.
            </li>
            <li>
              <span className="font-medium text-foreground">3.</span> Enable the
              connector from the chat composer, then ask Claude to use it — e.g.
              "Create a new lead in SML Solutions with phone +92 300 1234567."
            </li>
          </ol>
        </section>

        <p className="mt-10 text-xs text-muted-foreground">
          The assistant only ever sees what your account can see. You can revoke
          access anytime from your assistant's connector settings.
        </p>
      </div>
    </main>
  );
}
