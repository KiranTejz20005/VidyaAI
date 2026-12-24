import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { ROLE_LIST } from '@/lib/roles';
import { commandActionsFor, searchActions } from '../command-actions';
import { isNavItemActive, mobileNavFor } from '../mobile-nav';
import { canAccessRoute } from '../route-permissions';

const links = ROLE_LIST.flatMap((role) => [
  ...mobileNavFor(role).map((item) => [role, item.href] as const),
  ...commandActionsFor(role).map((action) => [role, action.path] as const),
]);

describe('navigation links', () => {
  it.each(links)('%s can open %s and it is a real page', (role, href) => {
    const page = path.resolve(__dirname, '../../app', `.${href}`, 'page.tsx');
    expect(existsSync(page)).toBe(true);
    expect(readFileSync(page, 'utf8')).not.toMatch(/\bredirect\(/);
    expect(canAccessRoute(role, href)).toBe(true);
  });

  it('gives each role its own tabs and an unknown role none', () => {
    expect(mobileNavFor('ORG_ADMIN')[0].href).toBe('/admin');
    expect(mobileNavFor('faculty')[0].href).toBe('/teacher');
    expect(mobileNavFor(undefined)).toEqual([]);
    expect(commandActionsFor('')).toEqual([]);
  });

  it('marks a tab active on its sub-pages but not on similar paths', () => {
    expect(isNavItemActive('/papers/1', { href: '/papers' })).toBe(true);
    expect(isNavItemActive('/papers-old', { href: '/papers' })).toBe(false);
    expect(isNavItemActive('/admin/users', { href: '/admin', exact: true })).toBe(false);
  });

  it('searches titles and categories', () => {
    expect(searchActions(commandActionsFor('TEACHER'), ' QUIZ ').map((a) => a.path)).toEqual(['/generate']);
    expect(searchActions(commandActionsFor('STUDENT'), 'community')).toHaveLength(1);
  });
});
