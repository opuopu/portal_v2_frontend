import type { OrgMember, OrgSuperAdmin, OrgUnitNode, Position } from "./org";

const ORDER: Record<Position, number> = { HEAD: 0, MANAGER: 0, DEPUTY: 1, MEMBER: 2 };
const POSITION: Record<Position, string> = {
  HEAD: "Head",
  DEPUTY: "Deputy",
  MEMBER: "Member",
  MANAGER: "Leader",
};
const TYPE: Record<OrgUnitNode["type"], string> = {
  DEPARTMENT: "Department",
  SERVICE_LINE: "Sub-department",
  TEAM: "Team",
};
const LINE = "#8696a0";

type Col = {
  unit: OrgUnitNode;
  dept: string;
  sub: string;
  members: OrgMember[];
};

const sorted = (ms: OrgMember[]) =>
  [...ms].sort(
    (a, b) =>
      ORDER[a.position] - ORDER[b.position] || a.name.localeCompare(b.name),
  );

/** One column per team (and per department or sub-department with people of its own), in tree order. */
function columns(units: OrgUnitNode[]): Col[] {
  const active = units.filter((u) => u.isActive);
  const out: Col[] = [];
  const walk = (parentId: string | null, dept: string, sub: string) => {
    active
      .filter((u) => u.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((u) => {
        const d = u.type === "DEPARTMENT" ? u.name : dept;
        const s = u.type === "SERVICE_LINE" ? u.name : sub;
        if (u.type === "TEAM" || u.members.length > 0)
          out.push({ unit: u, dept: d, sub: s, members: sorted(u.members) });
        walk(u.id, d, s);
      });
  };
  walk(null, "", "");
  return out;
}

/** Neighbouring columns with the same label become one merged cell. */
function band(
  cols: Col[],
  pick: (c: Col) => string,
  style: Record<string, unknown>,
) {
  const row: (Record<string, unknown> | null)[] = [];
  for (let i = 0; i < cols.length;) {
    let j = i + 1;
    while (j < cols.length && pick(cols[j]) === pick(cols[i])) j += 1;
    row.push({
      value: pick(cols[i]),
      columnSpan: j - i,
      align: "center",
      fontWeight: "bold",
      ...style,
    });
    for (let k = i + 1; k < j; k += 1) row.push(null);
    i = j;
  }
  return row;
}

/** Downloads the whole team structure as an Excel file: a sheet laid out like the portal, and a flat list for filtering. */
export async function downloadHierarchy(
  units: OrgUnitNode[],
  superAdmins?: OrgSuperAdmin[],
) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const cols = columns(units);
  const border = { borderColor: LINE, borderStyle: "thin" } as const;
  const rows = Math.max(1, ...cols.map((c) => c.members.length));

  const top = [
    {
      value: `Super Admin | ${(superAdmins ?? []).map((a) => a.name).join(", ") || "-"}`,
      columnSpan: Math.max(1, cols.length),
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#008069",
    },
    ...cols.slice(1).map(() => null),
  ];
  const hierarchy = [
    // Only someone who sees the whole company gets the Super Admin band.
    ...(superAdmins ? [top] : []),
    band(cols, (c) => c.dept, { backgroundColor: "#e4e8ea", ...border }),
    band(cols, (c) => c.sub, { backgroundColor: "#f0f2f5", ...border }),
    cols.map((c) => {
      const head = c.members.find((m) => m.position === "HEAD");
      return {
        value: `${c.unit.name} | ${head ? head.name : "No leader yet"}`,
        fontWeight: "bold",
        align: "center",
        backgroundColor: "#f0f2f5",
        ...border,
      };
    }),
    ...Array.from({ length: rows }, (_, r) =>
      cols.map((c) => {
        const m = c.members[r];
        return m
          ? {
              value: `${m.employeeId} - ${m.name}`,
              fontWeight: m.position === "HEAD" ? "bold" : undefined,
              ...border,
            }
          : { value: "", ...border };
      }),
    ),
  ];

  const head = [
    "Department",
    "Sub-department",
    "Team",
    "Unit type",
    "Employee ID",
    "Name",
    "Role",
    "Designation",
  ].map((value) => ({
    value,
    fontWeight: "bold",
    backgroundColor: "#f0f2f5",
  }));
  const list = [
    head,
    ...cols.flatMap((c) =>
      c.members.map((m) => [
        { value: c.dept },
        { value: c.sub },
        { value: c.unit.type === "TEAM" ? c.unit.name : "" },
        { value: TYPE[c.unit.type] },
        { value: m.employeeId },
        { value: m.name },
        { value: POSITION[m.position] },
        { value: m.designation ?? "" },
      ]),
    ),
  ];

  const date = new Date().toISOString().slice(0, 10);
  await writeXlsxFile([
    {
      data: hierarchy as never,
      sheet: "Hierarchy",
      columns: cols.map(() => ({ width: 34 })),
    },
    {
      data: list as never,
      sheet: "People list",
      columns: [18, 18, 20, 16, 14, 28, 12, 22].map((width) => ({ width })),
    },
  ]).toFile(`team-structure-${date}.xlsx`);
}
