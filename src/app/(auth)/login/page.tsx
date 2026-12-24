"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLock, faEnvelope, faArrowRight, faKey, faMobileScreen } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert, authInputClass } from "@/components/auth/AuthShell";
import { ResendVerification } from "@/components/auth/ResendVerification";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaMethods, setMfaMethods] = useState<Array<"totp" | "sms">>([]);
  const [mfaMethod, setMfaMethod] = useState<"totp" | "sms">("totp");
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [smsAvailable, setSmsAvailable] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [infoMsg, setInfoMsg] = useState("");
  const [code, setCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [signupEnabled, setSignupEnabled] = useState(false);

  useEffect(() => {
    fetch("/api/v1/auth/signup")
      .then((res) => res.json())
      .then((data) => setSignupEnabled(Boolean(data.enabled)))
      .catch(() => setSignupEnabled(false));
  }, []);

  const finish = (data: { recoveryCodesRemaining?: number }) => {
    if (typeof data.recoveryCodesRemaining === "number" && data.recoveryCodesRemaining <= 3) {
      router.push("/account?recovery=low");
    } else {
      router.push("/dashboard");
    }
    router.refresh();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg("");
    setUnverifiedEmail(null);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.code === "EMAIL_NOT_VERIFIED") setUnverifiedEmail(email);
        throw new Error(data.message || "Login failed");
      }

      if (data.mfaRequired) {
        const methods: Array<"totp" | "sms"> = data.mfaMethods ?? ["totp"];
        setMfaToken(data.mfaToken);
        setMfaMethods(methods);
        setMfaMethod(methods.includes("totp") ? "totp" : "sms");
        setMaskedPhone(data.maskedPhone ?? null);
        setSmsAvailable(Boolean(data.smsAvailable));
        setSmsSent(false);
        setInfoMsg("");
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
        body: JSON.stringify({ mfaToken, code, method: mfaMethod }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401 && /expired/i.test(data.message || "")) resetMfa();
        throw new Error(data.message || "Verification failed");
      }
      finish(data);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const sendSmsCode = async () => {
    setIsSending(true);
    setErrorMsg("");
    setInfoMsg("");
    try {
      const res = await fetch("/api/v1/auth/login/mfa/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mfaToken }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not send code");
      setSmsSent(true);
      setInfoMsg(`Code sent to ${data.maskedPhone ?? maskedPhone ?? "your phone"}.`);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSending(false);
    }
  };

  const resetMfa = () => {
    setMfaToken(null);
    setCode("");
    setErrorMsg("");
    setInfoMsg("");
    setSmsSent(false);
  };

  if (mfaToken) {
    const subtitle =
      mfaMethod === "sms"
        ? smsAvailable
          ? `We'll text a code to ${maskedPhone ?? "your phone"}. You can also use a recovery code.`
          : "SMS codes are unavailable right now. Enter one of your recovery codes."
        : "Enter the 6-digit code from your authenticator app, or one of your recovery codes.";
    return (
      <AuthShell subtitle={subtitle}>
        <form onSubmit={handleMfa} className="space-y-4">
          {errorMsg && <AuthAlert tone="error">{errorMsg}</AuthAlert>}
          {infoMsg && <AuthAlert tone="success">{infoMsg}</AuthAlert>}

          {mfaMethods.length > 1 && (
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
              {(["totp", "sms"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMfaMethod(m);
                    setCode("");
                    setErrorMsg("");
                    setInfoMsg("");
                  }}
                  className={`rounded-md px-3 py-1.5 font-semibold ${
                    mfaMethod === m ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <FontAwesomeIcon icon={m === "totp" ? faKey : faMobileScreen} className="mr-1.5 h-3 w-3" />
                  {m === "totp" ? "Authenticator" : "Text message"}
                </button>
              ))}
            </div>
          )}

          {mfaMethod === "sms" && smsAvailable && (
            <Button type="button" variant="outline" className="w-full" isLoading={isSending} onClick={sendSmsCode}>
              <FontAwesomeIcon icon={faMobileScreen} className="mr-2 h-4 w-4" />
              {smsSent ? "Resend code" : `Text me a code${maskedPhone ? ` at ${maskedPhone}` : ""}`}
            </Button>
          )}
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
            onClick={resetMfa}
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

        {signupEnabled && (
          <p className="text-center text-xs text-slate-400">
            New here?{" "}
            <Link href="/signup" className="text-indigo-400 hover:text-indigo-300">
              Create an account
            </Link>
          </p>
        )}
      </form>
      {/* Outside the sign-in form: ResendVerification renders its own form */}
      {unverifiedEmail && <ResendVerification key={unverifiedEmail} email={unverifiedEmail} />}
    </AuthShell>
  );
}
