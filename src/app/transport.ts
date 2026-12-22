// The standalone browser build resolves this module to browser/workspace.ts.
export const browserOnly = false;
export const workspaceRequest = (url: string, init?: RequestInit) =>
  fetch(url, init);
export const originalUrl = (url: string) => url;
