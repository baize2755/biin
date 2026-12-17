import { http } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';
import {
  WorkspaceApi, WorkspaceRequest, WorkspaceResponse, WorkspaceTransport
} from '../model/Workspace';

export { WorkspaceError } from '../model/Workspace';

class HarmonyTransport implements WorkspaceTransport {
  async send(request: WorkspaceRequest): Promise<WorkspaceResponse> {
    const headers: Record<string, string> = { 'Accept': 'application/json' };
    if (request.cookie) headers['Cookie'] = request.cookie;
    if (request.body !== undefined) {
      headers['Origin'] = request.origin;
      headers['Content-Type'] = 'application/json';
    }

    const options: http.HttpRequestOptions = {
      method: request.body === undefined ? http.RequestMethod.GET : http.RequestMethod.POST,
      header: headers,
      expectDataType: http.HttpDataType.STRING,
      usingCache: false,
      connectTimeout: 10000,
      readTimeout: 20000,
      maxLimit: 4 * 1024 * 1024,
      maxRedirects: 0
    };
    if (request.body !== undefined) options.extraData = request.body;

    const connection = http.createHttp();
    try {
      const response = await connection.request(request.url, options);
      return {
        status: response.responseCode,
        body: typeof response.result === 'string' ? response.result : '',
        setCookies: this.sessionHeaders(response)
      };
    } catch (error) {
      // Harmony raises this error instead of returning the blocked redirect response.
      if ((error as BusinessError).code === 2300047) {
        return { status: 302, body: '', setCookies: [] };
      }
      throw error as Error;
    } finally {
      connection.destroy();
    }
  }

  private sessionHeaders(response: http.HttpResponse): string[] {
    const headers = response.header as Record<string, string | string[]>;
    if (headers) {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() !== 'set-cookie') continue;
        const value = headers[key];
        if (typeof value === 'string') return [value];
        if (Array.isArray(value)) return value;
      }
    }
    return [];
  }
}

export class WorkspaceClient extends WorkspaceApi {
  constructor(address: string) {
    super(address, new HarmonyTransport());
  }
}
