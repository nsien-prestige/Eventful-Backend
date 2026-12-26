import { Test, TestingModule } from '@nestjs/testing';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';
import { minutes } from '@nestjs/throttler';

// @Throttle's metadata keys. The package does not export its constants.
const THROTTLER_LIMIT = 'THROTTLER:LIMIT';
const THROTTLER_TTL = 'THROTTLER:TTL';

describe('PaymentController', () => {
  let controller: PaymentController;
  let service: PaymentService;

  const mockPaymentService = {
    initPayment: jest.fn(),
    verifyPayment: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [
        {
          provide: PaymentService,
          useValue: mockPaymentService,
        },
      ],
    }).compile();

    controller = module.get<PaymentController>(PaymentController);
    service = module.get<PaymentService>(PaymentService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should initialize payment', async () => {
    const dto = { eventId: 'event1', ticketTier: 'VIP' };
    const req = { user: { userId: 'user1' }, headers: { origin: 'http://localhost:5173' } };

    mockPaymentService.initPayment.mockResolvedValue({
      authorizationUrl: 'url',
      reference: 'ref',
    });

    const result = await controller.initPayment(dto as any, req);

    expect(service.initPayment).toHaveBeenCalledWith(
      'event1',
      'user1',
      'VIP',
      'http://localhost:5173',
    );
    expect(result.reference).toBe('ref');
  });

  it('should verify payment', async () => {
    mockPaymentService.verifyPayment.mockResolvedValue({
      paymentStatus: 'SUCCESS',
      gatewayStatus: 'success',
    });

    const result = await controller.verifyPayment('ref', { user: { userId: 'user1' } });

    expect(service.verifyPayment).toHaveBeenCalledWith('ref', 'user1');
    expect(result.gatewayStatus).toBe('success');
  });

  it('should throttle verify, which writes and calls Paystack per request', () => {
    const verify = PaymentController.prototype.verifyPayment;

    // The global 100/minute would let one account drive 100 outbound calls
    // with the live key, each settling an order and sending mail.
    expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, verify)).toBe(20);
    expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, verify)).toBe(minutes(1));
  });
});
