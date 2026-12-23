import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Event, EventStatus } from 'src/events/events.entity';
import { Repository } from 'typeorm';
import { Payment, PaymentStatus } from './payment.entity';
import axios from 'axios';
import * as crypto from 'crypto'
import { EventAttendee } from 'src/events/events-entity.entity';
import 'dotenv/config'
import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import { User } from 'src/users/users.entity';
import { NotificationsService } from 'src/notifications/notifications.service';
import { issueQrHash } from 'src/tickets/ticket-qr';
import { frontendBaseUrl, isAllowedOrigin } from 'src/config/allowed-origins';

@Injectable()
export class PaymentService {
    private readonly logger = new Logger(PaymentService.name)

    constructor(
        @Inject(CACHE_MANAGER)
        private cache: Cache,

        @InjectRepository(Event)
        private eventRepo: Repository<Event>,

        @InjectRepository(Payment)
        private paymentRepo: Repository<Payment>,

        @InjectRepository(EventAttendee)
        private eventAttendeeRepo: Repository<EventAttendee>,

        // The buyer's email for the gateway comes from here.
        @InjectRepository(User)
        private userRepo: Repository<User>,

        private notifications: NotificationsService
    ) {}

    /** Paystack refuses anything under one naira. */
    private static readonly MINIMUM_AMOUNT_KOBO = 100

    /** Tiers are stored on the event as jsonb: { name, price, quantity, isFree }. */
    private findTier(event: Event, ticketTier: string) {
        const matches = (event.tickets || []).filter(
            candidate => String(candidate?.name ?? '').trim() === ticketTier.trim()
        )

        if (matches.length === 0) {
            throw new BadRequestException('This ticket tier is not on sale for this event')
        }

        // Two tiers of one name cannot be told apart, and the buyer was shown
        // one of their prices: charging the other one is worse than refusing.
        if (matches.length > 1) {
            throw new BadRequestException('This event has more than one ticket tier with that name')
        }

        const tier = matches[0]

        // Number(), not parseFloat(): '1,500' must be rejected, not read as 1.
        const unitPrice = Number(tier.price ?? 0)

        if (!Number.isFinite(unitPrice) || unitPrice * 100 < PaymentService.MINIMUM_AMOUNT_KOBO) {
            throw new BadRequestException('This ticket tier cannot be paid for online')
        }

        // An unreadable quantity is not "unlimited": it is a tier nobody can
        // safely sell. Absent or 0 still means no cap.
        const stock = Number(tier.quantity ?? 0)

        if (!Number.isFinite(stock) || stock < 0) {
            throw new BadRequestException('This ticket tier is not on sale for this event')
        }

        // The stored name is the key everything else counts by, so whitespace in
        // the request cannot open a second, uncounted tier.
        return { name: String(tier.name).trim(), unitPrice, stock }
    }

    /**
     * No per-tier sold counter is stored, so paid orders are the source of truth.
     * Orders made before tiers were recorded have no tier, and are counted
     * against every tier rather than being sold twice. One row back, whatever
     * the event has sold.
     */
    private async soldInTier(eventId: string, ticketTier: string): Promise<number> {
        const { sold } = await this.paymentRepo
            .createQueryBuilder('payment')
            .select('COALESCE(SUM(payment.quantity), 0)', 'sold')
            .where('payment.eventId = :eventId', { eventId })
            .andWhere('payment.status = :status', { status: PaymentStatus.SUCCESS })
            .andWhere('(payment.ticketTier = :tier OR payment.ticketTier IS NULL)', { tier: ticketTier })
            .getRawOne()

        return Number(sold) || 0
    }

    /**
     * Where Paystack sends the buyer back to. The request's own origin when it
     * is one of ours, else the configured site; never a value from the body,
     * and nothing at all when neither is known — Paystack then falls back to
     * the dashboard setting.
     */
    private callbackUrl(origin?: string): string | undefined {
        const base = isAllowedOrigin(origin) ? origin! : frontendBaseUrl()

        return base ? `${base}/payment/callback` : undefined
    }

    async initPayment(eventId: string, userId: string, ticketTier: string, origin?: string) {
        const event = await this.eventRepo.findOne({ where: { id: eventId } })

        if (!event) {
            throw new NotFoundException('Event not found')
        }

        // The webhook refuses a non-ACTIVE event after the money has moved, so
        // the paid path has to check it here, as free registration does.
        if (event.status !== EventStatus.ACTIVE) {
            throw new BadRequestException('This event is not open for bookings')
        }

        const existingPayment = await this.paymentRepo.findOne({
            where: {
                event: { id: eventId },
                user: { id: userId },
                status: PaymentStatus.SUCCESS
            }
        })

        if (existingPayment) {
            throw new BadRequestException('You have already paid for this event')
        }

        const { name, unitPrice, stock } = this.findTier(event, ticketTier)

        // Short-circuited on purpose: an uncapped tier asks the database nothing.
        const soldOut = stock > 0 && (await this.soldInTier(eventId, name)) >= stock

        if (soldOut) {
            throw new BadRequestException('This ticket tier is sold out')
        }

        // Paystack needs the buyer's email, which only the user row has.
        const user = await this.userRepo.findOne({ where: { id: userId } })

        if (!user) {
            throw new NotFoundException('User not found')
        }

        const reference = `EVT_${Date.now()}_${userId}`

        // One ticket per order; kobo, rounded so a price in naira kobo cannot
        // send a fractional amount.
        const amount = Math.round(unitPrice * 100)

        // amount is an int4 column; a mistyped tier price would otherwise 500 on save.
        if (amount > 2_000_000_000) {
            throw new BadRequestException('This order is too large to pay for online')
        }

        const payment = this.paymentRepo.create({
            user: { id: userId },
            event: { id: eventId },
            amount,
            ticketTier: name,
            quantity: 1,
            reference
        })

        await this.paymentRepo.save(payment)

        const callbackUrl = this.callbackUrl(origin)

        const res = await axios.post(
            'https://api.paystack.co/transaction/initialize', 

            {
                email: user.email,
                amount,                  // kobo, priced on the server
                currency: 'NGN',         // stated, so the webhook can insist on it
                reference,
                // Spread, so an unknown site leaves the key out entirely.
                ...(callbackUrl ? { callback_url: callbackUrl } : {}),
            },
        
            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                }
            }
        )

        return {
            authorizationUrl: res.data.data.authorization_url,
            reference
        }
    }

    async verifyPayment(reference: string, userId: string) {
        const payment = await this.paymentRepo.findOne({
            where: { reference },
            relations: ['user', 'event']
        })

        if (!payment) {
            throw new NotFoundException('Payment not found')
        }

        // A reference travels in callback URLs and browser history, so holding
        // one is not the same as owning the order.
        if (payment.user?.id !== userId) {
            throw new ForbiddenException('This payment belongs to another account')
        }

        const res = await axios.get(
            `https://api.paystack.co/transaction/verify/${reference}`,

            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`
                }
            }
        )

        return {
            paymentStatus: payment.status,
            gatewayStatus: res.data.data.status,
            // The ticket page is reached by publicId; the id is what the QR
            // endpoint takes. Null rather than a 500 if the event is gone: the
            // buyer's callback page handles that.
            event: payment.event
                ? { id: payment.event.id, publicId: payment.event.publicId }
                : null
        }
    }

    async handlePaystackWebhook(payload: any, signature: string, rawBody: Buffer) {
        this.verifySignature(rawBody, signature)

        if (payload.event !== 'charge.success') return
        
        const { reference, amount, currency, status } = payload.data

        // The amount alone only means something in the currency it was charged
        // in, and only once the gateway says it settled. Neither can turn true
        // later, so this returns rather than throwing: a 500 would only have
        // Paystack retry a charge that can never pass.
        if (currency !== 'NGN' || status !== 'success') {
            this.logger.warn(`Charge ignored: currency ${currency}, status ${status}`)
            return
        }

        // creator comes along so the analytics cache key can be built
        const payment = await this.paymentRepo.findOne({
            where: { reference },
            relations: ['event', 'event.creator', 'user']
        })

        if (!payment) return

        // Both values are in kobo, so they compare directly.
        if (payment.amount !== amount) {
            throw new Error('Amount mismatch');
        }

        if (payment.status === PaymentStatus.SUCCESS) return

        // The event closed between init and settlement. The charge went
        // through, so record that it was dropped instead of leaving a settled
        // order looking unfinished for ever. Refunds are handled off-system.
        if (payment.event.status !== EventStatus.ACTIVE) {
            payment.status = PaymentStatus.FAILED
            await this.paymentRepo.save(payment)

            // Ids only: the reference carries the buyer's user id.
            this.logger.warn(
                `Settled payment ${payment.id} dropped: event ${payment.event?.id} is ${payment.event?.status}`
            )
            return
        }

        const alreadyAttending = await this.eventAttendeeRepo.findOne({
            where: {
                user: { id: payment.user.id },
                event: { id: payment.event.id }
            }
        })

        // The ticket is created before the payment is marked SUCCESS: a failure
        // here leaves the order PENDING, so Paystack's retry can still finish it.
        // Marking it first would make every retry a no-op and strand a paying
        // buyer with no ticket.
        let issued: { id: string, qrHash: string } | null = null

        if (!alreadyAttending) {
            // qrHash is NOT NULL and the scanner recomputes it from the id, so
            // the id is chosen here and both go in with the one insert.
            const id = crypto.randomUUID()
            const qrHash = issueQrHash(id)

            // insert(), not save(): the row is new, and save() with a primary
            // key already set reads as an update.
            await this.eventAttendeeRepo.insert({
                id,
                user: payment.user,
                event: payment.event,
                qrHash
            })

            issued = { id, qrHash }
        }

        payment.status = PaymentStatus.SUCCESS
        await this.paymentRepo.save(payment)

        // After the order is settled, and not awaited: SMTP between the insert
        // and this write would widen the window where a buyer holds a ticket
        // for an order that still reads PENDING. sendTicketEmail swallows its
        // own failures, and the catch is not dead code: an unawaited promise
        // that rejects takes the process down, so this is what keeps a mailer
        // that breaks its contract from costing a settled order its ticket.
        if (issued) {
            void this.notifications.sendTicketEmail({
                to: payment.user.email,
                attendeeId: issued.id,
                qrHash: issued.qrHash,
                tier: payment.ticketTier || 'Free',
                event: payment.event
            }).catch(() => undefined)
        }

        await this.cache.del(`analytics:creator:${payment.event.creator.id}`);
    }

    private verifySignature(rawBody: Buffer, signature: string) {
        const hash = crypto
            .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!)
            .update(rawBody)
            .digest('hex')

        // Constant-time: a plain !== leaks how much of the digest matched.
        const expected = Buffer.from(hash, 'utf8')
        const given = Buffer.from(signature ?? '', 'utf8')

        if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
            throw new UnauthorizedException('Invalid Webhook Signature')
        }
    }
}