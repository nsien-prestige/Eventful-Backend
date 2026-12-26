import { issueQrHash, ticketCode, ticketQrBuffer, ticketQrDataUrl, ticketQrPayload } from './ticket-qr';

describe('ticket QR', () => {
  const savedQrSecret = process.env.QR_SECRET;

  beforeAll(() => {
    process.env.QR_SECRET = 'test-qr-secret';
  });

  afterAll(() => {
    process.env.QR_SECRET = savedQrSecret;
  });

  it('should carry exactly what the scanner reads', () => {
    expect(JSON.parse(ticketQrPayload('att1', 'hash'))).toEqual({
      attendeeId: 'att1',
      qrHash: 'hash',
    });
  });

  it('should shorten the id to a readable code', () => {
    expect(ticketCode('7f3a1c2e-0000-4000-8000-000000000001')).toBe('7F3A1C2E');
  });

  it('should hash an id the same way twice, and differently per id', () => {
    expect(issueQrHash('att1')).toBe(issueQrHash('att1'));
    expect(issueQrHash('att1')).not.toBe(issueQrHash('att2'));
    expect(issueQrHash('att1')).toMatch(/^[0-9a-f]{64}$/);
  });

  // The one place a PNG is really drawn: every other spec mocks the encoder,
  // because the render costs seconds on a loaded worker.
  it('should render a real PNG data URL', async () => {
    const dataUrl = await ticketQrDataUrl('att1', 'hash');

    expect(dataUrl).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
  }, 20_000);

  it('should render a real PNG buffer for mail', async () => {
    const png = await ticketQrBuffer('att1', 'hash');

    // The PNG signature, so this is an image and not an error string.
    expect(png.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }, 20_000);
});
