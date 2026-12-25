import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { UserRole } from 'src/auth/enums/role.enum';
import { EventAttendee } from 'src/events/events-entity.entity';
import { Repository } from 'typeorm';
import * as crypto from 'crypto'
import { InjectRepository } from '@nestjs/typeorm';
import { FREE_TIER, Payment, PaymentStatus } from 'src/payment/payment.entity';
import { issueQrHash, ticketCode, ticketQrDataUrl } from './ticket-qr';
import { TicketsService } from './tickets.service';
import { Throttle, minutes } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/auth/guards/auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ApiOperation, ApiBody } from '@nestjs/swagger'


@ApiTags('Tickets')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('tickets')
export class TicketsController {
    constructor(
        @InjectRepository(EventAttendee)
        private attendeeRepo: Repository<EventAttendee>,

        @InjectRepository(Payment)
        private paymentRepo: Repository<Payment>,

        private tickets: TicketsService
    ) {}

    // Declared before ':eventId/qr', so 'mine' is never read as an event id.
    @Get('mine')
    @Roles(UserRole.EVENTEE, UserRole.CREATOR)
    @ApiOperation({
        summary: 'My tickets',
        description: 'Every event the caller holds a ticket for, upcoming first'
    })
    @Throttle({ default: { limit: 30, ttl: minutes(1) } })
        myTickets(@Req() req) {
            return this.tickets.listForUser(req.user.userId)
        }

    @Get(':eventId/qr')
    // The same pair as 'mine': a creator-role holder saw its ticket listed
    // there and then got a 403 opening it.
    @Roles(UserRole.EVENTEE, UserRole.CREATOR)
    @ApiOperation({
        summary: 'My ticket for an event',
        description: 'The holder\'s own ticket: QR image, short code, tier and the event it admits to'
    })
    // A PNG render per call, and the event page asks on every view.
    @Throttle({ default: { limit: 30, ttl: minutes(1) } })
        async getMyQr(
            @Req() req,
            // A non-uuid would otherwise reach Postgres and come back a 500.
            @Param('eventId', new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND }))
            eventId: string
        ) {
            const attendee = await this.attendeeRepo.findOne({
                where: {
                    event: { id: eventId },
                    user: { id: req.user.userId}
                },
                relations: ['user', 'event']
            })

            if (!attendee) {
                throw new NotFoundException('No ticket found')
            }

            // The tier lives on the order, not the attendee row; a ticket with
            // no settled order was a free registration.
            const payment = await this.paymentRepo.findOne({
                where: {
                    event: { id: eventId },
                    user: { id: req.user.userId },
                    status: PaymentStatus.SUCCESS
                },
                // More than one settled order per event is possible; the newest
                // is the tier the holder last bought.
                order: { createdAt: 'DESC' }
            })

            const event = attendee.event

            return {
                attendeeId: attendee.id,
                code: ticketCode(attendee.id),
                // The hash itself stays here: the QR carries it to the scanner.
                qrDataUrl: await ticketQrDataUrl(attendee.id, attendee.qrHash),
                scannedAt: attendee.scannedAt,
                email: attendee.user.email,
                tier: payment?.ticketTier || FREE_TIER,
                event: {
                    id: event.id,
                    publicId: event.publicId,
                    title: event.title,
                    date: event.date,
                    endDate: event.endDate,
                    locationType: event.locationType,
                    venueAddress: event.venueAddress,
                    meetingLink: event.meetingLink
                }
            }
        }
        

    @Post('scan')
    @ApiOperation({
        summary: 'Scan event ticket QR',
        description: 'Validates a ticket QR and marks it as used'
    })
    @ApiBody({
        schema: {
            type: 'object',
            properties: {
                attendeeId: { example: 'uuid-string' },
                qrHash: { example: 'hashed-qr-value' }
            }
        }
    })
    @Roles(UserRole.CREATOR)
    // ttl is milliseconds, and the name has to match a configured throttler,
    // or this silently runs on the global 100 a minute.
    @Throttle({ scan: { limit: 5, ttl: minutes(1) } })
        async scanText(
            @Body() body: { attendeeId: string, qrHash: string },
            @Req() req
        ) {
            // 'user' is read below, so it has to be loaded here: without it the
            // scan marks the ticket used and then throws on an undefined user.
            const attendee = await this.attendeeRepo.findOne({
                where: { id: body.attendeeId },
                relations: ['user', 'event', 'event.creator']
            })

            if (!attendee) {
                throw new NotFoundException('Ticket not found')
            }

            if (attendee.event.creator.id !== req.user.userId) {
                throw new ForbiddenException('Not your event')
            }

            if (attendee.scannedAt) {
                throw new BadRequestException('Ticket already used')
            }

            // The same helper both issue paths store, so the three cannot drift.
            const expected = Buffer.from(issueQrHash(attendee.id), 'utf8')
            const given = Buffer.from(body.qrHash ?? '', 'utf8')

            // Constant-time: a plain !== leaks how much of the hash matched.
            if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
                throw new UnauthorizedException('Invalid QR')
            }

            attendee.scannedAt = new Date()
            await this.attendeeRepo.save(attendee)

            return {
                success: true,
                message: 'Ticket Valid',
                user: attendee.user.username
            }
        }
}
