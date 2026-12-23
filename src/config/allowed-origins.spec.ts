import { allowedOrigins, frontendBaseUrl, isAllowedOrigin } from './allowed-origins';

describe('allowed origins', () => {
  afterEach(() => {
    delete process.env.FRONTEND_URL;
    delete process.env.FRONTEND_URLS;
  });

  it('should always allow the local dev servers', () => {
    expect(allowedOrigins()).toContain('http://localhost:5173');
  });

  it('should add the configured sites, without their trailing slash', () => {
    process.env.FRONTEND_URLS = 'https://eventful.test/, https://other.test';

    expect(allowedOrigins()).toEqual(expect.arrayContaining([
      'https://eventful.test',
      'https://other.test',
    ]));
    expect(allowedOrigins()).not.toContain('https://eventful.test/');
  });

  it('should judge an origin by that list', () => {
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('https://evil.test')).toBe(false);
    expect(isAllowedOrigin(undefined)).toBe(false);
  });

  it('should prefer FRONTEND_URL as the site to link to', () => {
    process.env.FRONTEND_URL = 'https://eventful.test/';
    process.env.FRONTEND_URLS = 'https://other.test';

    expect(frontendBaseUrl()).toBe('https://eventful.test');
  });

  it('should fall back to the first FRONTEND_URLS entry', () => {
    process.env.FRONTEND_URLS = ' https://first.test/ ,https://second.test';

    expect(frontendBaseUrl()).toBe('https://first.test');
  });

  it('should return nothing when neither is set', () => {
    expect(frontendBaseUrl()).toBe('');
  });
});
