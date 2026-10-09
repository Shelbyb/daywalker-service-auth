"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { AuthShell, AuthAlert } from "@/components/auth/AuthShell";
import { ResendVerification } from "@/components/auth/ResendVerification";

function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [status, setStatus] = useState<"verifying" | "done" | "invalid">("verifying");
  const [message, setMessage] = useState("");
  // The token is single-use; guard against React strict-mode double effects
  const submitted = useRef(false);

  useEffect(() => {
    if (submitted.current) return;
    submitted.current = true;
    if (!token) {
      setMessage("This verification link is missing its token.");
      setStatus("invalid");
      return;
    }
    fetch("/api/v1/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        setMessage(data.message);
        setStatus("done");
      })
      .catch((err) => {
        setMessage(err.message || "This verification link is invalid or has expired.");
        setStatus("invalid");
      });
  }, [token]);

  if (status === "verifying") {
    return (
      <AuthShell subtitle="Verifying your email address">
        <p className="text-center text-sm text-slate-400">Verifying your link…</p>
      </AuthShell>
    );
  }

  if (status === "done") {
    return (
      <AuthShell subtitle="Your email address is confirmed.">
        <AuthAlert tone="success">{message}</AuthAlert>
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
    <AuthShell subtitle="We couldn't verify that link.">
      <AuthAlert tone="error">{message}</AuthAlert>
      <p className="text-xs text-slate-400">Enter your email to get a new verification link.</p>
      <ResendVerification />
      <p className="text-center text-xs text-slate-400">
        <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmail />
    </Suspense>
  );
}
