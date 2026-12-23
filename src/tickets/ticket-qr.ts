import * as QRCode from 'qrcode'
import * as crypto from 'crypto'
import 'dotenv/config'

/**
 * The one definition of a ticket's hash. Both issue paths store this and the
 * scanner recomputes it, so all three have to agree: a free ticket that stored
 * a random value could never be scanned.
 */
export function issueQrHash(attendeeId: string): string {
    return crypto
        .createHmac('sha256', process.env.QR_SECRET!)
        .update(attendeeId)
        .digest('hex')
}

/** What POST /tickets/scan reads: the same two fields, as JSON. */
export function ticketQrPayload(attendeeId: string, qrHash: string): string {
    return JSON.stringify({ attendeeId, qrHash })
}

/** The short code a person can read out when a scanner will not cooperate. */
export function ticketCode(attendeeId: string): string {
    return attendeeId.slice(0, 8).toUpperCase()
}

export function ticketQrDataUrl(attendeeId: string, qrHash: string): Promise<string> {
    return QRCode.toDataURL(ticketQrPayload(attendeeId, qrHash))
}

/** For mail: a PNG to attach, since mail clients block data: URLs. */
export function ticketQrBuffer(attendeeId: string, qrHash: string): Promise<Buffer> {
    return QRCode.toBuffer(ticketQrPayload(attendeeId, qrHash))
}
