/**
 * Strict Email & Phone Number Validation Utilities
 * Shared between client forms and server verification routes to reject
 * disposable emails, fake/typo domains, and dummy/repeating phone numbers.
 */

const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'pokemail.net',
  'spam4.me',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmailo.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  '10minutemail.com',
  '10minutemail.net',
  '10minmail.com',
  'minutemail.com',
  'throwaway.email',
  'throwawaymail.com',
  'trashmail.com',
  'trashmail.net',
  'trashmail.org',
  'fakeinbox.com',
  'fakemail.net',
  'fakemailgenerator.com',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'maildrop.cc',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'mytemp.email',
  'getairmail.com',
  'mailcatch.com',
  'emailondeck.com',
  'discard.email',
  'dropmail.me',
  'incognitomail.org',
  'inboxkitten.com',
  'mailtemp.info',
  'tempinbox.com',
  'tempr.email',
  'spamgourmet.com',
  'spambox.us',
  'burnermail.io',
  'harakirimail.com',
  'jetable.org',
  'mailexpire.com',
  'mailmoat.com',
  'mailsac.com',
  'moakt.com',
  'mt2015.com',
  'mytrashmail.com',
  'nospam.ze.tc',
  'owlpic.com',
  'proxymail.eu',
  'rcpt.at',
  'spamfree24.org',
  'spamhole.com',
  'tempail.com',
  'wegwerfmail.de',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'test.org',
  'fake.com',
  'abc.com',
  'xyz.com',
  'dummy.com',
  'invalid.com',
  'localhost.localdomain',
]);

const TYPO_DOMAIN_SUGGESTIONS: Record<string, string> = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmai.com': 'gmail.com',
  'yahooo.com': 'yahoo.com',
  'yaho.com': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'iclud.com': 'icloud.com',
};

const BLOCKED_FAKE_LOCAL_PARTS = new Set([
  'test',
  'testing',
  'fake',
  'fakeemail',
  'dummy',
  'asdf',
  'asdfg',
  'qwerty',
  'zxcvb',
  '1234',
  '12345',
  '123456',
  '123456789',
  '1234567890',
  'abc',
  'abcd',
  'abcde',
  'abcdef',
  'xyz',
  'none',
  'null',
  'na',
  'temp',
  'tempmail',
  'noreply',
  'no-reply',
  'anonymous',
  'unknown',
  'user',
  'sample',
]);

const KNOWN_DUMMY_PHONES = new Set([
  '9876543210',
  '9876543211',
  '9999999999',
  '8888888888',
  '7777777777',
  '6666666666',
  '9999988888',
  '9876501234',
  '9123456789',
  '9012345678',
  '8765432109',
  '7654321098',
  '6543210987',
  '6789012345',
  '7890123456',
  '8901234567',
  '9898989898',
  '9090909090',
  '8080808080',
  '7070707070',
  '6060606060',
  '9191919191',
  '9988776655',
]);

export interface EmailValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export interface PhoneValidationResult {
  valid: boolean;
  e164: string;
  national10: string;
  error?: string;
}

export function validateStrictEmail(rawEmail: string): EmailValidationResult {
  const normalized = String(rawEmail || '').trim().toLowerCase();

  if (!normalized || normalized.length < 5 || normalized.length > 160) {
    return { valid: false, normalized, error: 'Please enter a valid email address.' };
  }

  if (!STRICT_EMAIL_REGEX.test(normalized)) {
    return { valid: false, normalized, error: 'Please enter a valid email format (e.g. name@gmail.com).' };
  }

  const [localPart, domain] = normalized.split('@');
  if (!localPart || !domain || localPart.length < 1) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address.',
    };
  }

  if (localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return { valid: false, normalized, error: 'Invalid dots in email address.' };
  }

  if (TYPO_DOMAIN_SUGGESTIONS[domain]) {
    return {
      valid: false,
      normalized,
      error: `Did you mean "${localPart}@${TYPO_DOMAIN_SUGGESTIONS[domain]}"? Please check your email spelling.`,
    };
  }

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalized,
      error: 'Temporary or disposable email domains are not allowed. Please use a real email address.',
    };
  }

  // Block subdomains of disposable providers (e.g. abc.mailinator.com)
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) {
      return {
        valid: false,
        normalized,
        error: 'Disposable email addresses are blocked. Please use your real email.',
      };
    }
  }

  // Only block obvious placeholder local parts when paired with non-custom free domains
  const obviousDummyLocals = new Set([
    'fakeemail',
    'dummy',
    'tempmail',
    'noreply',
    'no-reply',
    'asdfgh',
    'qwerty123',
  ]);
  const strippedLocal = localPart.replace(/[._+-]/g, '');
  if (obviousDummyLocals.has(strippedLocal)) {
    return {
      valid: false,
      normalized,
      error: 'Placeholder email addresses are not accepted. Please enter your real email.',
    };
  }

  const tld = domain.split('.').pop() || '';
  if (tld.length < 2 || !/^[a-z]{2,24}$/.test(tld)) {
    return { valid: false, normalized, error: 'Invalid email domain extension.' };
  }

  return { valid: true, normalized };
}

function isSequentialDigits(digits: string): boolean {
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  return asc.includes(digits) || desc.includes(digits);
}

export function validateStrictPhone(rawPhone: string): PhoneValidationResult {
  const cleaned = String(rawPhone || '').trim();
  const digitsOnly = cleaned.replace(/[^\d]/g, '');

  if (!digitsOnly) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'A real 10-digit mobile number is required.',
    };
  }

  let national10 = '';
  let e164 = '';

  // Case 1: Indian 10-digit mobile number (e.g. 9830123456)
  if (digitsOnly.length === 10) {
    if (!/^[6-9]\d{9}$/.test(digitsOnly)) {
      return {
        valid: false,
        e164: '',
        national10: '',
        error: 'Enter a real 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
      };
    }
    national10 = digitsOnly;
    e164 = `+91${digitsOnly}`;
  }
  // Case 2: Indian number with leading 0 (e.g. 09830123456)
  else if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    const trimmed = digitsOnly.slice(1);
    if (!/^[6-9]\d{9}$/.test(trimmed)) {
      return {
        valid: false,
        e164: '',
        national10: '',
        error: 'Enter a real Indian mobile number starting with 6, 7, 8, or 9.',
      };
    }
    national10 = trimmed;
    e164 = `+91${trimmed}`;
  }
  // Case 3: Indian number with country code 91 (e.g. +919830123456)
  else if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    const trimmed = digitsOnly.slice(2);
    if (!/^[6-9]\d{9}$/.test(trimmed)) {
      return {
        valid: false,
        e164: '',
        national10: '',
        error: 'Enter a real Indian mobile number starting with 6, 7, 8, or 9 after +91.',
      };
    }
    national10 = trimmed;
    e164 = `+91${trimmed}`;
  }
  // Case 4: International E.164 number explicitly prefixed with +
  else if (cleaned.startsWith('+') && digitsOnly.length >= 10 && digitsOnly.length <= 15) {
    e164 = `+${digitsOnly}`;
    national10 = digitsOnly.slice(-10);
  } else {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'Please enter a valid 10-digit mobile number (or include country code like +91).',
    };
  }

  // Anti-fake checks on the 10-digit mobile core
  if (KNOWN_DUMMY_PHONES.has(national10)) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'Fake or test phone numbers are not allowed. Please enter your real mobile number.',
    };
  }

  if (/^(\d)\1{9}$/.test(national10)) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'Repeating digits are not a real phone number.',
    };
  }

  if (isSequentialDigits(national10) || isSequentialDigits(national10.slice(0, 7)) || isSequentialDigits(national10.slice(3))) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'Sequential dummy phone numbers are not allowed.',
    };
  }

  // Reject numbers with fewer than 3 distinct digits (e.g., 9898989898 or 9000000001)
  const uniqueDigits = new Set(national10.split('')).size;
  if (uniqueDigits < 3) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'Please enter a real active mobile number.',
    };
  }

  // Reject 6+ consecutive identical digits (e.g. 9800000001)
  if (/(\d)\1{5,}/.test(national10)) {
    return {
      valid: false,
      e164: '',
      national10: '',
      error: 'This phone number looks invalid. Please enter your real mobile number.',
    };
  }

  return { valid: true, e164, national10 };
}

export function normalizePhoneForStorage(rawPhone: string): string {
  const result = validateStrictPhone(rawPhone);
  return result.valid ? result.e164 : '';
}
