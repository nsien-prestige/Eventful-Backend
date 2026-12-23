import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Notification } from './notifications.entity';
import { LessThanOrEqual, Repository } from 'typeorm';
import * as nodemailer from 'nodemailer'
import 'dotenv/config'
import { Cron } from '@nestjs/schedule';
import { Event } from 'src/events/events.entity';
import { ticketCode, ticketQrBuffer } from 'src/tickets/ticket-qr';
import { frontendBaseUrl } from 'src/config/allowed-origins';

/** What the mail needs; the event part is whatever the caller already loaded. */
export type TicketEmail = {
    to: string
    attendeeId: string
    qrHash: string
    tier: string
    event: {
        publicId: string
        title: string
        date: Date
        venueAddress?: string | null
        meetingLink?: string | null
    }
}

/**
 * Where the ticket admits you, as the page says it: the joining link for an
 * online event, the venue for one with an address.
 */
function placeHtml(event: TicketEmail['event']): string {
    const link = event.meetingLink?.trim()

    // http(s) only: a mailed link is clicked without a second thought.
    if (link && /^https?:\/\//i.test(link)) {
        return `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`
    }

    const venue = event.venueAddress?.trim()

    return escapeHtml(venue || (link ? 'Online' : 'To be announced'))
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/** Lagos, like the rest of the product, not the server's own zone. */
function formatEventDate(date: Date): string {
    const when = new Date(date)

    return Number.isNaN(when.getTime())
        ? ''
        : when.toLocaleString('en-NG', {
            timeZone: 'Africa/Lagos',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
        })
}


@Injectable()
export class NotificationsService {
    private readonly logger = new Logger(NotificationsService.name)

    constructor(
        @InjectRepository(Notification)
        private notificationRepo: Repository<Notification>,
    ) {}

    private transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        // Without these a stalled SMTP server holds the connection open for
        // minutes, and the ticket mail is sent from request paths.
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        auth: {
            user: process.env.MAIL_USER,
            pass: process.env.MAIL_PASS
        }
    })

    @Cron('* * * * *')
    async sendScheduledNotifications() {
        const now = new Date()

        const notifications = await this.notificationRepo.find({
            where: {
                sent: false,
                scheduledFor: LessThanOrEqual(now)
            },
            relations: ['user', 'event']
        })

        for (const notification of notifications) {
            await this.transporter.sendMail({
                to: notification.user.email,
                subject: `Reminder: ${notification.event.title}`,
                text: `Your event ${notification.event.title} is coming up soon.`
            })

            notification.sent = true
            notification.sentAt = new Date()

            await this.notificationRepo.save(notification)
        }
    }

    /**
     * The ticket itself, mailed once it is issued. Never throws: a ticket that
     * exists must not be undone by a mail server having a bad day.
     */
    async sendTicketEmail(ticket: TicketEmail): Promise<void> {
        try {
            const code = ticketCode(ticket.attendeeId)
            const qrCid = `ticket-${ticket.attendeeId}@eventful`
            const base = frontendBaseUrl()
            const link = base ? `${base}/ticket/${ticket.event.publicId}` : ''

            await this.transporter.sendMail({
                to: ticket.to,
                subject: `Your ticket for ${ticket.event.title}`,
                html: `
                    <h2>${escapeHtml(ticket.event.title)}</h2>
                    <p>${escapeHtml(formatEventDate(ticket.event.date))}<br>${placeHtml(ticket.event)}</p>
                    <p>Ticket: <strong>${escapeHtml(ticket.tier)}</strong><br>
                    Code: <strong>${escapeHtml(code)}</strong></p>
                    <p><img src="cid:${qrCid}" alt="Your ticket QR code" width="240" height="240"></p>
                    <p>Show this QR at the door.</p>
                    ${link ? `<p><a href="${escapeHtml(link)}">Open your ticket</a></p>` : ''}
                `,
                attachments: [{
                    filename: 'ticket-qr.png',
                    content: await ticketQrBuffer(ticket.attendeeId, ticket.qrHash),
                    cid: qrCid
                }]
            })
        } catch (error) {
            // Ids and the mailer's own words: no address, no code, no hash.
            // The code and message are what say EAUTH or ETIMEDOUT, and this
            // log is the only sign that tickets are reaching nobody.
            const reason = error instanceof Error
                ? `${(error as NodeJS.ErrnoException).code || error.name}: ${error.message}`
                : 'unknown error'

            this.logger.warn(`Ticket email failed for attendee ${ticket.attendeeId}: ${reason}`)
        }
    }

    async scheduleReminders(userId: string, event: Event, when: Date) {
        return this.notificationRepo.save({
            user: { id: userId },
            event,
            type: 'EVENT_REMINDER',
            scheduledFor: when
        })
    }
}
