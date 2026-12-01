import { requireUser } from "@/server/auth";
import { listProjects } from "@/server/queries";
import { TemplateList } from "@/components/projects/template-list";

export const metadata = { title: "Modèles" };

export default async function TemplatesPage() {
  const user = await requireUser();
  const templates = await listProjects(user, { templates: true });
  return <TemplateList templates={templates.map((t) => ({ id: t.id, code: t.code, name: t.name, taskCount: t.taskCount }))} canUse={["ADMIN", "PM"].includes(user.role)} />;
}
