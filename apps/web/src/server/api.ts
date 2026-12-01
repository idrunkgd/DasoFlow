import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { WorkRuleError } from "@dasoflow/engine";
import { OpError } from "@/lib/ops";
import { AuthError } from "./auth";

/** Enveloppe commune des routes API : traduit les erreurs métier en réponses HTTP. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof OpError) return NextResponse.json({ error: e.message, code: e.code }, { status: 422 });
      if (e instanceof WorkRuleError) return NextResponse.json({ error: e.message, code: "WORK_RULE" }, { status: 422 });
      if (e instanceof ZodError) return NextResponse.json({ error: "Requête invalide", issues: e.issues }, { status: 400 });
      console.error(e);
      return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
  };
}
