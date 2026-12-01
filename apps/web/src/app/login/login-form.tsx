"use client";

import { Loader2 } from "lucide-react";
import { useActionState } from "react";
import { loginAction } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, { error: null as string | null });
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      <div>
        <label className="label" htmlFor="email">
          Adresse e-mail
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required autoFocus className="input h-9" />
      </div>
      <div>
        <label className="label" htmlFor="password">
          Mot de passe
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="input h-9" />
      </div>
      {state.error && (
        <p role="alert" className="text-[12px] text-danger">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn-primary w-full h-9" disabled={pending}>
        {pending && <Loader2 className="size-3.5 animate-spin" />}
        Se connecter
      </button>
    </form>
  );
}
