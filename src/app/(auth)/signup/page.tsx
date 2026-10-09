"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEnvelope, faLock, faUser, faArrowRight, faInbox, faLayerGroup } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert, authInputClass } from "@/components/auth/AuthShell";
import { ResendVerification } from "@/components/auth/ResendVerification";

const MIN_LENGTH = 12;

interface SignupService {
  name: string;
  slug: string;
  description: string | null;
}

function SignupForm() {
  // Service-specific signup links look like /signup?service=<slug>
  const serviceSlug = useSearchParams().get("service");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [service, setService] = useState<SignupService | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  useEffect(() => {
    const query = serviceSlug !== null ? `?${new URLSearchParams({ service: serviceSlug })}` : "";
    fetch(`/api/v1/auth/signup${query}`)
      .then((res) => res.json())
      .then((data) => {
        setService(data.service ?? null);
        setServiceError(data.serviceError ?? null);
        setEnabled(Boolean(data.enabled));
      })
      .catch(() => setEnabled(false));
  }, [serviceSlug]);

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
      const res = await fetch("/api/v1/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, ...(service ? { serviceSlug: service.slug } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Signup failed");
      setPassword("");
      setConfirm("");
      setSentMessage(data.message);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (enabled === null) {
    return (
      <AuthShell subtitle="Create your account">
        <p className="text-center text-sm text-slate-400">Loading…</p>
      </AuthShell>
    );
  }

  if (!enabled) {
    return (
      <AuthShell subtitle="Create your account">
        <AuthAlert tone="error">Account signup is currently disabled. Contact an administrator for an invite.</AuthAlert>
        <p className="text-center text-xs text-slate-400">
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Back to sign in
          </Link>
        </p>
      </AuthShell>
    );
  }

  if (serviceError) {
    return (
      <AuthShell subtitle="Create your account">
        <AuthAlert tone="error">{serviceError}</AuthAlert>
        <p className="text-center text-xs text-slate-400">
          <Link href="/signup" className="text-indigo-400 hover:text-indigo-300">
            Sign up without a service
          </Link>
          {" · "}
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Back to sign in
          </Link>
        </p>
      </AuthShell>
    );
  }

  if (sentMessage) {
    return (
      <AuthShell subtitle="One more step: verify your email.">
        <div className="space-y-4 text-center">
          <FontAwesomeIcon icon={faInbox} className="h-10 w-10 text-indigo-400" />
          <p className="text-sm text-slate-300">{sentMessage}</p>
          {service && (
            <p className="text-xs text-slate-400">
              Once you verify, your account will have access to <strong className="text-slate-200">{service.name}</strong>.
            </p>
          )}
          <p className="text-xs text-slate-500">
            The link expires in 24 hours. Didn&apos;t get it? Check your spam folder or send another.
          </p>
        </div>
        <ResendVerification email={email} />
        <p className="text-center text-xs text-slate-400">
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Back to sign in
          </Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      subtitle={
        service
          ? `Create an account to get API access to ${service.name}.`
          : "Create an account to manage API tokens for your services."
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && <AuthAlert tone="error">{errorMsg}</AuthAlert>}

        {service && (
          <div>
            <label htmlFor="signup-service" className="block text-xs font-semibold text-slate-300 mb-1">
              Service
            </label>
            <div className="relative">
              <FontAwesomeIcon icon={faLayerGroup} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="signup-service"
                type="text"
                disabled
                value={service.name}
                title={service.description ?? service.slug}
                className={`${authInputClass} cursor-not-allowed opacity-70`}
              />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Access to this service is added to your new account.</p>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">Name</label>
          <div className="relative">
            <FontAwesomeIcon icon={faUser} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              required
              maxLength={100}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={authInputClass}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address</label>
          <div className="relative">
            <FontAwesomeIcon icon={faEnvelope} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={authInputClass}
            />
          </div>
        </div>

        {[
          { label: "Password", value: password, set: setPassword },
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
          <span>Create Account</span>
          <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
        </Button>
        <p className="text-center text-xs text-slate-400">
          Already have an account?{" "}
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}
