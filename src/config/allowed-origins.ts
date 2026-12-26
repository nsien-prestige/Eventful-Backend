import 'dotenv/config'

/** The sites this API serves, whatever the deployment adds. */
const BUILT_IN_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://eventful-frontend-five.vercel.app',
    'https://eventful-frontend-heib.vercel.app'
]

function configuredOrigins(): string[] {
    return (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || '')
        .split(',')
        .map(origin => origin.trim().replace(/\/$/, ''))
        .filter(Boolean)
}

/** One list, so CORS and the payment callback cannot drift apart. */
export function allowedOrigins(): string[] {
    return Array.from(new Set([...BUILT_IN_ORIGINS, ...configuredOrigins()]))
}

export function isAllowedOrigin(origin: string | undefined | null): boolean {
    return Boolean(origin) && allowedOrigins().includes(origin!)
}

/**
 * Where to send someone when there is no request to take the origin from —
 * a link in an email, or a gateway redirect. Empty when nothing is configured,
 * and the caller then leaves the URL out rather than guessing.
 */
export function frontendBaseUrl(): string {
    const configured = process.env.FRONTEND_URL?.trim()
        || process.env.FRONTEND_URLS?.split(',')[0]?.trim()
        || ''

    return configured.replace(/\/$/, '')
}

/**
 * The CORS origin check. A blocked origin is answered with no CORS headers
 * (the browser then blocks it), not an error, which would make every preflight
 * a 500.
 *
 * A simple cross-origin request is not preflighted, so a refused origin's
 * handler still runs server-side; it just cannot read the reply. That is safe
 * only because auth is a Bearer token no attacker page can attach. If the
 * session ever moves to a cookie, this and the side-effecting
 * GET /payment/verify/:reference become a live CSRF together.
 */
export function corsOrigin(
    origin: string | undefined,
    callback: (error: Error | null, allow: boolean) => void,
): void {
    callback(null, !origin || isAllowedOrigin(origin))
}
