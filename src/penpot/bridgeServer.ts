import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import type { PenpotBridgeSessionState, PenpotDslDocument, PenpotExportFrame } from '../types';
import { cloneDslDocument, clonePenpotExportFrame, validatePenpotExportFrame } from './validators';

interface LoggerLike {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}

interface SessionState {
  token: string;
  pendingDesign?: PenpotDslDocument;
  latestExport?: PenpotExportFrame;
  lastDesignQueuedAt?: string;
  lastDesignConsumedAt?: string;
  lastExportReceivedAt?: string;
  waiters: Array<{
    resolve: (value: PenpotExportFrame) => void;
    reject: (reason?: unknown) => void;
    timer: NodeJS.Timeout;
  }>;
}

interface BridgeResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }

  return JSON.parse(raw) as unknown;
}

function writeJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('content-length', Buffer.byteLength(body));
  response.end(body);
}

function withCors(response: ServerResponse): void {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Session-Token');
}

function parseSessionToken(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  return undefined;
}

function pluginContentType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  switch (ext) {
    case '.json':
      return 'application/json; charset=utf-8';
    case '.js':
      return 'application/javascript; charset=utf-8';
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.png':
      return 'image/png';
    default:
      return 'text/plain; charset=utf-8';
  }
}

export class PenpotBridgeServer {
  private server?: Server;
  private port = 0;
  private readonly sessions = new Map<string, SessionState>();

  constructor(
    private readonly options: {
      pluginRootDir: string;
      logger: LoggerLike;
    },
  ) {}

  get isRunning(): boolean {
    return Boolean(this.server);
  }

  get baseUrl(): string {
    if (!this.server || this.port <= 0) {
      throw new Error('Bridge server is not running.');
    }
    return `http://127.0.0.1:${this.port}`;
  }

  get pluginManifestUrl(): string {
    return `${this.baseUrl}/plugin/manifest.json`;
  }

  async start(port: number): Promise<void> {
    if (this.server && this.port === port) {
      return;
    }

    if (this.server) {
      await this.stop();
    }

    const server = createServer((request, response) => {
      void this.handleRequest(request, response);
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });

    this.server = server;
    this.port = port;
    this.options.logger.info(`Penpot bridge server started at ${this.baseUrl}`);
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    const active = this.server;
    this.server = undefined;
    this.port = 0;

    await new Promise<void>((resolve, reject) => {
      active.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });

    this.sessions.clear();
  }

  startSession(): { sessionToken: string; bridgeUrl: string; pluginManifestUrl: string } {
    if (!this.server) {
      throw new Error('Bridge server is not running.');
    }

    const token = randomUUID();
    this.sessions.set(token, {
      token,
      waiters: [],
    });

    return {
      sessionToken: token,
      bridgeUrl: this.baseUrl,
      pluginManifestUrl: `${this.pluginManifestUrl}?${new URLSearchParams({
        sessionToken: token,
        bridgeUrl: this.baseUrl,
      }).toString()}`,
    };
  }

  queueDesign(sessionToken: string, dsl: PenpotDslDocument): void {
    const session = this.getSession(sessionToken);
    session.pendingDesign = cloneDslDocument(dsl);
    session.lastDesignQueuedAt = new Date().toISOString();
    session.latestExport = undefined;
  }

  consumePendingDesign(sessionToken: string): PenpotDslDocument | undefined {
    const session = this.getSession(sessionToken);
    const value = session.pendingDesign ? cloneDslDocument(session.pendingDesign) : undefined;
    session.pendingDesign = undefined;
    if (value) {
      session.lastDesignConsumedAt = new Date().toISOString();
    }
    return value;
  }

  pushExport(sessionToken: string, frame: PenpotExportFrame): void {
    const session = this.getSession(sessionToken);
    const cloned = clonePenpotExportFrame(frame);
    session.latestExport = cloned;
    session.lastExportReceivedAt = new Date().toISOString();

    const waiters = [...session.waiters];
    session.waiters = [];
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(clonePenpotExportFrame(cloned));
    }
  }

  async waitForExport(sessionToken: string, timeoutMs: number): Promise<PenpotExportFrame> {
    const session = this.getSession(sessionToken);
    if (session.latestExport) {
      return clonePenpotExportFrame(session.latestExport);
    }

    return new Promise<PenpotExportFrame>((resolve, reject) => {
      const timer = setTimeout(() => {
        session.waiters = session.waiters.filter((entry) => entry.timer !== timer);
        reject(new Error('Timed out waiting for Penpot selected frame export.'));
      }, timeoutMs);

      session.waiters.push({
        resolve,
        reject,
        timer,
      });
    });
  }

  private getSession(sessionToken: string): SessionState {
    const session = this.sessions.get(sessionToken);
    if (!session) {
      throw new Error('Unknown or expired Penpot bridge session token.');
    }
    return session;
  }

  getSessionState(sessionToken: string): PenpotBridgeSessionState {
    const session = this.getSession(sessionToken);
    return {
      sessionToken: session.token,
      hasPendingDesign: Boolean(session.pendingDesign),
      hasExport: Boolean(session.latestExport),
      lastDesignQueuedAt: session.lastDesignQueuedAt,
      lastDesignConsumedAt: session.lastDesignConsumedAt,
      lastExportReceivedAt: session.lastExportReceivedAt,
    };
  }

  private async servePluginFile(relativePath: string, response: ServerResponse): Promise<void> {
    const target = normalize(join(this.options.pluginRootDir, relativePath));
    if (!target.startsWith(normalize(this.options.pluginRootDir))) {
      writeJson(response, 400, {
        ok: false,
        error: 'Invalid plugin path.',
      } satisfies BridgeResponse<never>);
      return;
    }

    try {
      const content = await readFile(target);
      response.statusCode = 200;
      response.setHeader('content-type', pluginContentType(target));
      response.end(content);
    } catch {
      this.options.logger.warn(`Plugin file not found: ${target}`);
      writeJson(response, 404, {
        ok: false,
        error: 'Plugin file not found.',
      } satisfies BridgeResponse<never>);
    }
  }

  private async servePluginManifest(url: URL, response: ServerResponse): Promise<void> {
    const target = normalize(join(this.options.pluginRootDir, 'manifest.json'));

    try {
      const manifestText = await readFile(target, 'utf8');
      const manifest = JSON.parse(manifestText) as Record<string, unknown>;
      const codeQuery = new URLSearchParams();

      const sessionToken = parseSessionToken(url.searchParams.get('sessionToken'));
      if (sessionToken) {
        codeQuery.set('sessionToken', sessionToken);
      }

      const bridgeUrl = url.searchParams.get('bridgeUrl')?.trim();
      if (bridgeUrl) {
        codeQuery.set('bridgeUrl', bridgeUrl);
      } else if (sessionToken) {
        codeQuery.set('bridgeUrl', this.baseUrl);
      }

      const querySuffix = codeQuery.toString() ? `?${codeQuery.toString()}` : '';
      manifest.code = `main.js${querySuffix}`;
      writeJson(response, 200, manifest);
    } catch {
      this.options.logger.warn(`Plugin manifest not found: ${target}`);
      writeJson(response, 404, {
        ok: false,
        error: 'Plugin manifest not found.',
      } satisfies BridgeResponse<never>);
    }
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    withCors(response);
    if (request.method === 'OPTIONS') {
      response.statusCode = 204;
      response.end();
      return;
    }

    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const method = (request.method ?? 'GET').toUpperCase();

    try {
      if (method === 'GET' && url.pathname === '/health') {
        writeJson(response, 200, {
          ok: true,
          data: {
            running: true,
            port: this.port,
          },
        } satisfies BridgeResponse<{ running: boolean; port: number }>);
        return;
      }

      if (method === 'GET' && url.pathname.startsWith('/plugin/')) {
        const relativePath = url.pathname.slice('/plugin/'.length);
        if (!relativePath) {
          writeJson(response, 404, {
            ok: false,
            error: 'Plugin asset not found.',
          } satisfies BridgeResponse<never>);
          return;
        }

        if (relativePath === 'manifest.json') {
          await this.servePluginManifest(url, response);
          return;
        }

        await this.servePluginFile(relativePath, response);
        return;
      }

      if (method === 'POST' && url.pathname === '/session/start') {
        writeJson(response, 200, {
          ok: true,
          data: this.startSession(),
        } satisfies BridgeResponse<{ sessionToken: string; bridgeUrl: string; pluginManifestUrl: string }>);
        return;
      }

      if (method === 'GET' && url.pathname === '/session/state') {
        const sessionToken = parseSessionToken(url.searchParams.get('sessionToken'));
        if (!sessionToken) {
          writeJson(response, 400, {
            ok: false,
            error: 'sessionToken is required.',
          } satisfies BridgeResponse<never>);
          return;
        }

        writeJson(response, 200, {
          ok: true,
          data: this.getSessionState(sessionToken),
        } satisfies BridgeResponse<PenpotBridgeSessionState>);
        return;
      }

      if (method === 'POST' && url.pathname === '/design/apply') {
        const body = (await readJsonBody(request)) as Record<string, unknown>;
        const sessionToken = parseSessionToken(body.sessionToken);
        if (!sessionToken) {
          writeJson(response, 400, {
            ok: false,
            error: 'sessionToken is required.',
          } satisfies BridgeResponse<never>);
          return;
        }

        const dsl = body.dsl as PenpotDslDocument | undefined;
        if (!dsl) {
          writeJson(response, 400, {
            ok: false,
            error: 'dsl is required.',
          } satisfies BridgeResponse<never>);
          return;
        }

        this.queueDesign(sessionToken, dsl);
        writeJson(response, 200, {
          ok: true,
          data: { queued: true },
        } satisfies BridgeResponse<{ queued: boolean }>);
        return;
      }

      if (method === 'GET' && url.pathname === '/design/next') {
        const sessionToken = parseSessionToken(url.searchParams.get('sessionToken'));
        if (!sessionToken) {
          writeJson(response, 400, {
            ok: false,
            error: 'sessionToken is required.',
          } satisfies BridgeResponse<never>);
          return;
        }

        const dsl = this.consumePendingDesign(sessionToken);
        writeJson(response, 200, {
          ok: true,
          data: {
            hasDesign: Boolean(dsl),
            dsl,
          },
        } satisfies BridgeResponse<{ hasDesign: boolean; dsl?: PenpotDslDocument }>);
        return;
      }

      if (method === 'POST' && url.pathname === '/export/frame') {
        const body = (await readJsonBody(request)) as Record<string, unknown>;
        const tokenFromHeader = parseSessionToken(request.headers['x-session-token']);
        const tokenFromBody = parseSessionToken(body.sessionToken);
        const sessionToken = tokenFromHeader ?? tokenFromBody;

        if (!sessionToken) {
          writeJson(response, 400, {
            ok: false,
            error: 'sessionToken is required.',
          } satisfies BridgeResponse<never>);
          return;
        }

        const validated = validatePenpotExportFrame(body.frame);
        if (!validated.ok) {
          writeJson(response, 400, {
            ok: false,
            error: validated.error,
          } satisfies BridgeResponse<never>);
          return;
        }

        this.pushExport(sessionToken, validated.data);
        writeJson(response, 200, {
          ok: true,
          data: {
            accepted: true,
          },
        } satisfies BridgeResponse<{ accepted: boolean }>);
        return;
      }

      writeJson(response, 404, {
        ok: false,
        error: `Unknown route: ${method} ${url.pathname}`,
      } satisfies BridgeResponse<never>);
    } catch (error) {
      this.options.logger.error('Penpot bridge request failed', error);
      writeJson(response, 500, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      } satisfies BridgeResponse<never>);
    }
  }
}
