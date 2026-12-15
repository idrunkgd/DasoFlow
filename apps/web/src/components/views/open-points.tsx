"use client";

import * as Tooltip from "@radix-ui/react-tooltip";
import {
  AlertTriangle,
  AlignLeft,
  FileText,
  CheckCircle2,
  Download,
  Filter,
  Link2,
  MessageCircleQuestion,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useProject } from "@/lib/client/store";
import {
  ageDays,
  isActive,
  isOverdue,
  OP_PRIORITY,
  OP_STATUS,
  OP_TYPES,
  opRef,
  type OpenPointDTO,
  type OpPriority,
  type OpStatus,
  type OpType,
} from "@/lib/open-points";
import { cn } from "@/lib/utils";

type Draft = Partial<OpenPointDTO>;
type StatusFilter = "active" | "all" | "done";
type Sort = "due" | "priority" | "ref" | "updated";

const PRIO_RANK: Record<OpPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** Nom affiché du responsable : ressource liée, sinon texte libre. */
const ownerLabel = (
  p: Pick<OpenPointDTO, "ownerId" | "ownerName">,
  resById: Map<string, { name: string }>,
) =>
  (p.ownerId ? resById.get(p.ownerId)?.name : undefined) ?? p.ownerName ?? "";
const fmt = (iso: string | null | undefined) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "";

/**
 * Registre des points ouverts (RIDA) : questions, actions, décisions, informations et risques
 * soulevés en réunion ou en cours de projet, avec responsable, échéance et réponse.
 */
export function OpenPoints() {
  const snap = useProject((s) => s.snap)!;
  const openTask = useProject((s) => s.openTask);
  const canTrack = useProject((s) => s.caps.includes("track"));
  const canPlan = useProject((s) => s.caps.includes("plan"));
  const projectId = snap.project.id;

  const [points, setPoints] = useState<OpenPointDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  /** Clôture demandée sans réponse : le champ est signalé sous la fiche plutôt que par un toast. */
  const [needResponse, setNeedResponse] = useState(false);
  useEffect(() => setNeedResponse(false), [edit?.id]);
  const [me, setMe] = useState<string>("");

  const [type, setType] = useState<OpType | "">("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [owner, setOwner] = useState<string>("");
  const [q, setQ] = useState("");
  const [onlyLate, setOnlyLate] = useState(false);
  const [sort, setSort] = useState<Sort>("due");

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/open-points`);
    if (r.ok)
      setPoints(((await r.json()) as { points: OpenPointDTO[] }).points);
    setLoaded(true);
  }, [projectId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { user: { name: string } } | null) => d && setMe(d.user.name))
      .catch(() => undefined);
  }, []);
  // Lien direct (notification) : /projects/…/points?point=<id>
  useEffect(() => {
    if (!loaded) return;
    const url = new URL(window.location.href);
    const pid = url.searchParams.get("point");
    if (!pid) return;
    const p = points.find((x) => x.id === pid);
    if (p) setEdit(p);
    url.searchParams.delete("point");
    window.history.replaceState(null, "", url.toString());
  }, [loaded, points]);

  const resources = useMemo(
    () =>
      snap.resources
        .filter((r) => r.active)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [snap.resources],
  );
  const resById = useMemo(
    () => new Map(snap.resources.map((r) => [r.id, r])),
    [snap.resources],
  );
  const taskById = useMemo(
    () => new Map(snap.tasks.map((t) => [t.id, t])),
    [snap.tasks],
  );
  const tasksSorted = useMemo(
    () =>
      [...snap.tasks].sort((a, b) =>
        a.wbs.localeCompare(b.wbs, undefined, { numeric: true }),
      ),
    [snap.tasks],
  );

  /** Responsables libres déjà utilisés (filtre et suggestions). */
  const freeOwners = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of points)
      if (!p.ownerId && p.ownerName)
        m.set(p.ownerName.toLowerCase(), p.ownerName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [points]);

  const stats = useMemo(() => {
    const active = points.filter(isActive);
    return {
      active: active.length,
      late: active.filter((p) => isOverdue(p)).length,
      unassigned: active.filter((p) => !p.ownerId && !p.ownerName).length,
      high: active.filter((p) => p.priority === "HIGH").length,
      byType: Object.fromEntries(
        (Object.keys(OP_TYPES) as OpType[]).map((k) => [
          k,
          points.filter(
            (p) =>
              p.type === k &&
              (status === "all" || (status === "active") === isActive(p)),
          ).length,
        ]),
      ) as Record<OpType, number>,
    };
  }, [points, status]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = points.filter(
      (p) =>
        (!type || p.type === type) &&
        (status === "all" ||
          (status === "active" ? isActive(p) : !isActive(p))) &&
        (!owner ||
          (owner === "none"
            ? !p.ownerId && !p.ownerName
            : owner.startsWith("name:")
              ? !p.ownerId && p.ownerName.toLowerCase() === owner.slice(5)
              : p.ownerId === owner)) &&
        (!onlyLate || isOverdue(p)) &&
        (!s ||
          `${opRef(p.num)} ${p.title} ${p.description} ${p.response} ${p.raisedBy} ${p.ownerName}`
            .toLowerCase()
            .includes(s)),
    );
    const due = (p: OpenPointDTO) => p.dueDate ?? "9999";
    return list.sort((a, b) => {
      if (isActive(a) !== isActive(b)) return isActive(a) ? -1 : 1;
      if (sort === "ref") return a.num - b.num;
      if (sort === "updated") return b.updatedAt.localeCompare(a.updatedAt);
      if (sort === "priority")
        return (
          PRIO_RANK[a.priority] - PRIO_RANK[b.priority] ||
          due(a).localeCompare(due(b)) ||
          a.num - b.num
        );
      return (
        due(a).localeCompare(due(b)) ||
        PRIO_RANK[a.priority] - PRIO_RANK[b.priority] ||
        a.num - b.num
      );
    });
  }, [points, type, status, owner, onlyLate, q, sort]);

  const save = async (patch: Draft = {}) => {
    if (!edit) return;
    const body = { ...edit, ...patch };
    if (!body.title?.trim()) return toast.error("Le sujet est obligatoire");
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/open-points`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: body.id,
          type: body.type ?? "QUESTION",
          title: body.title,
          description: body.description ?? "",
          raisedBy: body.raisedBy ?? "",
          ownerId: body.ownerId || null,
          ownerName: body.ownerId ? "" : (body.ownerName ?? "").trim(),
          taskId: body.taskId || null,
          priority: body.priority ?? "MEDIUM",
          status: body.status ?? "OPEN",
          dueDate: body.dueDate || null,
          response: body.response ?? "",
        }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        error?: string;
        num?: number;
        points?: OpenPointDTO[];
      };
      if (!res.ok) return toast.error(d.error ?? "Enregistrement impossible");
      if (d.points) setPoints(d.points);
      toast.success(
        body.id ? `${opRef(d.num!)} enregistré` : `${opRef(d.num!)} créé`,
      );
      setEdit(null);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (p: Draft) => {
    if (!p.id || !window.confirm(`Supprimer définitivement ${opRef(p.num!)} ?`))
      return;
    const res = await fetch(
      `/api/projects/${projectId}/open-points?pointId=${p.id}`,
      { method: "DELETE" },
    );
    if (!res.ok) return toast.error("Suppression impossible");
    setPoints(((await res.json()) as { points: OpenPointDTO[] }).points);
    setEdit(null);
  };
  const newPoint = () =>
    setEdit({
      type: type || "QUESTION",
      priority: "MEDIUM",
      status: "OPEN",
      raisedBy: me,
      dueDate: plusDays(7),
      title: "",
      description: "",
      response: "",
    });

  const exportPdf = async () => {
    const { exportOpenPointsPdf } = await import("./open-points-pdf");
    const scope = [
      type && OP_TYPES[type].label,
      status === "active" ? "points actifs" : status === "done" ? "clôturés / annulés" : "",
      owner && (owner === "none" ? "sans responsable" : owner.startsWith("name:") ? `responsable ${freeOwners.find(([k]) => `name:${k}` === owner)?.[1] ?? ""}` : `responsable ${resById.get(owner)?.name ?? ""}`),
      onlyLate && "en retard",
      q.trim() && `recherche « ${q.trim()} »`,
    ]
      .filter(Boolean)
      .join(" · ");
    await exportOpenPointsPdf({
      project: { code: snap.project.code, name: snap.project.name, clientName: snap.project.clientName ?? null },
      points: shown,
      ownerName: (p) => ownerLabel(p, resById),
      taskLabel: (p) => {
        const t = p.taskId ? taskById.get(p.taskId) : undefined;
        return t ? `${t.wbs} ${t.name}` : "";
      },
      scope,
    });
  };

  const nextNum = Math.max(0, ...points.map((p) => p.num)) + 1;

  return (
    <Tooltip.Provider>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          {/* En-tête : titre et indicateurs */}
          <div className="shrink-0 px-4 pt-3 pb-2 bg-surface border-b border-line">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="mr-2">
                <h2 className="font-semibold text-[15px] leading-tight">
                  Points ouverts
                </h2>
                <p className="text-[11.5px] text-muted">
                  Registre RIDA · risques, informations, décisions, actions et
                  questions
                </p>
              </div>
              <Kpi label="Actifs" value={stats.active} />
              <Kpi
                label="En retard"
                value={stats.late}
                tone={stats.late ? "warn" : undefined}
                onClick={() => setOnlyLate((v) => !v)}
                active={onlyLate}
              />
              <Kpi
                label="Priorité haute"
                value={stats.high}
                tone={stats.high ? "danger" : undefined}
              />
              <Kpi
                label="Sans responsable"
                value={stats.unassigned}
                onClick={() => setOwner((o) => (o === "none" ? "" : "none"))}
                active={owner === "none"}
              />
              <div className="ml-auto flex items-center gap-2">
                <a
                  className="btn-outline"
                  href={`/api/projects/${projectId}/open-points?format=xlsx`}
                  download
                >
                  <Download className="size-3.5" /> Excel
                </a>
                <button className="btn-outline" onClick={() => void exportPdf()} title="Exporter en PDF les points affichés (filtres appliqués)">
                  <FileText className="size-3.5" /> PDF
                </button>
                {canTrack && (
                  <button className="btn-primary" onClick={newPoint}>
                    <Plus className="size-3.5" /> Nouveau point
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Filtres */}
          <div className="view-toolbar shrink-0 flex items-center gap-1.5 px-3 border-b border-line bg-surface overflow-x-auto scroll-thin">
            <div
              className="flex items-center rounded-[var(--radius)] border border-line p-0.5 gap-0.5"
              role="group"
              aria-label="Type"
            >
              <button
                aria-pressed={!type}
                className={cn(
                  "btn h-6 px-2 text-[11.5px]",
                  !type
                    ? "bg-brand-soft text-brand"
                    : "text-fg-2 hover:bg-surface-2",
                )}
                onClick={() => setType("")}
              >
                Tous
              </button>
              {(Object.keys(OP_TYPES) as OpType[]).map((k) => (
                <button
                  key={k}
                  aria-pressed={type === k}
                  className={cn(
                    "btn h-6 px-2 text-[11.5px] whitespace-nowrap gap-1",
                    type === k
                      ? "bg-brand-soft text-brand"
                      : "text-fg-2 hover:bg-surface-2",
                  )}
                  onClick={() => setType(type === k ? "" : k)}
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: OP_TYPES[k].color }}
                  />
                  {OP_TYPES[k].label}
                  <span className="text-muted tabular">{stats.byType[k]}</span>
                </button>
              ))}
            </div>
            <select
              className="input h-7 w-[130px]"
              aria-label="Statut"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
            >
              <option value="active">Actifs</option>
              <option value="done">Clôturés / annulés</option>
              <option value="all">Tous</option>
            </select>
            <select
              className="input h-7 w-[160px]"
              aria-label="Responsable"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            >
              <option value="">Tous responsables</option>
              <option value="none">Sans responsable</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              {freeOwners.map(([k, name]) => (
                <option key={k} value={`name:${k}`}>
                  {name}
                </option>
              ))}
            </select>
            <div className="relative">
              <Filter className="size-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
              <input
                className="input h-7 w-[180px] pl-7"
                placeholder="Rechercher"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <button
              className="btn-ghost"
              aria-pressed={onlyLate}
              data-active={onlyLate}
              onClick={() => setOnlyLate((v) => !v)}
            >
              <AlertTriangle
                className={cn("size-3.5", onlyLate && "text-warning")}
              />{" "}
              En retard
            </button>
            <label className="ml-auto flex items-center gap-1 text-[11.5px] text-muted whitespace-nowrap">
              Trier par
              <select
                className="input h-7 w-[120px] text-fg"
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
              >
                <option value="due">Échéance</option>
                <option value="priority">Priorité</option>
                <option value="ref">Référence</option>
                <option value="updated">Dernière mise à jour</option>
              </select>
            </label>
            <span className="text-[11px] text-muted whitespace-nowrap">
              {shown.length} points
            </span>
          </div>

          {/* Registre */}
          <div className="flex-1 overflow-auto scroll-thin bg-surface">
            <table className="w-full text-[12.5px] border-separate border-spacing-0">
              <thead className="sticky top-0 bg-surface z-[1]">
                <tr className="text-left text-[11px] text-muted uppercase tracking-wide">
                  {[
                    "Réf.",
                    "Type",
                    "Sujet",
                    "Soulevé par",
                    "Responsable",
                    "Échéance",
                    "Âge",
                    "Priorité",
                    "Statut",
                    "Tâche",
                  ].map((h) => (
                    <th
                      key={h}
                      className="font-semibold px-3 h-8 border-b border-line whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const late = isOverdue(p);
                  const res = p.ownerId ? resById.get(p.ownerId) : undefined;
                  const task = p.taskId ? taskById.get(p.taskId) : undefined;
                  const lateBy =
                    late && p.dueDate
                      ? Math.round(
                          (Date.parse(today()) - Date.parse(p.dueDate)) /
                            86_400_000,
                        )
                      : 0;
                  return (
                    <tr
                      key={p.id}
                      data-point-row={opRef(p.num)}
                      className={cn(
                        "cursor-pointer align-top hover:bg-surface-2",
                        !isActive(p) && "opacity-60",
                        edit?.id === p.id && "bg-brand-soft",
                      )}
                      onClick={() => setEdit(p)}
                    >
                      <td className="px-3 py-2 border-b border-line/70 font-mono text-[11.5px] whitespace-nowrap">
                        {opRef(p.num)}
                      </td>
                      <td className="px-3 py-2 border-b border-line/70">
                        <TypeChip type={p.type} />
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 min-w-[260px] max-w-[520px]">
                        {p.description ? (
                          <Tooltip.Root delayDuration={250}>
                            <Tooltip.Trigger asChild>
                              <div
                                className={cn(
                                  "font-medium inline-flex items-start gap-1.5",
                                  p.status === "CANCELLED" && "line-through",
                                )}
                                data-has-description
                              >
                                {p.title}
                                <AlignLeft
                                  className="size-3 mt-1 shrink-0 text-muted"
                                  aria-label="Description disponible"
                                />
                              </div>
                            </Tooltip.Trigger>
                            <Tooltip.Portal>
                              <Tooltip.Content
                                side="bottom"
                                align="start"
                                sideOffset={6}
                                className="z-[70] max-w-[420px] rounded-[var(--radius)] border border-line bg-surface px-3 py-2 text-[12px] leading-relaxed shadow-lg whitespace-pre-line"
                              >
                                <div className="text-[10.5px] uppercase tracking-wide text-muted mb-1">
                                  Description / contexte
                                </div>
                                {p.description}
                              </Tooltip.Content>
                            </Tooltip.Portal>
                          </Tooltip.Root>
                        ) : (
                          <div
                            className={cn(
                              "font-medium",
                              p.status === "CANCELLED" && "line-through",
                            )}
                          >
                            {p.title}
                          </div>
                        )}
                        {p.response && (
                          <div className="mt-1 text-[11.5px] text-fg-2 line-clamp-2 border-l-2 border-[var(--success,#10B981)] pl-2">
                            <span className="font-medium">Réponse :</span>{" "}
                            {p.response}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 text-fg-2 whitespace-nowrap">
                        {p.raisedBy}
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 whitespace-nowrap">
                        {res ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-5 rounded-full grid place-items-center text-[8.5px] font-semibold text-white"
                              style={{ background: res.color }}
                            >
                              {res.initials}
                            </span>
                            {res.name}
                          </span>
                        ) : p.ownerName ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-5 rounded-full grid place-items-center text-[8.5px] font-semibold bg-surface-3 text-fg-2">
                              {p.ownerName
                                .split(/\s+/)
                                .map((w) => w[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase()}
                            </span>
                            {p.ownerName}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2 border-b border-line/70 tabular whitespace-nowrap",
                          late && "text-warning font-medium",
                        )}
                      >
                        {late && (
                          <AlertTriangle className="size-3 inline mr-1 -mt-0.5" />
                        )}
                        {fmt(p.dueDate)}
                        {late && (
                          <div className="text-[10.5px]">
                            {lateBy} j de retard
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 tabular text-fg-2 whitespace-nowrap">
                        {ageDays(p)} j
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="size-2 rounded-full"
                            style={{
                              background: OP_PRIORITY[p.priority].color,
                            }}
                          />
                          {OP_PRIORITY[p.priority].label}
                        </span>
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 whitespace-nowrap">
                        <StatusChip status={p.status} />
                      </td>
                      <td className="px-3 py-2 border-b border-line/70 text-[11.5px] max-w-[200px]">
                        {task && (
                          <button
                            className="text-brand hover:underline text-left inline-flex items-start gap-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              openTask(task.id);
                            }}
                            title="Ouvrir la tâche"
                          >
                            <Link2 className="size-3 mt-0.5 shrink-0" />
                            <span className="line-clamp-2">
                              {task.wbs} {task.name}
                            </span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {loaded && shown.length === 0 && (
              <div className="text-center text-muted py-16 space-y-2">
                <MessageCircleQuestion className="size-8 mx-auto opacity-40" />
                <p>
                  {points.length
                    ? "Aucun point ne correspond aux filtres."
                    : "Aucun point ouvert pour ce projet."}
                </p>
                {canTrack && !points.length && (
                  <button className="btn-outline mx-auto" onClick={newPoint}>
                    <Plus className="size-3.5" /> Soulever un premier point
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Fiche du point */}
        {edit && (
          <aside
            className="w-[380px] shrink-0 border-l border-line bg-surface flex flex-col"
            aria-label="Fiche du point"
          >
            <div className="h-11 shrink-0 px-3 flex items-center gap-2 border-b border-line">
              <span className="font-mono text-[12px] text-muted">
                {edit.id ? opRef(edit.num!) : opRef(nextNum)}
              </span>
              <h3 className="font-semibold">
                {edit.id ? "Point ouvert" : "Nouveau point"}
              </h3>
              {edit.status && <StatusChip status={edit.status} />}
              <button
                className="btn-icon ml-auto"
                aria-label="Fermer"
                onClick={() => setEdit(null)}
              >
                <X className="size-4" />
              </button>
            </div>
            <fieldset
              disabled={!canTrack}
              className="flex-1 overflow-y-auto scroll-thin p-3 space-y-2.5"
            >
              <div>
                <span className="label">Type</span>
                <div className="grid grid-cols-5 gap-1">
                  {(Object.keys(OP_TYPES) as OpType[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={edit.type === k}
                      className={cn(
                        "h-8 rounded-[var(--radius)] border text-[11px] font-medium",
                        edit.type === k
                          ? "text-white border-transparent"
                          : "border-line text-fg-2 hover:bg-surface-2",
                      )}
                      style={
                        edit.type === k
                          ? { background: OP_TYPES[k].color }
                          : undefined
                      }
                      onClick={() => setEdit({ ...edit, type: k })}
                    >
                      {OP_TYPES[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <span className="label">Sujet</span>
                <input
                  autoFocus={!edit.id}
                  className="input"
                  aria-label="Sujet"
                  placeholder="Ex. : Confirmer le protocole d'essais"
                  value={edit.title ?? ""}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="label">Description / contexte</span>
                <textarea
                  className="input h-20 py-1.5"
                  aria-label="Description"
                  value={edit.description ?? ""}
                  onChange={(e) =>
                    setEdit({ ...edit, description: e.target.value })
                  }
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <span className="label">Soulevé par</span>
                  <input
                    className="input"
                    aria-label="Soulevé par"
                    placeholder="Nom, société"
                    value={edit.raisedBy ?? ""}
                    onChange={(e) =>
                      setEdit({ ...edit, raisedBy: e.target.value })
                    }
                  />
                </label>
                <label>
                  <span className="label">Responsable</span>
                  <input
                    className="input"
                    aria-label="Responsable du point"
                    list="op-owners"
                    placeholder="Nom libre ou ressource"
                    value={ownerLabel(edit as OpenPointDTO, resById)}
                    onChange={(e) => {
                      const v = e.target.value;
                      const res = resources.find(
                        (r) => r.name.toLowerCase() === v.trim().toLowerCase(),
                      );
                      setEdit({
                        ...edit,
                        ownerId: res?.id ?? null,
                        ownerName: res ? "" : v,
                      });
                    }}
                  />
                  <datalist id="op-owners">
                    {resources.map((r) => (
                      <option key={r.id} value={r.name} />
                    ))}
                    {freeOwners.map(([k, name]) => (
                      <option key={k} value={name} />
                    ))}
                  </datalist>
                </label>
                <label>
                  <span className="label">Échéance</span>
                  <input
                    type="date"
                    className="input"
                    aria-label="Échéance"
                    value={edit.dueDate ?? ""}
                    onChange={(e) =>
                      setEdit({ ...edit, dueDate: e.target.value || null })
                    }
                  />
                </label>
                <label>
                  <span className="label">Priorité</span>
                  <select
                    className="input"
                    aria-label="Priorité"
                    value={edit.priority ?? "MEDIUM"}
                    onChange={(e) =>
                      setEdit({
                        ...edit,
                        priority: e.target.value as OpPriority,
                      })
                    }
                  >
                    {(Object.keys(OP_PRIORITY) as OpPriority[]).map((k) => (
                      <option key={k} value={k}>
                        {OP_PRIORITY[k].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2">
                  <span className="label">Statut</span>
                  <select
                    className="input"
                    aria-label="Statut du point"
                    value={edit.status ?? "OPEN"}
                    onChange={(e) =>
                      setEdit({ ...edit, status: e.target.value as OpStatus })
                    }
                  >
                    {(Object.keys(OP_STATUS) as OpStatus[]).map((k) => (
                      <option key={k} value={k}>
                        {OP_STATUS[k].label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="label">Réponse / décision / suite donnée</span>
                <textarea
                  id="op-response"
                  className={cn(
                    "input h-24 py-1.5",
                    needResponse && "border-[#E5484D]",
                  )}
                  aria-label="Réponse"
                  aria-invalid={needResponse || undefined}
                  value={edit.response ?? ""}
                  onChange={(e) => {
                    setEdit({ ...edit, response: e.target.value });
                    if (e.target.value.trim()) setNeedResponse(false);
                  }}
                />
                {needResponse && (
                  <span className="block text-[11.5px] text-[#E5484D] mt-1">
                    Saisissez la réponse ou la décision avant de clôturer.
                  </span>
                )}
              </label>
              <label className="block">
                <span className="label">Tâche liée</span>
                <select
                  className="input"
                  aria-label="Tâche liée"
                  value={edit.taskId ?? ""}
                  onChange={(e) =>
                    setEdit({ ...edit, taskId: e.target.value || null })
                  }
                >
                  <option value="">—</option>
                  {tasksSorted.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.wbs} {t.name}
                    </option>
                  ))}
                </select>
              </label>
              {edit.id && (
                <p className="text-[11px] text-muted pt-1">
                  Ouvert le {fmt(edit.createdAt)}
                  {edit.createdByName ? ` par ${edit.createdByName}` : ""}
                  {edit.closedAt ? ` · clôturé le ${fmt(edit.closedAt)}` : ""} ·
                  mis à jour le {fmt(edit.updatedAt)}
                </p>
              )}
            </fieldset>
            {canTrack && (
              <div className="shrink-0 p-3 border-t border-line flex items-center gap-2">
                {canPlan && edit.id && (
                  <button
                    className="btn-icon"
                    aria-label="Supprimer le point"
                    title="Supprimer"
                    onClick={() => void remove(edit)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
                {edit.id && isActive({ status: edit.status ?? "OPEN" }) && (
                  <button
                    className="btn-outline"
                    disabled={saving}
                    title={
                      edit.response?.trim()
                        ? "Clôturer avec la réponse saisie"
                        : "Saisissez d'abord la réponse ou la décision"
                    }
                    onClick={() => {
                      if (edit.response?.trim())
                        return void save({ status: "CLOSED" });
                      setNeedResponse(true);
                      document.getElementById("op-response")?.focus();
                    }}
                  >
                    <CheckCircle2 className="size-3.5" /> Clôturer
                  </button>
                )}
                <button
                  className="btn-ghost ml-auto"
                  onClick={() => setEdit(null)}
                >
                  Annuler
                </button>
                <button
                  className="btn-primary"
                  disabled={saving || !edit.title?.trim()}
                  onClick={() => void save()}
                >
                  Enregistrer
                </button>
              </div>
            )}
          </aside>
        )}
      </div>
    </Tooltip.Provider>
  );
}

function Kpi({
  label,
  value,
  tone,
  onClick,
  active,
}: {
  label: string;
  value: number;
  tone?: "warn" | "danger";
  onClick?: () => void;
  active?: boolean;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      aria-pressed={onClick ? !!active : undefined}
      className={cn(
        "rounded-[var(--radius)] border px-3 py-1 text-left min-w-[92px]",
        active ? "border-[var(--brand)] bg-brand-soft" : "border-line",
        onClick && "hover:bg-surface-2",
      )}
    >
      <div
        className={cn(
          "text-[17px] font-semibold tabular leading-tight",
          tone === "warn" && "text-warning",
          tone === "danger" && "text-[#E5484D]",
        )}
      >
        {value}
      </div>
      <div className="text-[10.5px] text-muted">{label}</div>
    </Tag>
  );
}

function TypeChip({ type }: { type: OpType }) {
  const t = OP_TYPES[type];
  return (
    <span
      className="chip h-5 text-[10.5px] font-semibold gap-1"
      style={{
        background: `color-mix(in srgb, ${t.color} 14%, transparent)`,
        color: t.color,
      }}
    >
      {t.label}
    </span>
  );
}

function StatusChip({ status }: { status: OpStatus }) {
  const s = OP_STATUS[status];
  return (
    <span
      className="chip h-5 text-[10.5px] gap-1"
      style={{
        background: `color-mix(in srgb, ${s.color} 14%, transparent)`,
        color: s.color,
      }}
    >
      <span className="size-1.5 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}
