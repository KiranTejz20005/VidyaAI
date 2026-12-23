import { test as base, expect, type Page } from '@playwright/test';

export { expect };

export type Role = 'STUDENT' | 'TEACHER' | 'ADMIN' | 'SUPER_ADMIN';

export interface MockUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  organizationId: string;
  organizationName: string;
  departmentId: null;
  departmentName: null;
  preferences: Record<string, never>;
  hasCompletedOnboarding: boolean;
}

export function mockUser(role: Role): MockUser {
  return {
    id: `user-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@school.test`,
    firstName: 'Test',
    lastName: 'User',
    role,
    organizationId: 'org-1',
    organizationName: 'Test School',
    departmentId: null,
    departmentName: null,
    preferences: {},
    hasCompletedOnboarding: true,
  };
}

export interface MockRequest {
  method: string;
  /** Without the /api/v1 prefix and without the query string. */
  path: string;
  body: unknown;
  /** The body as sent, for multipart forms. */
  rawBody: string;
}

interface MockReply {
  status?: number;
  body: unknown;
}

type Handler = (request: MockRequest) => MockReply;

export class MockApi {
  readonly requests: MockRequest[] = [];
  private readonly handlers = new Map<string, Handler>();
  private user: MockUser | null = null;

  constructor() {
    // Signed out until a test signs somebody in.
    this.on('GET /auth/public-organizations', () => ({ body: { success: true, data: [] } }));
    this.on('POST /auth/refresh', () =>
      this.user
        ? { body: { success: true, data: { accessToken: 'mock-token' } } }
        : { status: 401, body: { success: false, error: 'No refresh token' } },
    );
    this.on('GET /auth/me', () =>
      this.user
        ? { body: { success: true, data: this.user } }
        : { status: 401, body: { success: false, error: 'Unauthorized' } },
    );
  }

  /** `on('POST /auth/login', …)`: the last handler registered for a route wins. */
  on(route: string, handler: Handler): void {
    this.handlers.set(route, handler);
  }

  /** The browser already has a valid session cookie for this person. */
  signedInAs(role: Role): void {
    this.user = mockUser(role);
  }

  sent(route: string): MockRequest[] {
    return this.requests.filter((request) => `${request.method} ${request.path}` === route);
  }

  async attach(page: Page): Promise<void> {
    // Fonts, analytics and sockets are not under test: nothing leaves the machine.
    await page.route(
      (url) => url.hostname !== 'localhost' && !url.pathname.includes('/api/v1/'),
      (route) => route.abort(),
    );

    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const headers = {
        'access-control-allow-origin': (await request.headerValue('origin')) ?? '*',
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'access-control-allow-headers': 'content-type,authorization,x-csrf-token,x-organization-id',
      };
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
        return;
      }

      const rawBody = request.postDataBuffer()?.toString('utf8') ?? '';
      let body: unknown = null;
      try {
        body = JSON.parse(rawBody);
      } catch {
        // Multipart or empty: the test reads rawBody.
      }
      const call: MockRequest = {
        method: request.method(),
        path: new URL(request.url()).pathname.replace(/^.*\/api\/v1/, ''),
        body,
        rawBody,
      };
      this.requests.push(call);

      const handler = this.handlers.get(`${call.method} ${call.path}`);
      // Pages load side panels a test does not care about; those get an ordinary "not found".
      const reply = handler?.(call) ?? { status: 404, body: { success: false, error: 'Not mocked' } };
      await route.fulfill({ status: reply.status ?? 200, headers, json: reply.body });
    });
  }
}

export const test = base.extend<{ api: MockApi }>({
  // `auto`: no spec can forget the mock and talk to a real address.
  api: [
    async ({ page }, use) => {
      const api = new MockApi();
      await api.attach(page);
      await use(api);
    },
    { auto: true },
  ],
});
