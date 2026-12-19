import { beforeEach, describe, expect, test } from 'bun:test';

import { PREFERRED_IP_SITE_HOST } from '../../src/worker/preferred-ip';
import { preferredSiteHostForConfig } from '../../src/worker/preferred-ip-config';
import { hasSessionCookie, isSiteHost, resolveSiteRoute } from '../../src/worker/site';

describe('cloudflare single-origin site routing', () => {
  test('accepts the preferred site subdomain as a site host', () => {
    expect(isSiteHost('deephos.com')).toBe(true);
    expect(isSiteHost('www-cn.deephos.com')).toBe(true);
    expect(isSiteHost('api-cn.deephos.com')).toBe(false);
    expect(isSiteHost('evil-deephos.com')).toBe(false);
  });

  test('homepage and shell routes are selected for GET and HEAD', () => {
    expect(resolveSiteRoute('GET', '/')).toEqual({ kind: 'home' });
    expect(resolveSiteRoute('HEAD', '/docs')).toEqual({ kind: 'html', file: 'docs.html' });
    expect(resolveSiteRoute('GET', '/docs/abc')).toEqual({ kind: 'html', file: 'docs.html' });
    expect(resolveSiteRoute('GET', '/login')).toEqual({ kind: 'html', file: 'login.html' });
    expect(resolveSiteRoute('GET', '/share/abc')).toEqual({ kind: 'html', file: 'share.html' });
    expect(resolveSiteRoute('GET', '/api/health')).toEqual({ kind: 'api' });
    expect(resolveSiteRoute('GET', '/static/js/app.js')).toEqual({ kind: 'asset' });
  });

  test('legacy redirects are preserved', () => {
    expect(resolveSiteRoute('GET', '/todos')).toEqual({ kind: 'redirect', location: '/docs' });
    expect(resolveSiteRoute('GET', '/about')).toEqual({ kind: 'redirect', location: '/' });
    expect(resolveSiteRoute('GET', '/index.html')).toEqual({ kind: 'redirect', location: '/' });
  });

  test('cookie detection works for session presence', () => {
    expect(hasSessionCookie('yuyan_session=abc')).toBe(true);
    expect(hasSessionCookie('foo=bar; yuyan_session=abc')).toBe(true);
    expect(hasSessionCookie('foo=bar')).toBe(false);
    expect(hasSessionCookie(null)).toBe(false);
  });

  test('site host redirect only when config enabled with active IPs', () => {
    expect(
      preferredSiteHostForConfig({
        enabled: true,
        activeIps: ['1.1.1.1'],
        usePreferredSiteHost: true,
        siteHost: PREFERRED_IP_SITE_HOST,
      }),
    ).toBe(PREFERRED_IP_SITE_HOST);
    expect(
      preferredSiteHostForConfig({
        enabled: false,
        activeIps: ['1.1.1.1'],
        usePreferredSiteHost: true,
        siteHost: PREFERRED_IP_SITE_HOST,
      }),
    ).toBeNull();
  });
});
