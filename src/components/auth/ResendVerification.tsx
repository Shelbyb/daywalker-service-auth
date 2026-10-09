"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEnvelope, faPaperPlane } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthAlert, authInputClass } from "@/components/auth/AuthShell";

/**
 * Re-send the email verification link. Shows an email field unless one is supplied.
 */
export function ResendVerification({ email: knownEmail }: { email?: string }) {
  const [email, setEmail] = useState(knownEmail ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Request failed");
      setMessage({ tone: "success", text: data.message });
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleResend} className="space-y-3">
      {message && <AuthAlert tone={message.tone}>{message.text}</AuthAlert>}
      {knownEmail === undefined && (
        <div className="relative">
          <FontAwesomeIcon icon={faEnvelope} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={authInputClass}
          />
        </div>
      )}
      <Button type="submit" variant="outline" isLoading={isLoading} className="w-full">
        <FontAwesomeIcon icon={faPaperPlane} className="mr-2 h-4 w-4" />
        <span>Resend verification email</span>
      </Button>
    </form>
  );
}
