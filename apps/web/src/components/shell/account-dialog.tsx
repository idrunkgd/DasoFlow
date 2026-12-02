"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { KeyRound, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const GROUP: Record<string, string> = { ADMIN: "Administrateur", PM: "Utilisateur", TEAM_LEADER: "Team Leader", COLLABORATOR: "Collaborateur", VIEWER: "Lecteur", EXTERNAL: "Client externe" };

/** « Mon compte » : identité, groupe et changement de son propre mot de passe. */
export function AccountDialog({ open, onOpenChange, user }: { open: boolean; onOpenChange: (o: boolean) => void; user: { name: string; email: string; role: string } }) {
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const mismatch = f.confirm.length > 0 && f.next !== f.confirm;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    setBusy(true);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: f.current, newPassword: f.next }) });
    setBusy(false);
    if (!r.ok) return toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Modification impossible");
    toast.success("Mot de passe modifié. Vos autres sessions ont été fermées.");
    setF({ current: "", next: "", confirm: "" });
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/25 z-50" />
        <Dialog.Content className="fixed left-1/2 top-[14%] -translate-x-1/2 w-[420px] max-w-[94vw] z-50 panel shadow-[var(--shadow-pop)] p-5 animate-in">
          <div className="flex items-start justify-between mb-3">
            <div>
              <Dialog.Title className="font-semibold text-[15px]">Mon compte</Dialog.Title>
              <Dialog.Description className="text-[12.5px] text-muted mt-0.5">
                {user.name} · {user.email} · {GROUP[user.role] ?? user.role}
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn-icon" aria-label="Fermer">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <form className="space-y-2.5" onSubmit={submit}>
            <h3 className="font-medium text-[13px] flex items-center gap-1.5">
              <KeyRound className="size-3.5" /> Changer mon mot de passe
            </h3>
            <label className="block">
              <span className="label">Mot de passe actuel</span>
              <input className="input w-full" type="password" autoComplete="current-password" aria-label="Mot de passe actuel" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
            </label>
            <label className="block">
              <span className="label">Nouveau mot de passe</span>
              <input className="input w-full" type="password" autoComplete="new-password" aria-label="Nouveau mot de passe" required value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
              <span className="text-[11px] text-muted">10 caractères minimum, avec des lettres et des chiffres.</span>
            </label>
            <label className="block">
              <span className="label">Confirmer le nouveau mot de passe</span>
              <input className="input w-full" type="password" autoComplete="new-password" aria-label="Confirmer le nouveau mot de passe" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} aria-invalid={mismatch} />
              {mismatch && <span className="text-[11px] text-danger">Les deux saisies ne correspondent pas.</span>}
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close className="btn-ghost" type="button">
                Annuler
              </Dialog.Close>
              <button className="btn-primary" type="submit" disabled={busy || mismatch || !f.current || !f.next}>
                Enregistrer
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
