import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotificationsService } from './notifications.service';
import { Notification } from './notifications.entity';

// Same reason as tickets.controller.spec: a real PNG render costs seconds
// under load, and what it draws is the qrcode package's business.
jest.mock('qrcode', () => ({
  toBuffer: jest.fn(async () => Buffer.from('png-bytes')),
}));

describe('NotificationsService.sendTicketEmail', () => {
  let service: NotificationsService;
  let sendMail: jest.Mock;

  const ticket = {
    to: 'buyer@test.com',
    attendeeId: '7f3a1c2e-0000-4000-8000-000000000001',
    qrHash: 'hash',
    tier: 'VIP',
    event: {
      publicId: 'moonrise',
      title: 'Moonrise <Live>',
      date: new Date('2027-01-01T19:00:00Z'),
      locationType: 'in-person',
      venueAddress: 'Victoria Island, Lagos',
    },
  };

  // backend/.env sets FRONTEND_URL, so a test that checks the link is absent
  // only passed because an earlier test had deleted it.
  const savedUrls = {
    FRONTEND_URL: process.env.FRONTEND_URL,
    FRONTEND_URLS: process.env.FRONTEND_URLS,
  };

  afterAll(() => {
    process.env.FRONTEND_URL = savedUrls.FRONTEND_URL;
    process.env.FRONTEND_URLS = savedUrls.FRONTEND_URLS;
  });

  beforeEach(async () => {
    delete process.env.FRONTEND_URL;
    delete process.env.FRONTEND_URLS;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: { find: jest.fn(), save: jest.fn() } },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
    sendMail = jest.fn().mockResolvedValue({});
    service['transporter'] = { sendMail } as any;
  });

  afterEach(() => {
    delete process.env.FRONTEND_URL;
    delete process.env.FRONTEND_URLS;
  });

  it('should send the ticket with the QR inline', async () => {
    await service.sendTicketEmail(ticket);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];

    expect(mail.to).toBe('buyer@test.com');
    expect(mail.attachments).toEqual([
      expect.objectContaining({ cid: expect.any(String), content: expect.any(Buffer) }),
    ]);
    // Inline, not a data: URL, which mail clients block.
    expect(mail.html).toContain(`cid:${mail.attachments[0].cid}`);
    expect(mail.html).not.toContain('data:image');
    expect(mail.html).toContain('7F3A1C2E');
    expect(mail.html).toContain('VIP');
    expect(mail.html).toContain('Victoria Island, Lagos');
  });

  it('should escape values that come from the event', async () => {
    await service.sendTicketEmail(ticket);

    const { html } = sendMail.mock.calls[0][0];
    expect(html).toContain('Moonrise &lt;Live&gt;');
    expect(html).not.toContain('<Live>');
  });

  it('should link to the ticket page when the frontend url is set', async () => {
    process.env.FRONTEND_URL = 'https://eventful.test';

    await service.sendTicketEmail(ticket);

    expect(sendMail.mock.calls[0][0].html).toContain('https://eventful.test/ticket/moonrise');
  });

  it('should fall back to the first FRONTEND_URLS entry', async () => {
    // What the deployment actually sets, with a trailing slash.
    process.env.FRONTEND_URLS = 'https://eventful.test/,https://other.test';

    await service.sendTicketEmail(ticket);

    expect(sendMail.mock.calls[0][0].html).toContain('https://eventful.test/ticket/moonrise');
  });

  it('should state the time in Lagos, as the page does', async () => {
    await service.sendTicketEmail(ticket);

    // 19:00 UTC is 20:00 in Lagos (UTC+1, no DST).
    const { html } = sendMail.mock.calls[0][0];
    expect(html).toContain('8:00');
    expect(html).not.toContain('UTC');
  });

  it('should leave the link out rather than guess at it', async () => {
    await service.sendTicketEmail(ticket);

    expect(sendMail.mock.calls[0][0].html).not.toContain('/ticket/');
  });

  it('should give an online event its joining link, as the page does', async () => {
    await service.sendTicketEmail({
      ...ticket,
      event: { ...ticket.event, locationType: 'online', venueAddress: '', meetingLink: 'https://meet.test/x' },
    });

    expect(sendMail.mock.calls[0][0].html).toContain('href="https://meet.test/x"');
  });

  it('should not link a meeting link that is not http', async () => {
    await service.sendTicketEmail({
      ...ticket,
      event: { ...ticket.event, venueAddress: '', meetingLink: 'javascript:alert(1)' },
    });

    const { html } = sendMail.mock.calls[0][0];
    expect(html).not.toContain('javascript:');
    expect(html).toContain('Online');
  });

  it('should say where there is nothing to say', async () => {
    await service.sendTicketEmail({
      ...ticket,
      event: { ...ticket.event, venueAddress: '', meetingLink: null },
    });

    expect(sendMail.mock.calls[0][0].html).toContain('To be announced');
  });

  it('should swallow a send failure so the ticket still stands', async () => {
    sendMail.mockRejectedValue(new Error('smtp down'));

    await expect(service.sendTicketEmail(ticket)).resolves.toBeUndefined();
  });
});
