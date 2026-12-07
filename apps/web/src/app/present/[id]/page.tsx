import { redirect } from "next/navigation";
import { Presenter } from "@/components/report/presenter";
import { getSessionUser } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rapport de statut — présentation" };

/** Présentation web du rapport de statut, hors de l'interface de l'application (nouvel onglet). */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ date?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const { date } = await searchParams;
  return <Presenter projectId={id} date={date} />;
}
