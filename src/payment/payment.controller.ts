import { Body, Controller, Post, Req, Param, Get, UseGuards } from '@nestjs/common';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { UserRole } from 'src/auth/enums/role.enum';
import { InitPaymentDTO } from './payment.dto';
import { PaymentService } from './payment.service';
import { JwtAuthGuard } from 'src/auth/guards/auth.guard';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Throttle, minutes } from '@nestjs/throttler';

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payment')
export class PaymentController {
    constructor(private paymentService: PaymentService) {}

   @Post('init')
   @Roles(UserRole.EVENTEE)
   @ApiOperation({
        summary: 'Initialize payment',
        description: 'Initializes a payment for an event and returns a payment reference'
    })
    initPayment(
        @Body() dto: InitPaymentDTO,
        @Req() req
    ) {
        return this.paymentService.initPayment(
            dto.eventId,
            req.user.userId,
            dto.ticketTier,
            req.headers?.origin
        )
    }

    @Get('verify/:reference')
    @ApiOperation({
        summary: 'Verify payment',
        description: 'Verifies a payment using the payment reference'
    })
    @ApiParam({
        name: 'reference',
        description: 'Payment reference returned from Paystack',
        example: 'paystack_ref_123456'
    })
    // Each call settles the order, mails a ticket and asks Paystack with the
    // live key. Room for a buyer refreshing the callback page, not for a loop.
    // No @Roles: a creator-role account can buy a ticket too, and the service
    // checks that the reference is the caller's own.
    @Throttle({ default: { limit: 20, ttl: minutes(1) } })
        verifyPayment(@Param('reference') reference: string, @Req() req) {
            return this.paymentService.verifyPayment(reference, req.user.userId)
        }
}
