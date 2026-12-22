import { assertRequiredSecrets } from './required-secrets';

describe('assertRequiredSecrets', () => {
  const valid = {
    PAYSTACK_SECRET_KEY: 'sk_test_value',
    QR_SECRET: 'qr-secret-value',
  };

  it('should pass when both secrets have a value', () => {
    expect(() => assertRequiredSecrets(valid)).not.toThrow();
  });

  it.each(['PAYSTACK_SECRET_KEY', 'QR_SECRET'])('should throw when %s is missing', (name) => {
    expect(() => assertRequiredSecrets({ ...valid, [name]: undefined })).toThrow(name);
  });

  // An empty key is the dangerous case: HMAC accepts it, so signatures and QR
  // hashes become forgeable by anyone.
  it.each(['PAYSTACK_SECRET_KEY', 'QR_SECRET'])('should throw when %s is empty', (name) => {
    expect(() => assertRequiredSecrets({ ...valid, [name]: '   ' })).toThrow(name);
  });

  it('should not put the value in the message', () => {
    expect(() => assertRequiredSecrets({ ...valid, QR_SECRET: '' }))
      .toThrow(/^QR_SECRET is missing or empty$/);
  });
});
