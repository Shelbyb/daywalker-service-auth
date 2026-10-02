"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faLock,
  faCircleCheck,
  faCircleExclamation,
  faCircleUser,
  faRightFromBracket,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { MfaCard } from "@/components/account/MfaCard";

interface Profile {
  email: string;
  name?: string | null;
  role: "ADMIN" | "USER";
}

const MIN_LENGTH = 12;

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white focus:border-indigo-500 focus:outline-none";

export default function AccountPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);
  const [nameMsg, setNameMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [isSigningOutAll, setIsSigningOutAll] = useState(false);
  const [lowRecovery, setLowRecovery] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    fetch("/api/v1/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          setProfile(data.user);
          setNameDraft(data.user.name || "");
        }
      })
      .catch(() => setProfile(null));
    setLowRecovery(new URLSearchParams(window.location.search).get("recovery") === "low");
  }, []);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingName(true);
    setNameMsg(null);
    try {
      const res = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nameDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update name");
      setProfile((p) => (p ? { ...p, name: data.user.name } : p));
      setNameMsg({ tone: "success", text: "Name updated." });
      router.refresh();
    } catch (err: any) {
      setNameMsg({ tone: "error", text: err.message });
    } finally {
      setIsSavingName(false);
    }
  };

  const handleSignOutEverywhere = async () => {
    if (!confirm("Sign out of all devices, including this one?")) return;
    setIsSigningOutAll(true);
    await fetch("/api/v1/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    router.push("/login");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (newPassword !== confirmPassword) {
      setErrorMsg("New password and confirmation do not match");
      return;
    }
    if (newPassword.length < MIN_LENGTH) {
      setErrorMsg(`New password must be at least ${MIN_LENGTH} characters`);
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/v1/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to change password");
      }
      setSuccessMsg("Your password has been updated. Other devices were signed out.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Account</h1>
        <p className="text-sm text-slate-400">Manage your profile and sign-in credentials.</p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FontAwesomeIcon icon={faCircleUser} className="h-5 w-5 text-indigo-400" />
              Profile
            </CardTitle>
          </div>
        </CardHeader>
        <form onSubmit={handleSaveName} className="space-y-4">
          {nameMsg && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                nameMsg.tone === "error"
                  ? "border-rose-800 bg-rose-950/80 text-rose-300"
                  : "border-emerald-800 bg-emerald-950/80 text-emerald-300"
              }`}
            >
              {nameMsg.text}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Display Name</label>
            <input
              value={nameDraft}
              maxLength={100}
              autoComplete="name"
              onChange={(e) => setNameDraft(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <dl className="grid grid-cols-3 gap-y-2 text-sm">
            <dt className="text-slate-400">Email</dt>
            <dd className="col-span-2 text-slate-200">{profile?.email || "—"}</dd>
            <dt className="text-slate-400">Role</dt>
            <dd className="col-span-2 text-slate-200">{profile?.role || "—"}</dd>
          </dl>
          <Button type="submit" isLoading={isSavingName} disabled={nameDraft.trim() === (profile?.name || "")}>
            Save Name
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FontAwesomeIcon icon={faLock} className="h-5 w-5 text-indigo-400" />
              Change Password
            </CardTitle>
            <CardDescription>
              Use at least {MIN_LENGTH} characters with a mix of upper and lower case letters, digits,
              and symbols.
            </CardDescription>
          </div>
        </CardHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-xs text-rose-300">
              <FontAwesomeIcon icon={faCircleExclamation} className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-800 bg-emerald-950/80 p-3 text-xs text-emerald-300">
              <FontAwesomeIcon icon={faCircleCheck} className="h-4 w-4 shrink-0" />
              {successMsg}
            </div>
          )}

          {[
            { label: "Current Password", value: currentPassword, set: setCurrentPassword, auto: "current-password" },
            { label: "New Password", value: newPassword, set: setNewPassword, auto: "new-password" },
            { label: "Confirm New Password", value: confirmPassword, set: setConfirmPassword, auto: "new-password" },
          ].map((field) => (
            <div key={field.label}>
              <label className="mb-1 block text-xs font-semibold text-slate-300">{field.label}</label>
              <div className="relative">
                <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  required
                  autoComplete={field.auto}
                  value={field.value}
                  onChange={(e) => field.set(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          ))}

          <Button type="submit" isLoading={isSaving}>
            Update Password
          </Button>
          <p className="text-[11px] text-slate-500">Changing your password signs out your other devices.</p>
        </form>
      </Card>

      {profile && <MfaCard isAdmin={profile.role === "ADMIN"} lowRecoveryCodes={lowRecovery} />}

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <FontAwesomeIcon icon={faRightFromBracket} className="h-5 w-5 text-indigo-400" />
              Sessions
            </CardTitle>
            <CardDescription>
              Signed in somewhere you don&apos;t recognise? Sign out every device at once.
            </CardDescription>
          </div>
        </CardHeader>
        <Button variant="outline" onClick={handleSignOutEverywhere} isLoading={isSigningOutAll}>
          Sign Out of All Devices
        </Button>
      </Card>
    </div>
  );
}
