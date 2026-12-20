// ADR 0102: where the version 1 addresses go. Notices and bookmarks still use them.

export type Query = Record<string, string | string[] | undefined>;

const params = (query: Query): string => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    for (const one of Array.isArray(v) ? v : [v]) if (one) sp.append(k, one);
  }
  return sp.toString();
};

/** A project's conversation on the Messages page. `item` points at a message, `order` at one order of several. */
export const chatPath = (projectId: string, { item, order }: Query = {}): string => `/messages?${params({ project: projectId, order, item })}`;

/** The order page of a project, with the rest of the old address's query kept. A message (`item`) opens in Messages. */
export function orderPath(projectId: string, query: Query = {}): string {
  if (query.item) return chatPath(projectId, query);
  const q = params(query);
  return `/orders/${encodeURIComponent(projectId)}${q ? `?${q}` : ''}`;
}

/** /my-work, and /my-work?project=ID, which opens that order. */
export function myWorkPath({ project, ...rest }: Query): string {
  const id = Array.isArray(project) ? project[0] : project;
  return id ? orderPath(id, rest) : '/orders';
}
