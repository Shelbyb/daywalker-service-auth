"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

/**
 * Creates an application and opens its page, where its storefront is customized and previewed.
 */
export function CreateApplicationDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/applications", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ name: name.trim(), description: description.trim() || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not create the application");
      router.push(`/applications/${body.application.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the application");
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="New application" description="Its storefront is set up on its own page once it's created.">
      <form onSubmit={create} className="space-y-4">
        <label className="block text-xs font-semibold text-slate-300">
          Name
          <input className={inputClass} value={name} maxLength={100} required autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-xs font-semibold text-slate-300">
          Description (optional)
          <textarea className={inputClass} value={description} maxLength={500} rows={3} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()} isLoading={busy}>Create application</Button>
        </div>
      </form>
    </Modal>
  );
}
