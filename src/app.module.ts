import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { EventsModule } from './events/events.module';
import { UsersModule } from './users/users.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentModule } from './payment/payment.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CacheModule } from '@nestjs/cache-manager'
import { TicketsModule } from './tickets/tickets.module';
import { NotificationsModule } from './notifications/notifications.module';
import { createKeyv } from '@keyv/redis'
import 'dotenv/config'
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule, minutes, seconds } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';

const isHostedDatabase = Boolean(process.env.DATABASE_URL);

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      url: process.env.DATABASE_URL || undefined,

      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432'),
      username: process.env.DB_USERNAME || 'postgres',
      password: process.env.DB_PASSWORD || 'password',
      database: process.env.DB_NAME || 'eventful',

      ssl: isHostedDatabase
        ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : false,

      autoLoadEntities: true,
      // Auto-sync can drop columns, so a hosted database must opt in.
      synchronize: process.env.DB_SYNCHRONIZE
        ? process.env.DB_SYNCHRONIZE === 'true'
        : !isHostedDatabase,
    }),

    CacheModule.register({
      isGlobal: true,
      // Without REDIS_URL the cache is kept in memory. Fail fast so that
      // requests skip the cache, rather than hang, while Redis is down.
      stores: process.env.REDIS_URL
        ? createKeyv(
            { url: process.env.REDIS_URL, disableOfflineQueue: true },
            { connectionTimeout: seconds(1) },
          )
        : undefined,
      ttl: minutes(1)
    }),

    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: minutes(1),
          limit: 100
        },
        // Named, because @Throttle keys by throttler name: one that is not
        // configured here silently falls back to the default limit.
        {
          name: 'scan',
          ttl: minutes(1),
          limit: 5
        }
      ]
    }),

    ScheduleModule.forRoot(),

    AuthModule,
    EventsModule,
    UsersModule,
    PaymentModule,
    WebhooksModule,
    AnalyticsModule,
    TicketsModule,
    NotificationsModule
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
