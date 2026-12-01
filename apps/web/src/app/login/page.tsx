import { redirect } from "next/navigation";
import { DasolabsMark } from "@/components/brand";
import { getSessionUser } from "@/server/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSessionUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="min-h-screen grid lg:grid-cols-[1fr_480px] bg-bg">
      <section className="hidden lg:flex flex-col justify-between bg-[var(--ink)] text-[#F1F1F6] p-12 relative overflow-hidden">
        <div className="flex items-center gap-2.5">
          <DasolabsMark className="h-7 w-6 text-[#3434E8]" />
          <span className="text-lg font-semibold tracking-tight">
            Daso<span className="text-[#6b6bf0]">Flow</span>
          </span>
        </div>
        <div className="max-w-lg">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#9394a6] mb-4">A Dasolabs product</p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            From ideas
            <span className="inline-block text-[#3434E8] font-black mx-2 -skew-x-12">/</span>
            to execution.
          </h1>
          <p className="mt-4 text-[#c8c9d5] text-[15px] leading-relaxed">
            Mind Map, Gantt, Kanban et ressources sur un modèle de données unique, avec un moteur de planification déterministe pour vos projets industriels IT/OT.
          </p>
        </div>
        <svg className="absolute -right-24 -bottom-24 h-[420px] opacity-[0.06]" viewBox="0 0 400 500" fill="#F1F1F6" aria-hidden>
          <path d="M400,301.6V14.2c0-11.7-13.2-18.3-22.6-11.4c-40,29.2-68.7,72.9-78.4,123.4c-29.2-16.6-63-26.2-99-26.2C89.5,100,0,189.5,0,300s89.5,200,200,200s194.5-84.1,199.8-189.9c0.2-1,0.2-1.9,0.2-3V301.6z M200,413.5c-62.7,0-113.5-50.8-113.5-113.5S137.3,186.5,200,186.5S313.5,237.3,313.5,300S262.7,413.5,200,413.5z" />
        </svg>
        <p className="text-[11px] text-[#6b6d80]">© Dasolabs — Consulting & ingénierie IT/OT</p>
      </section>
      <section className="flex items-center justify-center p-8">
        <div className="w-full max-w-[340px]">
          <div className="lg:hidden mb-8 flex items-center gap-2">
            <DasolabsMark className="h-6 w-5 text-brand" />
            <span className="text-base font-semibold">
              Daso<span className="text-brand">Flow</span>
            </span>
          </div>
          <h2 className="text-xl font-semibold tracking-tight">Connexion</h2>
          <p className="text-muted mt-1 mb-6">Accédez à vos projets.</p>
          <LoginForm next={next && next.startsWith("/") && !next.startsWith("//") ? next : "/"} />
        </div>
      </section>
    </main>
  );
}
