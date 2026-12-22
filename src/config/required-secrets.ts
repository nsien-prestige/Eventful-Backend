/**
 * Secrets the app signs with. An empty value is the dangerous case: HMAC
 * accepts it, so webhook signatures and QR hashes become forgeable by anyone.
 */
const REQUIRED_SECRETS = ['PAYSTACK_SECRET_KEY', 'QR_SECRET'] as const

export function assertRequiredSecrets(env: NodeJS.ProcessEnv = process.env): void {
    for (const name of REQUIRED_SECRETS) {
        // Never print the value, only the name.
        if (!env[name]?.trim()) {
            throw new Error(`${name} is missing or empty`)
        }
    }
}
