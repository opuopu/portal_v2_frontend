// ADR 0102: where the version 1 addresses go. Notices and bookmarks still use them.

export type Query = Record<string, string | string[] | undefined>;

/** The order page of a project, with the rest of the old address's query kept. `item` points at a message. */
export function orderPath(projectId: string, query: Query = {}): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    for (const one of Array.isArray(v) ? v : [v]) if (one) sp.append(k, one);
  }
  const q = sp.toString();
  return `/orders/${encodeURIComponent(projectId)}${q ? `?${q}` : ''}`;
}

/** /my-work, and /my-work?project=ID, which opens that order. */
export function myWorkPath({ project, ...rest }: Query): string {
  const id = Array.isArray(project) ? project[0] : project;
  return id ? orderPath(id, rest) : '/orders';
}
