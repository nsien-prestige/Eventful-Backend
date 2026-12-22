import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength, IsUUID } from "class-validator";

export class InitPaymentDTO {
    @ApiProperty({
        description: 'ID of the event to pay for',
        example: 'f3b2a1c9-1234-4567-890a-bcdef1234567'
    })
    @IsUUID()
    eventId: string

    // One ticket per order until the attendee model can hold more than one.
    @ApiProperty({
        description: 'Name of the ticket tier being bought, as stored on the event',
        example: 'VIP'
    })
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    ticketTier: string
}