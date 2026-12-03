import { describe, it, expect } from 'vitest';
import { isAuthFlowRoute, isMarketingRoute, isOpenRoute } from '../public-routes';

describe('public routes', () => {
  it.each(['/', '/about', '/faqs', '/careers', '/contact', '/privacy', '/terms', '/cookie-policy', '/acceptable-use'])(
    '%s is marketing content',
    (path) => expect(isMarketingRoute(path)).toBe(true)
  );

  it.each([
    '/solutions',
    '/solutions/colleges',
    '/solutions/engineering-colleges',
    '/ai-exam-paper-generator',
    '/ai-question-bank-generator',
    '/question-paper-generator-from-pdf',
    '/bloom-taxonomy-question-generator',
  ])('SEO page %s listed in the sitemap is open', (path) => expect(isOpenRoute(path)).toBe(true));

  it.each(['/login', '/register', '/accept-invite', '/forgot-password', '/reset-password', '/auth/callback'])(
    '%s is an auth-flow screen',
    (path) => expect(isAuthFlowRoute(path)).toBe(true)
  );

  it.each(['/student', '/teacher/groups', '/admin', '/super-admin/users', '/settings', '/profile', '/onboarding', '/papers'])(
    'app route %s stays behind sign-in',
    (path) => expect(isOpenRoute(path)).toBe(false)
  );

  it('does not open lookalike paths', () => {
    expect(isOpenRoute('/solutionsX')).toBe(false);
    expect(isOpenRoute('/about-admin')).toBe(false);
    expect(isOpenRoute('/authority')).toBe(false);
    expect(isOpenRoute('/aiX')).toBe(false);
  });
});
