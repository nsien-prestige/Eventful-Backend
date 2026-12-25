import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventAttendee } from 'src/events/events-entity.entity';
import { FREE_TIER, Payment, PaymentStatus } from 'src/payment/payment.entity';
import { Repository } from 'typeorm';
import { ticketCode } from './ticket-qr';

@Injectable()
export class TicketsService {
    constructor(
        @InjectRepository(EventAttendee)
        private attendeeRepo: Repository<EventAttendee>,

        @InjectRepository(Payment)
        private paymentRepo: Repository<Payment>
    ) {}

    /** Every event this account holds a ticket for, upcoming first. */
    async listForUser(userId: string) {
        const attendees = await this.attendeeRepo.find({
            where: { user: { id: userId } },
            relations: ['event']
        })

        // One query for every tier, rather than one per ticket.
        const paid = await this.paymentRepo.find({
            where: {
                user: { id: userId },
                status: PaymentStatus.SUCCESS
            },
            relations: ['event'],
            order: { createdAt: 'DESC' }
        })

        const tierByEvent = new Map<string, string>()

        for (const payment of paid) {
            // Ordered newest first, so the first tier seen is the latest.
            if (payment.event && !tierByEvent.has(payment.event.id)) {
                tierByEvent.set(payment.event.id, payment.ticketTier || FREE_TIER)
            }
        }

        const now = Date.now()
        const startsAt = (attendee: EventAttendee) => new Date(attendee.event.date).getTime() || 0

        return attendees
            // The relation is ON DELETE CASCADE and always set, but find() would
            // still hand back a row with none; dropped here so the shaping below
            // can read it plainly instead of a 500 taking out the whole list.
            .filter(attendee => attendee.event)
            // Upcoming first, soonest at the top; then past, latest first.
            .sort((a, b) => {
                const [first, second] = [startsAt(a), startsAt(b)]
                const upcoming = (time: number) => time >= now

                if (upcoming(first) !== upcoming(second)) return upcoming(first) ? -1 : 1

                return upcoming(first) ? first - second : second - first
            })
            .map(attendee => ({
                attendeeId: attendee.id,
                code: ticketCode(attendee.id),
                // No qrHash and no image: this list is read on every visit.
                tier: tierByEvent.get(attendee.event.id) || FREE_TIER,
                scannedAt: attendee.scannedAt,
                event: {
                    id: attendee.event.id,
                    publicId: attendee.event.publicId,
                    title: attendee.event.title,
                    date: attendee.event.date,
                    endDate: attendee.event.endDate,
                    locationType: attendee.event.locationType,
                    venueAddress: attendee.event.venueAddress,
                    imageUrl: attendee.event.imageUrl,
                    status: attendee.event.status
                }
            }))
    }
}
