export class WorkspaceError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 0) {
    super(message);
    this.status = status;
  }
}

export function normalizeWorkspaceOrigin(input: string): string {
  const value = input.trim();
  const address = /^https:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(value);
  if (!address) throw new WorkspaceError('请输入 HTTPS 工作台根地址，例如 https://studio.example.com。');

  const host = address[1].toLowerCase();
  const labels = host.split('.');
  const validLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (host.length > 253 || labels.length < 2 || !labels.every(label => validLabel.test(label)) ||
      !/^[a-z]/.test(labels[labels.length - 1])) {
    throw new WorkspaceError('请使用受系统信任的 HTTPS 域名连接。');
  }

  const port = address[2] === undefined ? 443 : Number(address[2]);
  if (port < 1 || port > 65535) throw new WorkspaceError('请输入有效的 HTTPS 端口。');
  return 'https://' + host + (port === 443 ? '' : ':' + port.toString());
}

export function workspaceCookie(headers: string[]): string {
  const matches: string[] = [];
  for (const header of headers) {
    const parts = header.split(';').map(part => part.trim());
    if (!/^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{16,256}$/.test(parts[0])) continue;
    const attributes = parts.slice(1).map(part => part.toLowerCase());
    if (attributes.includes('secure') && attributes.includes('httponly') &&
        parts.includes('Path=/ledger') && !attributes.some(part => part.startsWith('domain='))) {
      matches.push(parts[0]);
    }
  }
  if (matches.length !== 1) throw new WorkspaceError('服务器没有返回有效的工作台会话，请核对 HTTPS 配置。');
  return matches[0];
}
