'use client';

import Link from 'next/link';
import { POSITION_LABEL, type OrgMe, type OrgMember, type OrgUnitNode, type Position } from '@/lib/org/org';
import { AddMember } from './add-member';
import { AddUnit, HEAD_LABEL, MemberActions, UNIT_LABEL, UnitEdit } from './unit-actions';

const ORDER: Record<Position, number> = { HEAD: 0, DEPUTY: 1, MEMBER: 2 };

function MemberRow({ m, me, unit, otherTeams }: { m: OrgMember; me: OrgMe; unit: OrgUnitNode; otherTeams: OrgUnitNode[] }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
      <span>
        {m.name} {m.employeeId && <span className="tabular-nums text-xs text-muted-foreground">{m.employeeId}</span>}
      </span>
      <span className="flex items-center gap-3 text-[13px] text-ink-2">
        <span>
          {m.position === 'HEAD' ? HEAD_LABEL[unit.type] : POSITION_LABEL[m.position]}
          {m.designation ? ` · ${m.designation}` : ''}
        </span>
        {(me.canBlock || me.canGrantTools) && m.employeeId && (
          <Link className="underline underline-offset-4" href={`/users?q=${encodeURIComponent(m.employeeId)}`}>
            Manage access
          </Link>
        )}
      </span>
      <MemberActions unit={unit} member={m} otherTeams={otherTeams} />
    </li>
  );
}

export function UnitCard({ unit, me, otherTeams = [] }: { unit: OrgUnitNode; me: OrgMe; otherTeams?: OrgUnitNode[] }) {
  const members = [...unit.members].sort(
    (a, b) => ORDER[a.position] - ORDER[b.position] || a.name.localeCompare(b.name),
  );
  return (
    <section aria-label={unit.name} className="rounded-xl border border-line p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg">{unit.name}</h2>
        <span className="text-[13px] text-muted-foreground">{UNIT_LABEL[unit.type]}</span>
      </header>
      {unit.canEdit && (
        <div className="mt-1">
          <UnitEdit unit={unit} />
        </div>
      )}
      {members.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No one here yet.{unit.canManage ? ' Use Add member to start.' : ''}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {members.map((m) => (
            <MemberRow key={m.membershipId} m={m} me={me} unit={unit} otherTeams={otherTeams} />
          ))}
        </ul>
      )}
      {unit.canManage && (
        <div className="mt-3">
          <AddMember unitId={unit.id} unitName={unit.name} headLabel={unit.canAppointHead && unit.type !== 'DEPARTMENT' ? HEAD_LABEL[unit.type] : undefined} />
        </div>
      )}
      {(unit.canAddSubDepartment || unit.canAddTeam) && (
        <div className="mt-3">
          <AddUnit type={unit.canAddSubDepartment ? 'SERVICE_LINE' : 'TEAM'} parentId={unit.id} parentName={unit.name} />
        </div>
      )}
    </section>
  );
}

/** Departments, service lines and teams, each as a card, nested under its parent. */
export function OrgTree({
  units,
  me,
  parentId = null,
  depth = 0,
}: {
  units: OrgUnitNode[];
  me: OrgMe;
  parentId?: string | null;
  depth?: number;
}) {
  const level = units.filter((u) => u.parentId === parentId && u.isActive).sort((a, b) => a.name.localeCompare(b.name));
  if (level.length === 0) return null;
  return (
    <div className={depth ? 'mt-3 space-y-3 border-l border-line pl-3 sm:pl-5' : 'space-y-6'}>
      {level.map((u) => (
        <div key={u.id}>
          <UnitCard unit={u} me={me} otherTeams={units.filter((t) => t.type === 'TEAM' && t.isActive && t.id !== u.id && t.canRemoveMembers)} />
          <OrgTree units={units} me={me} parentId={u.id} depth={depth + 1} />
        </div>
      ))}
    </div>
  );
}
