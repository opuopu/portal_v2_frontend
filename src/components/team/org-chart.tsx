"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  POSITION_LABEL,
  leadersOf,
  type OrgMe,
  type OrgMember,
  type OrgSuperAdmin,
  type OrgUnitNode,
  type Position,
} from "@/lib/org/org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadHierarchy } from "@/lib/org/export-xlsx";
import { AddMember } from "./add-member";
import {
  AddUnit,
  HEAD_LABEL,
  MemberActions,
  UNIT_LABEL,
  UnitEdit,
} from "./unit-actions";
import "./org-chart.css";

const ORDER: Record<Position, number> = { HEAD: 0, MANAGER: 0, DEPUTY: 1, MEMBER: 2 };
const MIN_ROWS = 6;

export type Kid = OrgUnitNode & { kids: Kid[] };
type Sel = { unitId: string; membershipId: string | null };

export function build(units: OrgUnitNode[]): Kid[] {
  const active = units.filter((u) => u.isActive);
  const make = (parentId: string | null): Kid[] =>
    active
      .filter((u) => u.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((u) => ({ ...u, kids: make(u.id) }));
  return make(null);
}

export const people = (n: Kid): number =>
  n.members.length + n.kids.reduce((t, k) => t + people(k), 0);
export const countType = (ns: Kid[], type: OrgUnitNode["type"]): number =>
  ns.reduce(
    (t, n) => t + (n.type === type ? 1 : 0) + countType(n.kids, type),
    0,
  );
export const sortMembers = (ms: OrgMember[]) =>
  [...ms].sort(
    (a, b) =>
      ORDER[a.position] - ORDER[b.position] || a.name.localeCompare(b.name),
  );

export function memberHit(m: OrgMember, q: string) {
  return (
    !!q &&
    (m.name.toLowerCase().includes(q) || (m.employeeId ?? '').toLowerCase().includes(q))
  );
}
export function unitHit(n: Kid, q: string) {
  return !!q && n.name.toLowerCase().includes(q);
}
export function subMatch(n: Kid, q: string): boolean {
  if (!q) return false;
  if (n.members.some((m) => memberHit(m, q))) return true;
  return n.kids.some((k) => unitHit(k, q) || subMatch(k, q));
}
export function leadName(n: Pick<OrgUnitNode, "members">): string | null {
  // ADR 0099: a Sales team may have several.
  return leadersOf(n).map((m) => m.name).join(', ') || null;
}

const focus =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const picked = "outline outline-2 -outline-offset-2 outline-brand";

/** A team drawn like a sheet column: a heading cell, then one bordered row per person. */
function TeamSheet({
  n,
  q,
  sel,
  onUnit,
  onMember,
}: {
  n: Kid;
  q: string;
  sel: Sel | null;
  onUnit: (id: string) => void;
  onMember: (unitId: string, membershipId: string) => void;
}) {
  const ms = sortMembers(n.members);
  const rows = Math.max(MIN_ROWS, ms.length + (n.canManage ? 1 : 0));
  const lead = leadName(n);
  const cell =
    "block w-full truncate border-b border-ink-2 px-2 py-1 text-left text-sm hover:bg-surface";
  return (
    <div className="orgc-card w-[240px] border border-ink-2 bg-paper">
      <button
        type="button"
        onClick={() => onUnit(n.id)}
        className={`block w-full border-b border-ink-2 bg-surface px-2 py-1.5 text-center text-sm font-semibold hover:bg-surface-2 ${focus} ${unitHit(n, q) ? "bg-accent" : ""} ${sel?.unitId === n.id && !sel.membershipId ? picked : ""}`}
      >
        {n.name} | {lead ?? "No leader yet"}
      </button>
      {Array.from({ length: rows }, (_, i) => {
        const m = ms[i];
        if (m) {
          return (
            <button
              key={m.membershipId}
              type="button"
              onClick={() => onMember(n.id, m.membershipId)}
              className={`${cell} ${focus} ${m.position === "HEAD" ? "font-semibold" : ""} ${memberHit(m, q) ? "bg-accent" : ""} ${sel?.membershipId === m.membershipId ? picked : ""}`}
            >
              {m.employeeId && <span className="tabular-nums text-sm">{m.employeeId} - </span>}
              {m.name}
            </button>
          );
        }
        if (i === ms.length && n.canManage) {
          return (
            <button
              key="add"
              type="button"
              onClick={() => onUnit(n.id)}
              className={`${cell} ${focus} text-sm text-brand`}
            >
              + Add person
            </button>
          );
        }
        return (
          <div
            key={`e${i}`}
            className="h-[30px] border-b border-ink-2 last:border-b-0"
          />
        );
      })}
    </div>
  );
}

function Node({
  n,
  q,
  open,
  sel,
  onToggle,
  onUnit,
  onMember,
}: {
  n: Kid;
  q: string;
  open: Set<string>;
  sel: Sel | null;
  onToggle: (id: string) => void;
  onUnit: (id: string) => void;
  onMember: (unitId: string, membershipId: string) => void;
}) {
  if (n.type === "TEAM") {
    return (
      <li>
        <TeamSheet n={n} q={q} sel={sel} onUnit={onUnit} onMember={onMember} />
      </li>
    );
  }
  const isOpen = open.has(n.id) || subMatch(n, q);
  const expandable = n.kids.length > 0;
  const lead = leadName(n);
  const teams = countType(n.kids, "TEAM");
  const subs = countType(n.kids, "SERVICE_LINE");
  const meta = [
    n.type === "DEPARTMENT" && subs > 0
      ? `${subs} ${subs === 1 ? "sub-department" : "sub-departments"}`
      : null,
    teams > 0 ? `${teams} ${teams === 1 ? "team" : "teams"}` : null,
    `${people(n)} ${people(n) === 1 ? "person" : "people"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const bg = n.type === "DEPARTMENT" ? "bg-surface" : "bg-paper";
  const ring = unitHit(n, q)
    ? "outline outline-2 outline-offset-2 outline-ring bg-accent"
    : "";
  const selected = sel?.unitId === n.id && !sel.membershipId ? picked : "";
  return (
    <li>
      <div
        className={`orgc-card w-[240px] rounded-xl border border-dark-muted text-left ${bg} ${ring} ${selected}`}
      >
        <button
          type="button"
          aria-expanded={expandable ? isOpen : undefined}
          onClick={() => {
            onUnit(n.id);
            if (expandable) onToggle(n.id);
          }}
          className={`block w-full rounded-xl px-3.5 py-3 text-left transition-colors duration-150 hover:bg-surface-2 ${focus}`}
        >
          <span className="block text-xs text-ink-2">{UNIT_LABEL[n.type]}</span>
          <span className="flex items-baseline justify-between gap-2 text-base font-semibold leading-snug">
            <span className="min-w-0 break-words">{n.name}</span>
            {expandable && (
              <span
                aria-hidden="true"
                className="inline-grid h-[18px] w-[18px] flex-none place-items-center rounded-full border border-dark-muted bg-paper text-xs text-ink-2"
              >
                {isOpen ? "−" : "+"}
              </span>
            )}
          </span>
          {lead && (
            <span className="mt-0.5 block text-sm text-ink-2">
              {HEAD_LABEL[n.type]}: {lead}
            </span>
          )}
          <span className="mt-0.5 block text-sm tabular-nums text-ink-2">
            {meta}
          </span>
        </button>
      </div>
      {isOpen && expandable && (
        <ul className="orgc-kids">
          {n.kids.map((k) => (
            <Node
              key={k.id}
              n={k}
              q={q}
              open={open}
              sel={sel}
              onToggle={onToggle}
              onUnit={onUnit}
              onMember={onMember}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** "3 departments · 5 sub-departments · 12 teams · 80 people" for a built tree. */
export function treeStats(roots: Kid[]): string {
  const total = roots.reduce((t, r) => t + people(r), 0);
  const word = (n: number, one: string) => (n > 0 ? `${n} ${one}${n === 1 ? "" : "s"}` : "");
  return [word(countType(roots, "DEPARTMENT"), "department"), word(countType(roots, "SERVICE_LINE"), "sub-department"), word(countType(roots, "TEAM"), "team"), `${total} ${total === 1 ? "person" : "people"}`].filter(Boolean).join(" · ");
}

/** Downloads the whole team structure as an Excel file. */
export function ExcelExport({
  units,
  superAdmins,
}: {
  units: OrgUnitNode[];
  superAdmins?: OrgSuperAdmin[];
}) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const download = async () => {
    setExporting(true);
    setExportError("");
    try {
      await downloadHierarchy(units, superAdmins);
    } catch {
      setExportError("Could not make the Excel file. Try again.");
    } finally {
      setExporting(false);
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        title="Download the whole team structure as an Excel file"
        aria-label="Download the whole team structure as an Excel file"
        disabled={exporting}
        onClick={() => void download()}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
        {exporting ? "Preparing…" : "Excel"}
      </Button>
      {exportError && (
        <p role="alert" className="basis-full text-sm text-late-text">
          {exportError}
        </p>
      )}
    </>
  );
}

/** Super Admin on top, then departments, sub-departments and teams. Each team is a sheet column. Pick a person or heading to edit it in the bar. */
export function OrgChart({
  units,
  superAdmins,
  bare,
}: {
  units: OrgUnitNode[];
  me?: OrgMe;
  superAdmins?: OrgSuperAdmin[];
  /** The page toolbar already shows the Excel button and the totals. */
  bare?: boolean;
}) {
  const roots = useMemo(() => build(units), [units]);
  const allIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (ns: Kid[]) =>
      ns.forEach((n) => (n.kids.length > 0 && ids.push(n.id), walk(n.kids)));
    walk(roots);
    return ids;
  }, [roots]);
  // Start with the departments in view and everything below them closed; open what you need.
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [sel, setSel] = useState<Sel | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = roots;
  const shownPeople = shown.reduce((t, r) => t + people(r), 0);

  // Fit to screen: measure the chart at full size and scale it down to the width available. Phones use the list layout, so no scaling there.
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ cw: 0, w: 0, h: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const s = scrollRef.current;
    const i = innerRef.current;
    if (!s || !i) return;
    const measure = () =>
      setBox({ cw: s.clientWidth - 32, w: i.offsetWidth, h: i.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(s);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);
  const narrow = box.cw < 690;
  const fit = box.w > 0 ? Math.min(1, Math.max(0.6, box.cw / box.w)) : 1;
  const scale = narrow ? 1 : (zoom ?? fit);
  const step = (d: number) =>
    setZoom(Math.min(1.5, Math.max(0.3, Math.round((scale + d) * 100) / 100)));

  const selUnit = sel ? units.find((u) => u.id === sel.unitId) : undefined;
  const selMember = sel?.membershipId
    ? selUnit?.members.find((m) => m.membershipId === sel.membershipId)
    : undefined;
  const otherTeams = (id: string) =>
    units.filter(
      (t) =>
        t.type === "TEAM" && t.isActive && t.id !== id && t.canRemoveMembers,
    );
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderNode = (r: Kid) => (
    <Node
      key={r.id}
      n={r}
      q={q}
      open={open}
      sel={sel}
      onToggle={toggle}
      onUnit={(id) => setSel({ unitId: id, membershipId: null })}
      onMember={(unitId, membershipId) => setSel({ unitId, membershipId })}
    />
  );
  const stats = treeStats(roots);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 max-w-xs flex-1 basis-56">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a person, ID or team"
            aria-label="Find a person, employee ID or team"
            autoComplete="off"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (setOpen(new Set(allIds)), setZoom(null))}
        >
          Expand all
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (setOpen(new Set()), setZoom(null))}
        >
          Collapse all
        </Button>
        {!bare && <ExcelExport units={units} superAdmins={superAdmins} />}
        {!bare && (
          <p className="text-sm tabular-nums text-ink-2 sm:ml-auto">
            {stats}
          </p>
        )}
      </div>

      <div className="relative">
        {!narrow && (
          <div
            role="group"
            aria-label="Zoom"
            className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border border-line bg-paper p-1"
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Zoom out"
              onClick={() => step(-0.1)}
            >
              −
            </Button>
            <span className="w-11 text-center text-sm tabular-nums text-ink-2">
              {Math.round(scale * 100)}%
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Zoom in"
              onClick={() => step(0.1)}
            >
              +
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setZoom(null)}
              disabled={zoom === null}
            >
              Fit
            </Button>
          </div>
        )}
        <div className="orgc-scroll" ref={scrollRef}>
          <div
            style={
              narrow
                ? undefined
                : {
                    width: box.w * scale,
                    height: box.h * scale,
                    margin: "0 auto",
                  }
            }
          >
            <div
              className="orgc"
              ref={innerRef}
              style={
                narrow
                  ? undefined
                  : {
                      transform: `scale(${scale})`,
                      transformOrigin: "top left",
                    }
              }
            >
              {superAdmins ? (
                <ul>
                  <li>
                    <div className="orgc-card w-[240px] rounded-xl border border-brand bg-brand px-3.5 py-3 text-left text-white">
                      <span className="block text-xs">Super Admin</span>
                      <span className="block break-words text-base font-semibold leading-snug">
                        {superAdmins.length > 0
                          ? superAdmins.map((a) => a.name).join(", ")
                          : "Super Admin"}
                      </span>
                      <span className="mt-0.5 block text-sm tabular-nums">
                        {countType(shown, "DEPARTMENT")}{" "}
                        {countType(shown, "DEPARTMENT") === 1
                          ? "department"
                          : "departments"}{" "}
                        · {shownPeople} people
                      </span>
                    </div>
                    {shown.length > 0 && (
                      <ul className="orgc-kids">{shown.map(renderNode)}</ul>
                    )}
                  </li>
                </ul>
              ) : (
                // A Head, Manager or Team Leader starts at their own unit, with no company above it.
                <ul className="orgc-kids !pt-0 before:!hidden">
                  {shown.map(renderNode)}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Stays at the bottom of the screen: a one-line hint, then the editing bar for whatever is picked. No layout jump above the chart. */}
      <div aria-live="polite" className="sticky bottom-3 z-20">
        {selUnit ? (
          <div className="max-h-[60vh] space-y-2 overflow-auto rounded-xl border border-dark-muted bg-paper px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              {selMember ? (
                <p className="min-w-0 text-sm">
                  <span className="font-semibold">{selMember.name}</span>{" "}
                  <span className="tabular-nums text-xs text-ink-2">
                    {selMember.employeeId ?? ""}
                  </span>
                  <span className="text-sm text-ink-2">
                    {" · "}
                    {selMember.position === "HEAD"
                      ? HEAD_LABEL[selUnit.type]
                      : POSITION_LABEL[selMember.position]}
                    {selMember.designation ? ` · ${selMember.designation}` : ""}
                    {" · "}
                    {selUnit.name}
                  </span>
                </p>
              ) : (
                <p className="min-w-0 text-sm">
                  <span className="font-semibold">{selUnit.name}</span>{" "}
                  <span className="text-sm text-ink-2">
                    {UNIT_LABEL[selUnit.type]}
                  </span>
                </p>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Close this bar"
                onClick={() => setSel(null)}
              >
                Close
              </Button>
            </div>
            {selMember ? (
              <MemberActions
                unit={selUnit}
                member={selMember}
                otherTeams={otherTeams(selUnit.id)}
              />
            ) : (
              <div className="flex flex-wrap items-start gap-3">
                {selUnit.canEdit && <UnitEdit unit={selUnit} />}
                {selUnit.canManage && (
                  <AddMember
                    unitId={selUnit.id}
                    unitName={selUnit.name}
                    headLabel={
                      selUnit.canAppointHead && selUnit.type !== "DEPARTMENT"
                        ? HEAD_LABEL[selUnit.type]
                        : undefined
                    }
                  />
                )}
                {selUnit.canAddSubDepartment && (
                  <AddUnit
                    type="SERVICE_LINE"
                    parentId={selUnit.id}
                    parentName={selUnit.name}
                  />
                )}
                {selUnit.canAddTeam && (
                  <AddUnit
                    type="TEAM"
                    parentId={selUnit.id}
                    parentName={selUnit.name}
                  />
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="mx-auto w-fit max-w-full rounded-full border border-line bg-surface px-4 py-1.5 text-center text-sm text-ink-2">
            Click a card to open it. Click a person to edit or remove them, or a
            team heading to rename it or add someone.
          </p>
        )}
      </div>
    </div>
  );
}
