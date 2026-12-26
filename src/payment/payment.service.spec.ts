import { Test, TestingModule } from '@nestjs/testing';
import { PaymentService } from './payment.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Event, EventStatus } from 'src/events/events.entity';
import { Payment, PaymentStatus } from './payment.entity';
import { EventAttendee } from 'src/events/events-entity.entity';
import { User } from 'src/users/users.entity';
import { NotificationsService } from 'src/notifications/notifications.service';
import axios from 'axios';
import * as crypto from 'crypto';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';

jest.mock('axios');

// The service reads these from the environment; there is no .env in test.
process.env.PAYSTACK_SECRET_KEY = 'test-secret-key';
process.env.QR_SECRET = 'test-qr-secret';

describe('PaymentService', () => {
  let service: PaymentService;

  const mockEventRepo = {
    findOne: jest.fn(),
  };

  const mockPaymentRepo = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockAttendeeRepo = {
    findOne: jest.fn(),
    insert: jest.fn(),
  };

  const mockUserRepo = {
    findOne: jest.fn(),
  };

  const mockNotifications = {
    sendTicketEmail: jest.fn(),
  };

  /** Prices are stored as strings by the create form, cheapest tier first. */
  const tieredEvent = {
    id: "event1",
    status: EventStatus.ACTIVE,
    tickets: [
      { name: 'Early Bird', price: '10000', quantity: '100', isFree: false },
      { name: 'VIP', price: '50000', quantity: '10', isFree: false },
      { name: 'Free pass', price: '0', quantity: '5', isFree: true },
    ],
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(Event), useValue: mockEventRepo },
        { provide: getRepositoryToken(Payment), useValue: mockPaymentRepo },
        { provide: getRepositoryToken(EventAttendee), useValue: mockAttendeeRepo },
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
        { provide: NotificationsService, useValue: mockNotifications },
      ],
    }).compile();

    service = module.get<PaymentService>(PaymentService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  /** The sold count is one aggregate query; this records how it was built. */
  function stubSold(sold: number) {
    const builder = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ sold }),
    };

    mockPaymentRepo.createQueryBuilder.mockReturnValue(builder);
    return builder;
  }

  describe('initPayment', () => {
    /** Happy-path stubs: event exists, nothing paid or sold yet, user found. */
    function stubBuyer() {
      mockEventRepo.findOne.mockResolvedValue(tieredEvent);
      mockPaymentRepo.findOne.mockResolvedValue(null);
      stubSold(0);
      mockUserRepo.findOne.mockResolvedValue({ id: 'user1', email: 'buyer@test.com' });
      mockPaymentRepo.create.mockImplementation((payment) => payment);
      mockPaymentRepo.save.mockResolvedValue({});
      (axios.post as jest.Mock).mockResolvedValue({
        data: { data: { authorization_url: 'url' } },
      });
    }

    it('should throw if event not found', async () => {
      mockEventRepo.findOne.mockResolvedValue(null);

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw if already paid', async () => {
      mockEventRepo.findOne.mockResolvedValue(tieredEvent);
      mockPaymentRepo.findOne.mockResolvedValue({ status: PaymentStatus.SUCCESS });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should charge the chosen tier, not the cheapest tier', async () => {
      stubBuyer();

      await service.initPayment('event1', 'user1', 'VIP');

      // One VIP ticket at NGN 50,000 = 5,000,000 kobo
      expect(mockPaymentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 5_000_000,
          ticketTier: 'VIP',
          quantity: 1,
        }),
      );
      expect(axios.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ amount: 5_000_000 }),
        expect.anything(),
      );
    });

    it('should reject an unknown tier', async () => {
      stubBuyer();

      await expect(
        service.initPayment('event1', 'user1', 'Backstage'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should reject an event with no tiers', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({ id: 'event1', status: EventStatus.ACTIVE, tickets: [] });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a free tier', async () => {
      stubBuyer();

      await expect(
        service.initPayment('event1', 'user1', 'Free pass'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should reject a tier with nothing left', async () => {
      stubBuyer();
      // All 10 VIP tickets are already paid for.
      stubSold(10);

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should count and store a padded tier name under the stored name', async () => {
      stubBuyer();
      const builder = stubSold(0);

      await service.initPayment('event1', 'user1', '  VIP  ');

      // The count must ask for the stored name, not the padded request.
      expect(builder.andWhere).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ tier: 'VIP' }),
      );
      expect(mockPaymentRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ ticketTier: 'VIP' }),
      );
    });

    it('should reject a tier name that two tiers share', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        id: 'event1',
        status: EventStatus.ACTIVE,
        tickets: [
          { name: 'VIP', price: '10000', quantity: '10' },
          { name: 'VIP', price: '50000', quantity: '10' },
        ],
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    /**
     * A schema guard, not a behaviour test: it pins what the sold count asks
     * the database for. Rewrite it with whatever replaces the aggregate when
     * per-tier sold counts arrive.
     */
    it('should count the settled orders of this event, legacy ones included', async () => {
      stubBuyer();
      const builder = stubSold(0);

      await service.initPayment('event1', 'user1', 'VIP');

      expect(builder.where).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ eventId: 'event1' }),
      );
      expect(builder.andWhere).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ status: PaymentStatus.SUCCESS }),
      );
      // Orders that predate the ticketTier column have none, and must still
      // count against the tier rather than being sold twice.
      const clauses = builder.andWhere.mock.calls.map(([sql]) => String(sql));
      expect(clauses.some((sql) => /ticketTier IS NULL/i.test(sql))).toBe(true);
    });

    it('should reject an order larger than the amount column holds', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        id: 'event1',
        status: EventStatus.ACTIVE,
        tickets: [{ name: 'VIP', price: '30000000', quantity: '10' }],
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should refuse an event that is not open for bookings', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        ...tieredEvent,
        status: EventStatus.CANCELLED,
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    describe('callback_url', () => {
      /** What Paystack was told to send the buyer back to. */
      function sentCallback() {
        return (axios.post as jest.Mock).mock.calls[0][1].callback_url;
      }

      afterEach(() => {
        delete process.env.FRONTEND_URL;
        delete process.env.FRONTEND_URLS;
      });

      it('should send the caller back to the site they came from', async () => {
        stubBuyer();
        process.env.FRONTEND_URL = 'https://eventful.test';

        await service.initPayment('event1', 'user1', 'VIP', 'http://localhost:5173');

        expect(sentCallback()).toBe('http://localhost:5173/payment/callback');
      });

      it('should ignore an origin that is not allowed', async () => {
        stubBuyer();
        process.env.FRONTEND_URL = 'https://eventful.test';

        await service.initPayment('event1', 'user1', 'VIP', 'https://evil.test');

        expect(sentCallback()).toBe('https://eventful.test/payment/callback');
      });

      it('should fall back to the configured site when no origin is sent', async () => {
        stubBuyer();
        process.env.FRONTEND_URLS = 'https://eventful.test/,https://other.test';

        await service.initPayment('event1', 'user1', 'VIP');

        // Trailing slash stripped, first entry wins.
        expect(sentCallback()).toBe('https://eventful.test/payment/callback');
      });

      it('should omit the callback when nothing is configured', async () => {
        stubBuyer();

        await service.initPayment('event1', 'user1', 'VIP', 'https://evil.test');

        // Paystack then uses the dashboard setting, as it does today.
        expect((axios.post as jest.Mock).mock.calls[0][1]).not.toHaveProperty('callback_url');
      });
    });

    it('should tell the gateway which currency it is charging', async () => {
      stubBuyer();

      await service.initPayment('event1', 'user1', 'VIP');

      expect(axios.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ currency: 'NGN' }),
        expect.anything(),
      );
    });

    it('should reject a tier quantity that is not a plain number', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        id: 'event1',
        status: EventStatus.ACTIVE,
        tickets: [{ name: 'VIP', price: '50000', quantity: '1,000' }],
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should reject a price below what the gateway will charge', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        id: 'event1',
        status: EventStatus.ACTIVE,
        tickets: [{ name: 'VIP', price: '0.5', quantity: '10' }],
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should reject a price that is not a plain number', async () => {
      stubBuyer();
      mockEventRepo.findOne.mockResolvedValue({
        id: 'event1',
        status: EventStatus.ACTIVE,
        tickets: [{ name: 'VIP', price: '1,500', quantity: '10' }],
      });

      await expect(
        service.initPayment('event1', 'user1', 'VIP'),
      ).rejects.toThrow(BadRequestException);
      expect(axios.post).not.toHaveBeenCalled();
    });

    it('should allow a buy while the tier still has one left', async () => {
      stubBuyer();
      stubSold(9);

      const result = await service.initPayment('event1', 'user1', 'VIP');

      expect(result.authorizationUrl).toBe('url');
    });
  });

  describe('verifyPayment', () => {
    it('should throw if payment not found', async () => {
      mockPaymentRepo.findOne.mockResolvedValue(null);

      await expect(
        service.verifyPayment('ref', 'user1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should return verification result with the event to open', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        status: PaymentStatus.SUCCESS,
        user: { id: 'user1' },
        event: { id: 'event1', publicId: 'moonrise', title: 'Moonrise' },
      });

      (axios.get as jest.Mock).mockResolvedValue({
        data: { data: { status: 'success' } },
      });

      const result = await service.verifyPayment('ref', 'user1');

      expect(result).toEqual({
        paymentStatus: PaymentStatus.SUCCESS,
        gatewayStatus: 'success',
        event: { id: 'event1', publicId: 'moonrise' },
      });
    });

    /**
     * Paystack's webhook cannot reach a local backend, and can be slow or
     * misconfigured live, so verify has to be able to finish the order itself.
     */
    describe('completing a pending order', () => {
      function stubPendingOrder() {
        const payment = {
          id: 'payment1',
          reference: 'ref',
          amount: 5_000_000,
          status: PaymentStatus.PENDING,
          ticketTier: 'VIP',
          user: { id: 'user1', email: 'buyer@test.com' },
          event: {
            id: 'event1',
            publicId: 'moonrise',
            // No creator: the column is nullable and settlement never reads it.
            status: EventStatus.ACTIVE,
          },
        };

        mockPaymentRepo.findOne.mockResolvedValue(payment);
        mockPaymentRepo.save.mockResolvedValue({});
        mockAttendeeRepo.findOne.mockResolvedValue(null);
        mockAttendeeRepo.insert.mockResolvedValue({});
        mockNotifications.sendTicketEmail.mockResolvedValue(undefined);

        return payment;
      }

      function gatewaySays(status: string, amount = 5_000_000, currency = 'NGN') {
        (axios.get as jest.Mock).mockResolvedValue({
          data: { data: { status, amount, currency } },
        });
      }

      it('should issue the ticket when the gateway says the money arrived', async () => {
        stubPendingOrder();
        gatewaySays('success');

        const result = await service.verifyPayment('ref', 'user1');

        expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
        expect(mockPaymentRepo.save).toHaveBeenCalledWith(
          expect.objectContaining({ status: PaymentStatus.SUCCESS }),
        );
        expect(mockNotifications.sendTicketEmail).toHaveBeenCalledTimes(1);
        // The page's success branch reads this, not the gateway's word.
        expect(result.paymentStatus).toBe(PaymentStatus.SUCCESS);
      });

      it('should settle an order whose event has no creator', async () => {
        stubPendingOrder();
        gatewaySays('success');

        const result = await service.verifyPayment('ref', 'user1');

        // Event.creator is nullable, and settlement has no use for it.
        expect(result.paymentStatus).toBe(PaymentStatus.SUCCESS);
        expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
      });

      it('should not break the buyer\'s verify when the event is gone', async () => {
        const payment = stubPendingOrder();
        (payment as { event: unknown }).event = null;
        gatewaySays('success');

        const result = await service.verifyPayment('ref', 'user1');

        expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
        expect(mockNotifications.sendTicketEmail).not.toHaveBeenCalled();
        expect(result.paymentStatus).toBe(PaymentStatus.FAILED);
        expect(result.event).toBeNull();
      });

      it('should not settle the order when a unique violation is not the attendee race', async () => {
        stubPendingOrder();
        gatewaySays('success');
        // Postgres reports every unique violation as 23505; only one of this
        // table's constraints means "this buyer already has a ticket".
        mockAttendeeRepo.insert.mockRejectedValue({ code: '23505' });
        mockAttendeeRepo.findOne.mockResolvedValue(null);

        await expect(service.verifyPayment('ref', 'user1')).rejects.toMatchObject({
          code: '23505',
        });

        // A charged buyer with no ticket must not read as settled.
        expect(mockPaymentRepo.save).not.toHaveBeenCalled();
        expect(mockNotifications.sendTicketEmail).not.toHaveBeenCalled();
      });

      it('should settle without a second ticket when the race is lost', async () => {
        const payment = stubPendingOrder();
        gatewaySays('success');
        mockAttendeeRepo.insert.mockRejectedValue({ code: '23505' });
        // Nothing before the insert, the winner's row after it.
        mockAttendeeRepo.findOne
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'attendee1' });

        const result = await service.verifyPayment('ref', 'user1');

        expect(result.paymentStatus).toBe(PaymentStatus.SUCCESS);
        expect(payment.status).toBe(PaymentStatus.SUCCESS);
        expect(mockNotifications.sendTicketEmail).not.toHaveBeenCalled();
      });

      it('should do nothing when the webhook got there first', async () => {
        const payment = stubPendingOrder();
        payment.status = PaymentStatus.SUCCESS;
        gatewaySays('success');

        const result = await service.verifyPayment('ref', 'user1');

        expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
        expect(mockNotifications.sendTicketEmail).not.toHaveBeenCalled();
        expect(result.paymentStatus).toBe(PaymentStatus.SUCCESS);
      });

      it('should issue once when verify runs first and the webhook follows', async () => {
        const payment = stubPendingOrder();
        gatewaySays('success');

        await service.verifyPayment('ref', 'user1');
        // The webhook then arrives for the same, now settled, order.
        await service.handlePaystackWebhook(
          { event: 'charge.success', data: { reference: 'ref', amount: 5_000_000, currency: 'NGN', status: 'success' } },
          crypto
            .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!)
            .update(Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'ref', amount: 5_000_000, currency: 'NGN', status: 'success' } })))
            .digest('hex'),
          Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'ref', amount: 5_000_000, currency: 'NGN', status: 'success' } })),
        );

        expect(payment.status).toBe(PaymentStatus.SUCCESS);
        expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
        expect(mockNotifications.sendTicketEmail).toHaveBeenCalledTimes(1);
      });

      it('should not complete an order the gateway charged differently', async () => {
        stubPendingOrder();
        gatewaySays('success', 1_000);

        const result = await service.verifyPayment('ref', 'user1');

        expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
        expect(result.paymentStatus).toBe(PaymentStatus.PENDING);
      });

      it('should leave an order the gateway has not settled alone', async () => {
        stubPendingOrder();
        gatewaySays('pending');

        const result = await service.verifyPayment('ref', 'user1');

        expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
        expect(mockNotifications.sendTicketEmail).not.toHaveBeenCalled();
        expect(result.paymentStatus).toBe(PaymentStatus.PENDING);
        expect(result.gatewayStatus).toBe('pending');
      });
    });

    it('should refuse a reference that belongs to another buyer', async () => {
      mockPaymentRepo.findOne.mockResolvedValue({
        status: PaymentStatus.SUCCESS,
        user: { id: 'user1' },
        event: { id: 'event1', publicId: 'moonrise' },
      });

      await expect(
        service.verifyPayment('ref', 'someone-else'),
      ).rejects.toThrow(ForbiddenException);
      expect(axios.get).not.toHaveBeenCalled();
    });
  });

  describe('handlePaystackWebhook', () => {
    const charge = {
      event: 'charge.success',
      data: { reference: 'ref', amount: 5_000_000, currency: 'NGN', status: 'success' },
    };

    /** A paid order whose webhook has not been handled yet. */
    function stubPaidOrder() {
      mockPaymentRepo.findOne.mockResolvedValue({
        reference: 'ref',
        amount: 5_000_000,
        status: PaymentStatus.PENDING,
        ticketTier: 'VIP',
        user: { id: 'user1', email: 'buyer@test.com' },
        event: { id: 'event1', status: EventStatus.ACTIVE },
      });
      mockPaymentRepo.save.mockResolvedValue({});
      mockAttendeeRepo.findOne.mockResolvedValue(null);
      mockAttendeeRepo.insert.mockResolvedValue({});
      mockNotifications.sendTicketEmail.mockResolvedValue(undefined);
    }

    /** The webhook is called with the signature of its own body. */
    function signedCall(payload: object) {
      const rawBody = Buffer.from(JSON.stringify(payload));
      const signature = crypto
        .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!)
        .update(rawBody)
        .digest('hex');

      return service.handlePaystackWebhook(payload, signature, rawBody);
    }

    /** Through the door the gateway uses, not the private helper. */
    function unsignedCall(signature: string) {
      const rawBody = Buffer.from(JSON.stringify(charge));
      return service.handlePaystackWebhook(charge, signature, rawBody);
    }

    it('should throw if signature invalid', async () => {
      stubPaidOrder();

      await expect(unsignedCall('invalid')).rejects.toThrow(UnauthorizedException);
      expect(mockPaymentRepo.findOne).not.toHaveBeenCalled();
    });

    it('should refuse a signature of another length', async () => {
      stubPaidOrder();

      await expect(unsignedCall('a'.repeat(129))).rejects.toThrow(UnauthorizedException);
    });

    it('should save the attendee with its QR hash in one write', async () => {
      stubPaidOrder();

      await signedCall(charge);

      // qrHash is NOT NULL, so it has to be there on the first write.
      expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
      const attendee = mockAttendeeRepo.insert.mock.calls[0][0];
      expect(attendee.qrHash).toEqual(expect.any(String));

      // The scanner recomputes the hash from the id, so the two must agree.
      const expected = crypto
        .createHmac('sha256', process.env.QR_SECRET!)
        .update(attendee.id)
        .digest('hex');
      expect(attendee.qrHash).toBe(expected);
    });

    it('should leave the payment pending if the ticket cannot be created', async () => {
      stubPaidOrder();
      mockAttendeeRepo.insert.mockRejectedValue(new Error('null value in column "qrHash"'));

      await expect(signedCall(charge)).rejects.toThrow();

      // A payment marked SUCCESS makes Paystack's retry a no-op, which would
      // leave the buyer paid and with no ticket for good.
      expect(mockPaymentRepo.save).not.toHaveBeenCalled();
    });

    it('should refuse a charge in another currency', async () => {
      stubPaidOrder();

      await signedCall({ ...charge, data: { ...charge.data, currency: 'USD' } });
      expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
      expect(mockPaymentRepo.save).not.toHaveBeenCalled();
    });

    it('should refuse a charge the gateway did not settle', async () => {
      stubPaidOrder();

      await signedCall({ ...charge, data: { ...charge.data, status: 'abandoned' } });
      expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
    });

    it('should not re-settle an order that was already dropped', async () => {
      stubPaidOrder();
      mockPaymentRepo.findOne.mockResolvedValue({
        reference: 'ref',
        amount: 5_000_000,
        // Dropped because the event had closed; a retry must not revive it,
        // even if the event has since gone back on sale.
        status: PaymentStatus.FAILED,
        user: { id: 'user1', email: 'buyer@test.com' },
        event: { id: 'event1', status: EventStatus.ACTIVE },
      });

      await signedCall(charge);

      expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
      expect(mockPaymentRepo.save).not.toHaveBeenCalled();
    });

    it('should settle the order before it waits on any mail server', async () => {
      stubPaidOrder();
      const order: string[] = [];
      mockPaymentRepo.save.mockImplementation(() => {
        order.push('save');
        return Promise.resolve({});
      });
      mockNotifications.sendTicketEmail.mockImplementation(() => {
        order.push('email');
        return Promise.resolve(undefined);
      });

      await signedCall(charge);

      // SMTP between the insert and the status write widens the window where a
      // paid buyer has a ticket and an order that still reads PENDING.
      expect(order).toEqual(['save', 'email']);
    });

    it('should issue once when the webhook runs first and verify follows', async () => {
      const payment = {
        id: 'payment1',
        reference: 'ref',
        amount: 5_000_000,
        status: PaymentStatus.PENDING,
        ticketTier: 'VIP',
        user: { id: 'user1', email: 'buyer@test.com' },
        event: { id: 'event1', publicId: 'moonrise', status: EventStatus.ACTIVE },
      };

      mockPaymentRepo.findOne.mockResolvedValue(payment);
      mockPaymentRepo.save.mockResolvedValue({});
      mockAttendeeRepo.findOne.mockResolvedValue(null);
      mockAttendeeRepo.insert.mockResolvedValue({});
      mockNotifications.sendTicketEmail.mockResolvedValue(undefined);
      (axios.get as jest.Mock).mockResolvedValue({
        data: { data: { status: 'success', amount: 5_000_000, currency: 'NGN' } },
      });

      await signedCall(charge);
      await service.verifyPayment('ref', 'user1');

      expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
      expect(mockNotifications.sendTicketEmail).toHaveBeenCalledTimes(1);
    });

    it('should email the ticket once it is issued', async () => {
      stubPaidOrder();

      await signedCall(charge);

      const attendee = mockAttendeeRepo.insert.mock.calls[0][0];
      expect(mockNotifications.sendTicketEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'buyer@test.com',
          attendeeId: attendee.id,
          qrHash: attendee.qrHash,
          tier: 'VIP',
          event: expect.objectContaining({ id: 'event1' }),
        }),
      );
    });

    it('should still issue the ticket when the email fails', async () => {
      stubPaidOrder();
      mockNotifications.sendTicketEmail.mockRejectedValue(new Error('smtp down'));

      await signedCall(charge);

      expect(mockAttendeeRepo.insert).toHaveBeenCalledTimes(1);
      expect(mockPaymentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: PaymentStatus.SUCCESS }),
      );
    });

    it('should mark a charge for a closed event instead of dropping it', async () => {
      stubPaidOrder();
      mockPaymentRepo.findOne.mockResolvedValue({
        id: 'payment1',
        reference: 'ref',
        amount: 5_000_000,
        status: PaymentStatus.PENDING,
        user: { id: 'user1' },
        event: { id: 'event1', status: EventStatus.CANCELLED },
      });

      await signedCall(charge);

      // Money moved but no ticket can be issued: leaving it PENDING hides it.
      expect(mockAttendeeRepo.insert).not.toHaveBeenCalled();
      expect(mockPaymentRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: PaymentStatus.FAILED }),
      );
    });
  });
});
