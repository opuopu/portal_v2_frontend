// The "People in this chat" panel beside a Direct Clients chat: its unsaved state.
// Pure functions only, so every rule (cascade, undo, who is in the chat) is unit-tested.

export type Kind = 'managers' | 'opsTeams' | 'opsMembers' | 'salesTeams' | 'salesMembers' | 'others';
export const KINDS: Kind[] = ['managers', 'opsTeams', 'opsMembers', 'salesTeams', 'salesMembers', 'others'];

export type PanelRole = 'SUPER_ADMIN' | 'OPS_MANAGER' | 'SALES_LEADER' | 'READ_ONLY';
export type ChatRole = 'SUPER_ADMIN' | 'OPS_MANAGER' | 'TEAM_LEADER' | 'SALES_LEADER' | 'MEMBER';
export type Leader = { id: string; name: string } | null;

export type PanelCan = {
  managers: 'many' | 'self' | 'none';
  opsTeams: 'any' | 'own' | 'none';
  opsMembers: 'any' | 'own' | 'none';
  salesTeams: 'many' | 'one' | 'none';
  salesMembers: 'any' | 'own' | 'none';
};

/** Who may see the client's phone numbers, emails and addresses in this chat. */
export type ContactPerson = { userId: string; name: string; sub: string; granted: boolean; byRole: boolean; locked: boolean };
export type PanelContact = { can: 'any' | 'own' | 'none'; people: ContactPerson[] };

export type PeoplePanelData = {
  version: string | number;
  role: PanelRole;
  can: PanelCan;
  managers: { id: string; name: string; active: boolean; locked: boolean }[];
  opsTeams: { id: string; name: string; managerId: string; managerName: string; mine: boolean; leader: Leader; locked: boolean }[];
  opsMembers: { userId: string; name: string; teamIds: string[]; active: boolean; locked: boolean }[];
  salesTeams: { id: string; name: string; leader: Leader; locked: boolean }[];
  salesMembers: { userId: string; name: string; salesTeamId: string; active: boolean; locked: boolean }[];
  others: { userId: string; name: string; side: string; active: boolean; locked: boolean }[];
  inChat: { userId: string; name: string; role: ChatRole; why: 'Always' | 'Auto' | 'Member'; active: boolean; removable: boolean }[];
  contact?: PanelContact;
};

export type OptionItem = { id: string; name: string; sub: string; auto: boolean; locked: boolean };
export type OptionGroup = { id: string; title: string; items: OptionItem[] };

export type PeopleSaveBody = {
  version: string | number;
  managerIds: string[];
  opsTeamIds: string[];
  opsMemberIds: string[];
  salesTeamIds: string[];
  salesMemberIds: string[];
  otherIds: string[];
  /** The full granted list; sent only when it changed. */
  contactIds?: string[];
};

export type Sel = Record<Kind, string[]>;

/** What the panel knows about names and links. It grows as dropdowns load more options. */
export type Catalog = {
  names: Record<Kind, Record<string, string>>;
  teamManager: Record<string, string>;
  teamLeader: Record<string, Leader>;
  salesLeader: Record<string, Leader>;
  memberTeams: Record<string, string[]>;
  salesMemberTeam: Record<string, string>;
  /** `${kind}:${id}` keys. */
  locked: Record<string, true>;
  inactive: Record<string, true>;
};

const emptyNames = (): Record<Kind, Record<string, string>> => ({ managers: {}, opsTeams: {}, opsMembers: {}, salesTeams: {}, salesMembers: {}, others: {} });
export const key = (kind: Kind, id: string) => `${kind}:${id}`;

export function fromPanel(d: PeoplePanelData): { sel: Sel; catalog: Catalog } {
  const c: Catalog = { names: emptyNames(), teamManager: {}, teamLeader: {}, salesLeader: {}, memberTeams: {}, salesMemberTeam: {}, locked: {}, inactive: {} };
  const flag = (kind: Kind, id: string, locked: boolean, active = true) => {
    if (locked) c.locked[key(kind, id)] = true;
    if (!active) c.inactive[key(kind, id)] = true;
  };
  for (const m of d.managers) {
    c.names.managers[m.id] = m.name;
    flag('managers', m.id, m.locked, m.active);
  }
  for (const t of d.opsTeams) {
    c.names.opsTeams[t.id] = t.name;
    c.teamManager[t.id] = t.managerId;
    c.teamLeader[t.id] = t.leader;
    if (!c.names.managers[t.managerId]) c.names.managers[t.managerId] = t.managerName;
    flag('opsTeams', t.id, t.locked);
  }
  for (const p of d.opsMembers) {
    c.names.opsMembers[p.userId] = p.name;
    c.memberTeams[p.userId] = [...p.teamIds];
    flag('opsMembers', p.userId, p.locked, p.active);
  }
  for (const t of d.salesTeams) {
    c.names.salesTeams[t.id] = t.name;
    c.salesLeader[t.id] = t.leader;
    flag('salesTeams', t.id, t.locked);
  }
  for (const p of d.salesMembers) {
    c.names.salesMembers[p.userId] = p.name;
    c.salesMemberTeam[p.userId] = p.salesTeamId;
    flag('salesMembers', p.userId, p.locked, p.active);
  }
  for (const p of d.others) {
    c.names.others[p.userId] = p.name;
    flag('others', p.userId, p.locked, p.active);
  }
  const sel: Sel = {
    managers: d.managers.map((m) => m.id),
    opsTeams: d.opsTeams.map((t) => t.id),
    opsMembers: d.opsMembers.map((p) => p.userId),
    salesTeams: d.salesTeams.map((t) => t.id),
    salesMembers: d.salesMembers.map((p) => p.userId),
    others: d.others.map((p) => p.userId),
  };
  return { sel, catalog: c };
}

const leaderFromSub = (sub: string): Leader | undefined => {
  const m = /^Leader:\s*(.+)$/.exec(sub.trim());
  return m ? { id: '', name: m[1] } : undefined;
};

/** Adds what a dropdown's options say (names, which team a person is in, who leads it). */
export function mergeOptions(c: Catalog, kind: Kind, groups: OptionGroup[]): Catalog {
  const n: Catalog = {
    ...c,
    names: { ...c.names, [kind]: { ...c.names[kind] } },
    teamManager: { ...c.teamManager },
    teamLeader: { ...c.teamLeader },
    salesLeader: { ...c.salesLeader },
    memberTeams: { ...c.memberTeams },
    salesMemberTeam: { ...c.salesMemberTeam },
    locked: { ...c.locked },
  };
  for (const g of groups) {
    for (const it of g.items) {
      if (it.locked) n.locked[key(kind, it.id)] = true;
      if (kind === 'opsMembers' && it.auto) {
        n.teamLeader[g.id] = { id: it.id, name: it.name };
        continue;
      }
      if (kind === 'salesMembers' && it.auto) {
        n.salesLeader[g.id] = { id: it.id, name: it.name };
        continue;
      }
      n.names[kind][it.id] = it.name;
      if (kind === 'opsTeams') {
        n.teamManager[it.id] = g.id;
        const l = leaderFromSub(it.sub);
        if (l && !n.teamLeader[it.id]) n.teamLeader[it.id] = l;
      } else if (kind === 'salesTeams') {
        const l = leaderFromSub(it.sub);
        if (l && !n.salesLeader[it.id]) n.salesLeader[it.id] = l;
      } else if (kind === 'opsMembers') {
        const teams = n.memberTeams[it.id] ?? [];
        if (!teams.includes(g.id)) n.memberTeams[it.id] = [...teams, g.id];
      } else if (kind === 'salesMembers') {
        n.salesMemberTeam[it.id] = g.id;
      }
    }
  }
  return n;
}

const without = (list: string[], id: string) => list.filter((x) => x !== id);
const withId = (list: string[], id: string) => (list.includes(id) ? list : [...list, id]);

/** Takes one thing out, and what hangs on it: a manager's teams, a team's members. */
export function remove(sel: Sel, c: Catalog, kind: Kind, id: string): Sel {
  let s: Sel = { ...sel, [kind]: without(sel[kind], id) };
  if (kind === 'managers') {
    for (const t of sel.opsTeams.filter((t) => c.teamManager[t] === id)) s = remove(s, c, 'opsTeams', t);
  } else if (kind === 'opsTeams') {
    // A person in two chosen teams stays while any of them is still chosen.
    s.opsMembers = s.opsMembers.filter((m) => {
      const teams = c.memberTeams[m];
      return !teams?.length || teams.some((t) => s.opsTeams.includes(t));
    });
  } else if (kind === 'salesTeams') {
    s.salesMembers = s.salesMembers.filter((m) => {
      const t = c.salesMemberTeam[m];
      return !t || s.salesTeams.includes(t);
    });
  }
  return s;
}

export function add(sel: Sel, c: Catalog, kind: Kind, id: string, single = false): Sel {
  let s = sel;
  if (single) for (const other of sel[kind].filter((x) => x !== id)) s = remove(s, c, kind, other);
  return { ...s, [kind]: withId(s[kind], id) };
}

export function toggle(sel: Sel, c: Catalog, kind: Kind, id: string, single = false): Sel {
  return sel[kind].includes(id) ? remove(sel, c, kind, id) : add(sel, c, kind, id, single);
}

export type Wanted = { key: string; userId: string | null; name: string; role: ChatRole; teams: string[] };
const RANK: Record<ChatRole, number> = { SUPER_ADMIN: 0, OPS_MANAGER: 1, TEAM_LEADER: 2, SALES_LEADER: 3, MEMBER: 4 };

/** Everyone the current choice puts in the chat, Super Admin aside. */
export function wantedPeople(sel: Sel, c: Catalog): Map<string, Wanted> {
  const out = new Map<string, Wanted>();
  const put = (userId: string | null, k: string, name: string, role: ChatRole, team?: string) => {
    const was = out.get(k);
    if (!was) out.set(k, { key: k, userId, name, role, teams: team ? [team] : [] });
    else {
      if (RANK[role] < RANK[was.role]) was.role = role;
      if (team && !was.teams.includes(team)) was.teams.push(team);
    }
  };
  for (const m of sel.managers) put(m, m, c.names.managers[m] ?? 'Unknown', 'OPS_MANAGER');
  for (const t of sel.opsTeams) {
    const m = c.teamManager[t];
    if (m && sel.managers.includes(m)) put(m, m, c.names.managers[m] ?? 'Unknown', 'OPS_MANAGER', c.names.opsTeams[t]);
    const l = c.teamLeader[t];
    if (l) put(l.id || null, l.id || `leader:${t}`, l.name, 'TEAM_LEADER', c.names.opsTeams[t]);
  }
  for (const t of sel.salesTeams) {
    const l = c.salesLeader[t];
    if (l) put(l.id || null, l.id || `sales-leader:${t}`, l.name, 'SALES_LEADER', c.names.salesTeams[t]);
  }
  for (const m of sel.opsMembers) {
    const teams = (c.memberTeams[m] ?? []).filter((t) => sel.opsTeams.includes(t));
    if (teams.length === 0) put(m, m, c.names.opsMembers[m] ?? 'Unknown', 'MEMBER');
    for (const t of teams) put(m, m, c.names.opsMembers[m] ?? 'Unknown', 'MEMBER', c.names.opsTeams[t]);
  }
  for (const m of sel.salesMembers) put(m, m, c.names.salesMembers[m] ?? 'Unknown', 'MEMBER', c.names.salesTeams[c.salesMemberTeam[m]]);
  for (const m of sel.others) put(m, m, c.names.others[m] ?? 'Unknown', 'MEMBER');
  return out;
}

const KIND_WORD: Record<Kind, string> = {
  managers: 'Ops Manager',
  opsTeams: 'Operation team',
  opsMembers: 'Member',
  salesTeams: 'Sales team',
  salesMembers: 'Sales member',
  others: 'Member from another team',
};
export const kindWord = (k: Kind) => KIND_WORD[k];
export const nameOf = (c: Catalog, kind: Kind, id: string) => c.names[kind][id] ?? 'Unknown';

/** Who a removal also takes out, for the confirm dialog. Empty: no dialog needed. */
export function cascadePreview(sel: Sel, c: Catalog, kind: Kind, id: string): { title: string; takes: string[] } {
  const after = remove(sel, c, kind, id);
  const takes: string[] = [];
  if (kind === 'managers') for (const t of sel.opsTeams.filter((t) => !after.opsTeams.includes(t))) takes.push(`${nameOf(c, 'opsTeams', t)} (team)`);
  const before = wantedPeople(sel, c);
  const now = wantedPeople(after, c);
  for (const [k, p] of before) {
    if (now.has(k) || (kind !== 'opsTeams' && kind !== 'salesTeams' && k === id)) continue;
    takes.push(p.role === 'TEAM_LEADER' || p.role === 'SALES_LEADER' ? `${p.name} (leader)` : p.name);
  }
  return { title: `Remove ${KIND_WORD[kind].toLowerCase()} ${nameOf(c, kind, id)}?`, takes };
}

export type Change = { kind: Kind; id: string; type: 'add' | 'remove'; label: string };

/** Every difference from what is saved, in a fixed order. */
export function changes(saved: Sel, sel: Sel, c: Catalog): Change[] {
  const out: Change[] = [];
  for (const kind of KINDS) {
    for (const id of sel[kind]) if (!saved[kind].includes(id)) out.push({ kind, id, type: 'add', label: `${KIND_WORD[kind]} ${nameOf(c, kind, id)} added` });
    for (const id of saved[kind]) if (!sel[kind].includes(id)) out.push({ kind, id, type: 'remove', label: `${KIND_WORD[kind]} ${nameOf(c, kind, id)} removed` });
  }
  return out;
}

/** Brings one saved thing back, with what it needs: a team's manager, a member's team. */
export function restore(sel: Sel, saved: Sel, c: Catalog, kind: Kind, id: string): Sel {
  let s: Sel = { ...sel, [kind]: withId(sel[kind], id) };
  if (kind === 'opsTeams') {
    const m = c.teamManager[id];
    if (m && !s.managers.includes(m)) s = restore(s, saved, c, 'managers', m);
  } else if (kind === 'opsMembers') {
    const teams = c.memberTeams[id] ?? [];
    if (teams.length && !teams.some((t) => s.opsTeams.includes(t))) for (const t of teams.filter((t) => saved.opsTeams.includes(t))) s = restore(s, saved, c, 'opsTeams', t);
  } else if (kind === 'salesMembers') {
    const t = c.salesMemberTeam[id];
    if (t && !s.salesTeams.includes(t)) s = restore(s, saved, c, 'salesTeams', t);
  }
  return s;
}

/** Like restore, and also brings back what was saved under it. */
export function restoreDeep(sel: Sel, saved: Sel, c: Catalog, kind: Kind, id: string): Sel {
  let s = restore(sel, saved, c, kind, id);
  if (kind === 'managers') for (const t of saved.opsTeams.filter((t) => c.teamManager[t] === id)) s = restoreDeep(s, saved, c, 'opsTeams', t);
  if (kind === 'opsTeams') for (const m of saved.opsMembers.filter((m) => c.memberTeams[m]?.includes(id))) s = { ...s, opsMembers: withId(s.opsMembers, m) };
  if (kind === 'salesTeams') for (const m of saved.salesMembers.filter((m) => c.salesMemberTeam[m] === id)) s = { ...s, salesMembers: withId(s.salesMembers, m) };
  return s;
}

export function undoChange(sel: Sel, saved: Sel, c: Catalog, ch: Change): Sel {
  return ch.type === 'add' ? remove(sel, c, ch.kind, ch.id) : restore(sel, saved, c, ch.kind, ch.id);
}

/** The Undo on a person who will leave: brings back everything saved that kept them in. */
export function restorePerson(sel: Sel, saved: Sel, c: Catalog, userId: string): Sel {
  let s = sel;
  if (saved.managers.includes(userId)) s = restoreDeep(s, saved, c, 'managers', userId);
  for (const t of saved.opsTeams.filter((t) => c.teamLeader[t]?.id === userId)) s = restoreDeep(s, saved, c, 'opsTeams', t);
  for (const t of saved.salesTeams.filter((t) => c.salesLeader[t]?.id === userId)) s = restoreDeep(s, saved, c, 'salesTeams', t);
  for (const k of ['opsMembers', 'salesMembers', 'others'] as const) if (saved[k].includes(userId)) s = restore(s, saved, c, k, userId);
  return s;
}

/** Takes a member out of whichever member lists hold them. */
export function removeMember(sel: Sel, userId: string): Sel {
  return { ...sel, opsMembers: without(sel.opsMembers, userId), salesMembers: without(sel.salesMembers, userId), others: without(sel.others, userId) };
}

export type ChatRow = { key: string; userId: string | null; name: string; role: ChatRole; why: 'Always' | 'Auto' | 'Member'; active: boolean; removable: boolean; isNew: boolean; leaving: boolean; teams: string[] };

/** "In this chat": who is there now, who joins on Save (new) and who leaves on Save. */
export function chatRows(d: PeoplePanelData, sel: Sel, c: Catalog, canRemoveNewMember: boolean): ChatRow[] {
  const wanted = wantedPeople(sel, c);
  const savedWanted = wantedPeople(fromPanel(d).sel, c);
  const rows: ChatRow[] = d.inChat.map((p) => {
    const w = wanted.get(p.userId) ?? savedWanted.get(p.userId);
    return { key: p.userId, userId: p.userId, name: p.name, role: p.role, why: p.why, active: p.active, removable: p.removable && p.role === 'MEMBER', isNew: false, leaving: p.role !== 'SUPER_ADMIN' && !wanted.has(p.userId), teams: w?.teams ?? [] };
  });
  const there = new Set(d.inChat.map((p) => p.userId));
  for (const w of wanted.values()) {
    if (there.has(w.key)) continue;
    rows.push({ key: w.key, userId: w.userId, name: w.name, role: w.role, why: w.role === 'MEMBER' ? 'Member' : 'Auto', active: true, removable: w.role === 'MEMBER' && canRemoveNewMember, isNew: true, leaving: false, teams: w.teams });
  }
  // Super Admin, Ops Managers, Team Leaders, Sales Leaders, then members; A to Z inside each.
  return rows.sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name));
}

/** "In this chat · N": everyone who stays or joins, Super Admins included. */
export const countInChat = (rows: ChatRow[]) => rows.filter((r) => !r.leaving).length;

/** The same count for what is saved: the chat header's "People · N" uses it, so both always match. */
export function savedChatCount(d: PeoplePanelData): number {
  const { sel, catalog } = fromPanel(d);
  return countInChat(chatRows(d, sel, catalog, false));
}

export const grantedContacts = (d: PeoplePanelData): string[] => (d.contact?.people ?? []).filter((p) => p.granted).map((p) => p.userId);

export type ContactChange = { kind: 'contacts'; id: string; type: 'add' | 'remove'; label: string };

export function contactChanges(people: ContactPerson[], saved: string[], now: string[]): ContactChange[] {
  const change = (id: string, type: ContactChange['type']): ContactChange => ({ kind: 'contacts', id, type, label: `Contact access: ${people.find((p) => p.userId === id)?.name ?? 'Unknown'}` });
  return [...now.filter((id) => !saved.includes(id)).map((id) => change(id, 'add')), ...saved.filter((id) => !now.includes(id)).map((id) => change(id, 'remove'))];
}

export const toggleContact = (ids: string[], id: string) => (ids.includes(id) ? without(ids, id) : [...ids, id]);

export const toBody = (sel: Sel, version: string | number, contactIds?: string[]): PeopleSaveBody => ({
  ...(contactIds && { contactIds }),
  version,
  managerIds: sel.managers,
  opsTeamIds: sel.opsTeams,
  opsMemberIds: sel.opsMembers,
  salesTeamIds: sel.salesTeams,
  salesMemberIds: sel.salesMembers,
  otherIds: sel.others,
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const opsSummary = (s: Sel) => `${plural(s.managers.length, 'manager')} · ${plural(s.opsTeams.length, 'team')} · ${plural(s.opsMembers.length + s.others.length, 'member')}`;
export const salesSummary = (s: Sel) => `${plural(s.salesTeams.length, 'team')} · ${plural(s.salesMembers.length, 'member')}`;

/** "+2 −1" for what changed in one dropdown since it was opened. */
export function changedSince(before: Sel, after: Sel, kind: Kind): string {
  const plus = after[kind].filter((x) => !before[kind].includes(x)).length;
  const minus = before[kind].filter((x) => !after[kind].includes(x)).length;
  return [plus && `+${plus}`, minus && `−${minus}`].filter(Boolean).join(' ');
}

export const PANEL_MIN = 300;
export const PANEL_MAX = 640;
export const PANEL_DEFAULT = 360;
export const TWO_COLUMNS_FROM = 480;
export const clampWidth = (w: number) => Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.round(w)));
export const widthKey = (userId: string) => `dc-people-width:${userId}`;
export function readWidth(raw: string | null): number {
  const n = Number(raw);
  return raw && Number.isFinite(n) ? clampWidth(n) : PANEL_DEFAULT;
}
