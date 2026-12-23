import { Test, TestingModule } from '@nestjs/testing';
import { TicketsController } from './tickets.controller';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventAttendee } from 'src/events/events-entity.entity';
import { Payment, PaymentStatus } from 'src/payment/payment.entity';
import * as QRCode from 'qrcode';
import { issueQrHash } from './ticket-qr';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

describe('TicketsController', () => {
  let controller: TicketsController;

  const savedQrSecret = process.env.QR_SECRET;

  beforeAll(() => {
    process.env.QR_SECRET = 'test-qr-secret';
  });

  afterAll(() => {
    process.env.QR_SECRET = savedQrSecret;
  });

  const mockAttendeeRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
  };

  const mockPaymentRepo = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TicketsController],
      providers: [
        {
          provide: getRepositoryToken(EventAttendee),
          useValue: mockAttendeeRepo,
        },
        {
          provide: getRepositoryToken(Payment),
          useValue: mockPaymentRepo,
        },
      ],
    }).compile();

    controller = module.get<TicketsController>(TicketsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // =========================
  // getMyQr
  // =========================
  describe('getMyQr', () => {
    const req = { user: { userId: 'user1' } };

    const attendee = {
      id: '7f3a1c2e-0000-4000-8000-000000000001',
      qrHash: 'hash',
      scannedAt: null,
      user: { id: 'user1', email: 'buyer@test.com' },
      event: {
        id: 'event1',
        publicId: 'moonrise',
        title: 'Moonrise',
        date: new Date('2027-01-01T19:00:00Z'),
        endDate: new Date('2027-01-01T23:00:00Z'),
        locationType: 'in-person',
        venueAddress: 'Victoria Island, Lagos',
        meetingLink: null,
      },
    };

    it('should return the ticket the page needs', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(attendee);
      mockPaymentRepo.findOne.mockResolvedValue({ ticketTier: 'VIP' });

      const result = await controller.getMyQr(req as any, 'event1');

      expect(result).toEqual({
        attendeeId: attendee.id,
        code: '7F3A1C2E',
        qrDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
        scannedAt: null,
        email: 'buyer@test.com',
        tier: 'VIP',
        event: {
          id: 'event1',
          publicId: 'moonrise',
          title: 'Moonrise',
          date: attendee.event.date,
          endDate: attendee.event.endDate,
          locationType: 'in-person',
          venueAddress: 'Victoria Island, Lagos',
          meetingLink: null,
        },
      });
    });

    it('should encode exactly the scan payload, nothing else', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(attendee);
      mockPaymentRepo.findOne.mockResolvedValue(null);

      const { qrDataUrl } = await controller.getMyQr(req as any, 'event1');

      // POST /tickets/scan takes { attendeeId, qrHash }; no QR decoder is
      // installed, so the same encoder re-encodes that body and the two images
      // must match byte for byte.
      const expected = await QRCode.toDataURL(
        JSON.stringify({ attendeeId: attendee.id, qrHash: 'hash' }),
      );
      expect(qrDataUrl).toBe(expected);
    });

    it('should call a ticket without a paid order free', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(attendee);
      mockPaymentRepo.findOne.mockResolvedValue(null);

      const result = await controller.getMyQr(req as any, 'event1');

      expect(result.tier).toBe('Free');
      // Only a settled order names a tier.
      expect(mockPaymentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: PaymentStatus.SUCCESS }),
        }),
      );
    });

    it('should take the tier from the latest settled order', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(attendee);
      mockPaymentRepo.findOne.mockResolvedValue({ ticketTier: 'VIP' });

      await controller.getMyQr(req as any, 'event1');

      // More than one paid order per event is possible; the newest one is the
      // tier the holder last bought.
      expect(mockPaymentRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ order: { createdAt: 'DESC' } }),
      );
    });

    it('should throw if ticket not found', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(null);

      await expect(
        controller.getMyQr({ user: { userId: '1' } } as any, 'event1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // =========================
  // scanText
  // =========================
  describe('scanText', () => {
    // The real hash of the real id: mocking crypto here is what hid the free-
    // ticket bug, since every value compared equal.
    let validHash: string;

    beforeAll(() => {
      validHash = issueQrHash('1');
    });

    it('should throw if ticket not found', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue(null);

      await expect(
        controller.scanText(
          { attendeeId: '1', qrHash: validHash },
          { user: { userId: 'creator1' } } as any,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw if not creator', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        event: { creator: { id: 'creator1' } },
      });

      await expect(
        controller.scanText(
          { attendeeId: '1', qrHash: validHash },
          { user: { userId: 'wrongCreator' } } as any,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw if ticket already used', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        scannedAt: new Date(),
        event: { creator: { id: 'creator1' } },
      });

      await expect(
        controller.scanText(
          { attendeeId: '1', qrHash: validHash },
          { user: { userId: 'creator1' } } as any,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw if QR invalid', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        scannedAt: null,
        event: { creator: { id: 'creator1' } },
      });

      await expect(
        controller.scanText(
          { attendeeId: '1', qrHash: 'wronghash' },
          { user: { userId: 'creator1' } } as any,
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should scan successfully', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        scannedAt: null,
        user: { username: 'john' },
        event: { creator: { id: 'creator1' } },
      });

      mockAttendeeRepo.save.mockResolvedValue({});

      const result = await controller.scanText(
        { attendeeId: '1', qrHash: validHash },
        { user: { userId: 'creator1' } } as any,
      );

      expect(result.success).toBe(true);
      expect(mockAttendeeRepo.save).toHaveBeenCalled();
    });

    it('should load the holder, whose name it returns', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        scannedAt: null,
        user: { username: 'john' },
        event: { creator: { id: 'creator1' } },
      });
      mockAttendeeRepo.save.mockResolvedValue({});

      await controller.scanText(
        { attendeeId: '1', qrHash: validHash },
        { user: { userId: 'creator1' } } as any,
      );

      // Without the relation the row comes back with no user and the scan
      // 500s after it has already burned the ticket.
      expect(mockAttendeeRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          relations: expect.arrayContaining(['user']),
        }),
      );
    });

    it('should accept a free ticket issued by the free path', async () => {
      // What events.service stores for a free registration.
      const freeId = 'bd5f1a90-0000-4000-8000-00000000000f';
      const stored = issueQrHash(freeId);

      mockAttendeeRepo.findOne.mockResolvedValue({
        id: freeId,
        qrHash: stored,
        scannedAt: null,
        user: { username: 'ada' },
        event: { creator: { id: 'creator1' } },
      });
      mockAttendeeRepo.save.mockResolvedValue({});

      const result = await controller.scanText(
        { attendeeId: freeId, qrHash: stored },
        { user: { userId: 'creator1' } } as any,
      );

      expect(result.success).toBe(true);
    });

    it('should refuse a hash of another length', async () => {
      mockAttendeeRepo.findOne.mockResolvedValue({
        id: '1',
        scannedAt: null,
        user: { username: 'john' },
        event: { creator: { id: 'creator1' } },
      });

      await expect(
        controller.scanText(
          { attendeeId: '1', qrHash: validHash + 'ff' },
          { user: { userId: 'creator1' } } as any,
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
