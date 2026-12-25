/** Shareable dish URL — the existing /product/:id route. */
export const dishSharePath = (id: string) => `/product/${encodeURIComponent(id)}`;
export const dishShareUrl = (origin: string, id: string) =>
  `${origin.replace(/\/$/, "")}${dishSharePath(id)}`;
