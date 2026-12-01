import { Gantt } from "@/components/gantt/gantt";

export const metadata = { title: "Liste" };

/** Liste hiérarchique : même grille éditable que le Gantt, sans la partie temporelle. */
export default function ListPage() {
  return <Gantt withTimeline={false} />;
}
