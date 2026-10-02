"use client";

import { useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEnvelope, faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert, authInputClass } from "@/components/auth/AuthShell";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/password/forgot", {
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
    <AuthShell subtitle="Enter your account email and we'll send you a link to reset your password.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {message && <AuthAlert tone={message.tone}>{message.text}</AuthAlert>}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
          <div className="relative">
            <FontAwesomeIcon icon={faEnvelope} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={authInputClass}
            />
          </div>
        </div>
        <Button type="submit" isLoading={isLoading} className="w-full">
          <span>Send Reset Link</span>
          <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
        </Button>
        <p className="text-center text-xs text-slate-400">
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
