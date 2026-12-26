import { Event } from "src/events/events.entity";
import { User } from "src/users/users.entity";
import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from "typeorm";

/** What a ticket with no priced order is called, everywhere it is read. */
export const FREE_TIER = 'Free'

export enum PaymentStatus {
    PENDING = 'PENDING',
    SUCCESS = 'SUCCESS',
    FAILED = 'FAILED'
}

@Entity()
export class Payment {
    @PrimaryGeneratedColumn('uuid')
        id: string

    @ManyToOne(() => User, { eager: true })
        user: User

    @ManyToOne(() => Event, { eager: true })
        event: Event
    
    @Column()
        amount: number

    // Nullable: orders made before tiers were priced server-side have neither.
    // A ticket with no order behind it was a free registration; FREE_TIER is
    // what every response calls that, so no caller has to decide.
    @Column({ nullable: true })
        ticketTier: string

    @Column({ default: 1 })
        quantity: number

    @Column({ unique: true })
        reference: string

    @Column({
        type: 'enum',
        enum: PaymentStatus,
        default: PaymentStatus.PENDING
    })
        status: PaymentStatus

    @CreateDateColumn()
        createdAt: Date
}