"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLock, faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert, authInputClass } from "@/components/auth/AuthShell";

const MIN_LENGTH = 12;

function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const isInvite = params.get("invite") === "1";

  const [status, setStatus] = useState<"checking" | "valid" | "invalid" | "done">("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!token) {
      setStatus("invalid");
      return;
    }
    fetch(`/api/v1/auth/password/reset?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        setEmail(data.email);
        setStatus("valid");
      })
      .catch((err) => {
        setErrorMsg(err.message || "This link is invalid or has expired.");
        setStatus("invalid");
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (password !== confirm) {
      setErrorMsg("Passwords do not match");
      return;
    }
    if (password.length < MIN_LENGTH) {
      setErrorMsg(`Password must be at least ${MIN_LENGTH} characters`);
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch("/api/v1/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to set password");
      setStatus("done");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const subtitle = isInvite
    ? "Welcome! Choose a password to activate your account."
    : "Choose a new password for your account.";

  if (status === "checking") {
    return (
      <AuthShell subtitle={subtitle}>
        <p className="text-center text-sm text-slate-400">Checking your link…</p>
      </AuthShell>
    );
  }

  if (status === "invalid") {
    return (
      <AuthShell subtitle={subtitle}>
        <AuthAlert tone="error">{errorMsg || "This link is invalid or has expired."}</AuthAlert>
        <p className="text-center text-xs text-slate-400">
          <Link href="/forgot-password" className="text-indigo-400 hover:text-indigo-300">
            Request a new link
          </Link>
        </p>
      </AuthShell>
    );
  }

  if (status === "done") {
    return (
      <AuthShell subtitle={subtitle}>
        <AuthAlert tone="success">Your password has been set. All previous sessions were signed out.</AuthAlert>
        <Link href="/login">
          <Button className="w-full">
            <span>Continue to Sign In</span>
            <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
          </Button>
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell subtitle={subtitle}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && <AuthAlert tone="error">{errorMsg}</AuthAlert>}
        <p className="text-xs text-slate-400">
          Account: <span className="font-medium text-slate-200">{email}</span>
        </p>
        {/* Hidden username field helps password managers save the right account */}
        <input type="email" value={email} autoComplete="username" readOnly hidden />
        {[
          { label: "New Password", value: password, set: setPassword },
          { label: "Confirm Password", value: confirm, set: setConfirm },
        ].map((f) => (
          <div key={f.label}>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{f.label}</label>
            <div className="relative">
              <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                required
                autoComplete="new-password"
                value={f.value}
                onChange={(e) => f.set(e.target.value)}
                className={authInputClass}
              />
            </div>
          </div>
        ))}
        <p className="text-[11px] text-slate-500">
          At least {MIN_LENGTH} characters, using three of: lowercase, uppercase, digits, symbols.
        </p>
        <Button type="submit" isLoading={isLoading} className="w-full">
          <span>{isInvite ? "Activate Account" : "Set New Password"}</span>
          <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
        </Button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
