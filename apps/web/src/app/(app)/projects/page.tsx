import { requireUser } from "@/server/auth";
import { listProjects } from "@/server/queries";
import { ProjectsBrowser } from "@/components/projects/projects-browser";

export const metadata = { title: "Projets" };

export default async function ProjectsPage() {
  const user = await requireUser();
  const projects = await listProjects(user, { includeArchived: true });
  return <ProjectsBrowser initial={projects} canCreate={["ADMIN", "PM"].includes(user.role)} />;
}
