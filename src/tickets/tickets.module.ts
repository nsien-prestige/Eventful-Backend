import { Module } from '@nestjs/common';
import { TicketsController } from './tickets.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventAttendee } from 'src/events/events-entity.entity';
import { Payment } from 'src/payment/payment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([EventAttendee, Payment])
  ],
  controllers: [TicketsController]
})
export class TicketsModule {}
