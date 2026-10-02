"use client";

import { useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCopy,
  faCheck,
  faTriangleExclamation,
  faTerminal,
} from "@fortawesome/free-solid-svg-icons";

interface TokenRevealDialogProps {
  isOpen: boolean;
  onClose: () => void;
  tokenName: string;
  rawSecret: string;
  serviceSlug?: string;
}

export function TokenRevealDialog({
  isOpen,
  onClose,
  tokenName,
  rawSecret,
  serviceSlug = "fast-geo-ip",
}: TokenRevealDialogProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawSecret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback
    }
  };

  const curlExample = `curl -X POST http://localhost:3000/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -d '{"token": "${rawSecret}", "serviceSlug": "${serviceSlug}"}'`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="API Token Created Successfully"
      description={`Named: "${tokenName}"`}
    >
      <div className="space-y-4">
        {/* Warning Banner */}
        <div className="flex items-start space-x-3 rounded-lg bg-amber-950/60 border border-amber-800 p-3 text-xs text-amber-200">
          <FontAwesomeIcon icon={faTriangleExclamation} className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-300">Copy this secret key now.</span>
            <p className="mt-0.5 text-amber-200/90">
              For security, we store only a cryptographic SHA-256 hash. You will never be able to
              view this raw token again.
            </p>
          </div>
        </div>

        {/* Token Display Box */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Secret API Token
          </label>
          <div className="relative flex items-center">
            <input
              type="text"
              readOnly
              value={rawSecret}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 pr-24 text-xs font-mono text-emerald-400 focus:outline-none select-all"
            />
            <button
              onClick={handleCopy}
              className={`absolute right-1.5 flex items-center space-x-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                copied
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white"
              }`}
            >
              {copied ? (
                <>
                  <FontAwesomeIcon icon={faCheck} className="h-3.5 w-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faCopy} className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Integration snippet */}
        <div>
          <div className="flex items-center text-xs font-medium text-slate-400 mb-1.5">
            <FontAwesomeIcon icon={faTerminal} className="h-3.5 w-3.5 mr-1.5 text-indigo-400" />
            <span>Test Validation Command</span>
          </div>
          <pre className="rounded-lg bg-slate-950 p-3 text-[11px] font-mono text-slate-300 overflow-x-auto border border-slate-800">
            {curlExample}
          </pre>
        </div>

        <div className="pt-2 flex justify-end">
          <Button onClick={onClose} variant="primary" size="md">
            I Have Saved My Secret Key
          </Button>
        </div>
      </div>
    </Modal>
  );
}
