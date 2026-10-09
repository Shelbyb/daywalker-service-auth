"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlug,
  faCircleCheck,
  faCircleExclamation,
  faCopy,
  faCheck,
  faRotate,
} from "@fortawesome/free-solid-svg-icons";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { TokenItem } from "./TokenTable";

interface ConnectResult {
  success: boolean;
  domain: string;
  message?: string;
  keys: { ok: boolean; url: string; keyIds: (string | null)[]; error?: string };
  allowlist?: string[];
  coveredBy?: string | null;
  setup: { install: string; init: string; initDigitalOcean: string; check: string; env: string[] };
}

interface ConnectServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: TokenItem | null;
  onTokenUpdated: (allowedOrigins: string[]) => void;
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2">
      <code className="overflow-x-auto whitespace-nowrap font-mono text-[11px] text-indigo-300">{text}</code>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="shrink-0 text-slate-500 hover:text-white"
        aria-label="Copy"
      >
        <FontAwesomeIcon icon={copied ? faCheck : faCopy} className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * Connect a calling service (e.g. sonalyze.daywalker.dev) to a token: shows the SDK setup
 * commands, verifies the domain publishes its signing key, and adds it to allowed callers.
 */
export function ConnectServiceModal({ isOpen, onClose, token, onTokenUpdated }: ConnectServiceModalProps) {
  const [domain, setDomain] = useState("");
  const [result, setResult] = useState<ConnectResult | null>(null);
  const [busy, setBusy] = useState<"verify" | "connect" | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (isOpen) {
      setDomain("");
      setResult(null);
      setErrorMsg("");
    }
  }, [isOpen, token?.id]);

  if (!token) return null;
  const serviceSlug = token.service?.slug ?? "<service-slug>";
  const host = domain.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];

  const run = async (action: "verify" | "connect") => {
    setBusy(action);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/tokens/${token.id}/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: host, action }),
      });
      const data = await res.json();
      if (!res.ok && !data.keys) throw new Error(data.message || "Request failed");
      setResult(data);
      if (action === "connect" && data.success && data.allowlist) onTokenUpdated(data.allowlist);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(null);
    }
  };

  const setup = result?.setup ?? {
    install: "npm install @shelbyb/daywalker-sdk",
    init: `npx daywalker init --domain ${host || "<your-domain>"} --service ${serviceSlug}`,
    initDigitalOcean: `npx daywalker init --domain ${host || "<your-domain>"} --service ${serviceSlug} --do-app <your-app-name>`,
    check: "npx daywalker check",
    env: [],
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Connect a Service"
      description={`Let a service call Daywalker with "${token.name}" from any host, using domain-signed requests.`}
    >
      <div className="space-y-5 text-xs">
        <div>
          <label className="mb-1 block font-semibold text-slate-300">Service domain</label>
          <input
            autoFocus
            placeholder="e.g. sonalyze.daywalker.dev"
            value={domain}
            onChange={(e) => {
              setDomain(e.target.value);
              setResult(null);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500">The public hostname the calling service is served from.</p>
        </div>

        <div className="space-y-2">
          <p className="font-semibold text-slate-300">1. In the service&apos;s repo, run:</p>
          <CopyLine text={setup.install} />
          <CopyLine text={setup.init} />
          <p className="text-[11px] text-slate-500">
            On DigitalOcean App Platform, add <code className="text-indigo-300">--do-app &lt;name&gt;</code> to set the
            secrets on the app automatically. Also set <code className="text-indigo-300">DAYWALKER_API_KEY</code> to this
            token. Then deploy.
          </p>
        </div>

        <div className="space-y-2">
          <p className="font-semibold text-slate-300">2. Verify and connect</p>
          {errorMsg && <div className="rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-rose-300">{errorMsg}</div>}
          {result && (
            <div
              className={`rounded-lg border p-3 ${
                result.keys.ok ? "border-emerald-800 bg-emerald-950/40 text-emerald-200" : "border-amber-800 bg-amber-950/40 text-amber-200"
              }`}
            >
              <div className="flex items-start gap-2">
                <FontAwesomeIcon icon={result.keys.ok ? faCircleCheck : faCircleExclamation} className="mt-0.5 h-3.5 w-3.5" />
                <div className="space-y-1">
                  <p>
                    {result.message ??
                      (result.keys.ok
                        ? `${result.domain} publishes ${result.keys.keyIds.length} signing key${result.keys.keyIds.length === 1 ? "" : "s"}.`
                        : `No signing key found at ${result.keys.url}: ${result.keys.error}`)}
                  </p>
                  {result.coveredBy && <p className="text-slate-300">Already allowed by: {result.coveredBy}</p>}
                  {result.allowlist && result.allowlist.length > 0 && (
                    <p className="text-slate-400">Allowed callers: {result.allowlist.join(", ")}</p>
                  )}
                </div>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={!host} isLoading={busy === "verify"} onClick={() => run("verify")}>
              <FontAwesomeIcon icon={faRotate} className="mr-1.5 h-3.5 w-3.5" />
              Verify connection
            </Button>
            <Button type="button" disabled={!host} isLoading={busy === "connect"} onClick={() => run("connect")}>
              <FontAwesomeIcon icon={faPlug} className="mr-1.5 h-3.5 w-3.5" />
              Add to allowed callers
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
