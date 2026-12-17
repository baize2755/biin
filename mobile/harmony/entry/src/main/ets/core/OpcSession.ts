interface OpcActor {
  id?: string;
  source?: string;
  username?: string;
  isWorkspaceOwner?: boolean;
  roles?: string[];
  permissions?: string[];
}

interface OpcAuthReply {
  authenticated?: boolean;
  actor?: OpcActor;
}

export interface OpcIdentity {
  accountId: string;
  username: string;
  isWorkspaceOwner: boolean;
  permissionKey: string;
  offlineAllowed: boolean;
}

export function readOpcIdentity(body: string): OpcIdentity | undefined {
  let reply: OpcAuthReply;
  try {
    reply = JSON.parse(body) as OpcAuthReply;
  } catch (_) {
    return undefined;
  }
  const actor = reply?.actor;
  if (reply?.authenticated !== true || !actor || actor.source !== 'local' ||
      typeof actor.id !== 'string' || !actor.id || typeof actor.username !== 'string' || !actor.username ||
      !Array.isArray(actor.roles) || !actor.roles.every(role => typeof role === 'string') ||
      !Array.isArray(actor.permissions) || !actor.permissions.every(permission => typeof permission === 'string')) {
    return undefined;
  }

  const roles = actor.roles.slice().sort();
  const permissions = actor.permissions.slice().sort();
  return {
    accountId: actor.id,
    username: actor.username,
    isWorkspaceOwner: actor.isWorkspaceOwner === true,
    permissionKey: JSON.stringify([roles, permissions]),
    offlineAllowed: permissions.includes('finance.read') && !roles.includes('employee') && !roles.includes('contractor')
  };
}

export function isOpcSessionCookie(cookie: string): boolean {
  return typeof cookie === 'string' && /^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{16,256}$/.test(cookie);
}

export function opcCookieExpiry(headers: string[], cookie: string, now: number = Date.now()): number {
  if (!isOpcSessionCookie(cookie)) return 0;

  const matches = headers.map(header => header.split(';').map(part => part.trim())).filter(parts => parts[0] === cookie);
  if (matches.length !== 1) return 0;

  const lifetimes = matches[0].slice(1).filter(part => /^max-age\s*=/i.test(part));
  if (lifetimes.length !== 1) return 0;

  const lifetime = /^max-age=(\d+)$/i.exec(lifetimes[0]);
  if (!lifetime) return 0;

  const maxAge = Number(lifetime[1]);
  const expiresAt = Math.floor(now / 1000) + maxAge;
  return maxAge > 0 && Number.isSafeInteger(expiresAt) ? expiresAt : 0;
}
