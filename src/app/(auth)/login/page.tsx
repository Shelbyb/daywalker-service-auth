"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLock, faEnvelope, faArrowRight, faKey } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert, authInputClass } from "@/components/auth/AuthShell";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const finish = (data: { recoveryCodesRemaining?: number }) => {
    if (typeof data.recoveryCodesRemaining === "number" && data.recoveryCodesRemaining <= 3) {
      router.push("/account?recovery=low");
    } else {
      router.push("/");
    }
    router.refresh();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Login failed");
      }

      if (data.mfaRequired) {
        setMfaToken(data.mfaToken);
        setPassword("");
        return;
      }
      finish(data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/v1/auth/login/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mfaToken, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401 && /expired/i.test(data.message || "")) {
          setMfaToken(null);
          setCode("");
        }
        throw new Error(data.message || "Verification failed");
      }
      finish(data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (mfaToken) {
    return (
      <AuthShell subtitle="Enter the 6-digit code from your authenticator app, or one of your recovery codes.">
        <form onSubmit={handleMfa} className="space-y-4">
          {errorMsg && <AuthAlert tone="error">{errorMsg}</AuthAlert>}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Authentication Code</label>
            <div className="relative">
              <FontAwesomeIcon icon={faKey} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                required
                autoFocus
                inputMode="text"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${authInputClass} font-mono tracking-widest`}
              />
            </div>
          </div>
          <Button type="submit" isLoading={isLoading} className="w-full mt-2">
            <span>Verify &amp; Sign In</span>
            <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
          </Button>
          <button
            type="button"
            onClick={() => {
              setMfaToken(null);
              setCode("");
              setErrorMsg("");
            }}
            className="w-full text-center text-xs text-slate-400 hover:text-slate-200"
          >
            Use a different account
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell subtitle="Sign in to manage service entitlements, API tokens, and authorization.">
      <form onSubmit={handleLogin} className="space-y-4">
        {errorMsg && <AuthAlert tone="error">{errorMsg}</AuthAlert>}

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

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs font-semibold text-slate-300">Password</label>
            <Link href="/forgot-password" className="text-[11px] text-indigo-400 hover:text-indigo-300">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={authInputClass}
            />
          </div>
        </div>

        <Button type="submit" isLoading={isLoading} className="w-full mt-2">
          <span>Sign In to Dashboard</span>
          <FontAwesomeIcon icon={faArrowRight} className="ml-2 h-4 w-4" />
        </Button>
      </form>
    </AuthShell>
  );
}
