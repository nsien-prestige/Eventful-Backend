import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule, minutes } from '@nestjs/throttler';
import request from 'supertest';
import { PaymentService } from 'src/payment/payment.service';
import { WebhooksController } from 'src/webhooks/webhooks.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('rate limiting', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', ttl: minutes(1), limit: 12 }]),
      ],
      controllers: [AuthController, WebhooksController],
      providers: [
        { provide: AuthService, useValue: { login: jest.fn() } },
        { provide: PaymentService, useValue: { handlePaystackWebhook: jest.fn() } },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  async function postRepeatedly(path: string, times: number) {
    const statuses: number[] = [];
    for (let i = 0; i < times; i++) {
      const response = await request(app.getHttpServer()).post(path);
      statuses.push(response.status);
    }
    return statuses;
  }

  it('blocks the 11th login attempt in a minute', async () => {
    const statuses = await postRepeatedly('/auth/login', 11);

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(statuses[10]).toBe(429);
  });

  it('never blocks Paystack webhooks', async () => {
    const statuses = await postRepeatedly('/webhooks', 15);

    expect(statuses).toEqual(Array(15).fill(201));
  });
});
