import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStrictEmail } from './strict-validation';
import {
  isServerSmtpFailure,
  normalizeSecurityAnswer,
  validateLoginEmail,
  validateSecurityQuestionInput,
} from './security-questions';
import {
  hashSecurityAnswer,
  verifySecurityAnswerHash,
} from './server-security-question-store';

test('validateStrictEmail accepts legitimate working emails including short and numeric Gmail IDs', () => {
  const validEmails = [
    'brajdhruv6@gmail.com',
    'ab@gmail.com',
    '9830123456@gmail.com',
    'n.a@gmail.com',
    'rk@iitkgp.ac.in',
    'student+staynest@outlook.com',
    'rahul.sen@university.education',
  ];

  for (const email of validEmails) {
    const res = validateStrictEmail(email);
    assert.equal(res.valid, true, `Expected "${email}" to be valid, got: ${res.error}`);
  }
});

test('validateStrictEmail still blocks disposable domains and catches common Gmail typos', () => {
  const disposable = validateStrictEmail('someone@mailinator.com');
  assert.equal(disposable.valid, false);

  const typo = validateStrictEmail('rahul@gamil.com');
  assert.equal(typo.valid, false);
  assert.match(typo.error || '', /gmail\.com/i);
});

test('validateLoginEmail accepts any valid email syntax without strict signup blocks', () => {
  assert.equal(validateLoginEmail('test@example.com').valid, true);
  assert.equal(validateLoginEmail('9830123456@gmail.com').valid, true);
  assert.equal(validateLoginEmail('not-an-email').valid, false);
});

test('isServerSmtpFailure distinguishes server SMTP auth errors from recipient bounce errors', () => {
  // Server-side Gmail 535 App Password failure MUST NOT blame user email
  assert.equal(
    isServerSmtpFailure(
      'Gmail rejected SMTP login. Use a 16-character Google App Password for SMTP_PASS, or connect Personal Gmail in Admin.',
      true
    ),
    true
  );
  assert.equal(isServerSmtpFailure('SMTP connection failed (ETIMEDOUT)', false), true);

  // Explicit recipient-not-found bounce is NOT a server config failure
  assert.equal(
    isServerSmtpFailure('550 5.1.1 The email account that you tried to reach does not exist.', false),
    false
  );
});

test('security question validation and scrypt hashing verify case-insensitively and reject wrong answers', () => {
  const validCheck = validateSecurityQuestionInput(
    'What was the name of your first school?',
    '  St. Xavier   Kolkata  '
  );
  assert.equal(validCheck.valid, true);
  assert.equal(normalizeSecurityAnswer('  St. Xavier   Kolkata  '), 'st. xavier kolkata');

  const { salt, hash } = hashSecurityAnswer('St. Xavier Kolkata');
  assert.equal(verifySecurityAnswerHash('st. xavier kolkata', salt, hash), true);
  assert.equal(verifySecurityAnswerHash('  ST. XAVIER   KOLKATA ', salt, hash), true);
  assert.equal(verifySecurityAnswerHash('Wrong School', salt, hash), false);

  const shortAnswer = validateSecurityQuestionInput('What was your first pet?', 'a');
  assert.equal(shortAnswer.valid, false);
  assert.equal(shortAnswer.field, 'answer');
});
