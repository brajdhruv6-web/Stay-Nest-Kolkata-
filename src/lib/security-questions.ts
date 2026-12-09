/**
 * Shared Security Question presets, normalization, validation, and OTP error classification.
 * Pure, dependency-free module so it can be imported by both client components and server routes.
 */

export const PRESET_SECURITY_QUESTIONS = [
  "What was the name of your first school?",
  "What is your mother's maiden name?",
  "What is the name of your childhood best friend?",
  "What is the name of your hometown or favorite city?",
  "What was the name of your first pet?",
  "What is your favorite movie or book?",
] as const;

export const CUSTOM_SECURITY_QUESTION_VALUE = '__custom__';

/**
 * Normalizes a security answer for consistent, case-insensitive comparison.
 */
export function normalizeSecurityAnswer(rawAnswer: string): string {
  return String(rawAnswer || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function validateSecurityQuestionInput(
  question: string,
  answer: string
): { valid: boolean; cleanQuestion: string; cleanAnswer: string; error?: string; field?: 'question' | 'answer' } {
  const cleanQuestion = String(question || '').trim().replace(/\s+/g, ' ');
  const cleanAnswer = String(answer || '').trim().replace(/\s+/g, ' ');

  if (cleanQuestion.length < 6) {
    return {
      valid: false,
      cleanQuestion,
      cleanAnswer,
      field: 'question',
      error: 'Please choose or enter a security question (at least 6 characters).',
    };
  }
  if (cleanQuestion.length > 180) {
    return {
      valid: false,
      cleanQuestion,
      cleanAnswer,
      field: 'question',
      error: 'Security question must be 180 characters or fewer.',
    };
  }
  if (cleanAnswer.length < 2) {
    return {
      valid: false,
      cleanQuestion,
      cleanAnswer,
      field: 'answer',
      error: 'Please enter a security answer (at least 2 characters).',
    };
  }
  if (cleanAnswer.length > 120) {
    return {
      valid: false,
      cleanQuestion,
      cleanAnswer,
      field: 'answer',
      error: 'Security answer must be 120 characters or fewer.',
    };
  }

  return {
    valid: true,
    cleanQuestion,
    cleanAnswer,
  };
}

/**
 * Basic syntax check for Login and Forgot Password flows.
 * Never rejects legitimate working emails due to strict signup heuristics.
 */
export function validateLoginEmail(rawEmail: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = String(rawEmail || '').trim().toLowerCase();
  if (!normalized || normalized.length < 5 || normalized.length > 160) {
    return { valid: false, normalized, error: 'Please enter a valid email address.' };
  }
  const basicEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!basicEmailRegex.test(normalized)) {
    return { valid: false, normalized, error: 'Please enter a valid email address (e.g. name@gmail.com).' };
  }
  return { valid: true, normalized };
}

/**
 * Classifies whether an SMTP delivery failure is a server-side SMTP auth/network/config issue
 * (in which case we MUST NOT blame the user's email address and should fall back to Firebase email verification).
 */
export function isServerSmtpFailure(errorMessage?: string | null, needsGmailConnection?: boolean): boolean {
  if (needsGmailConnection) return true;
  const msg = String(errorMessage || '').toLowerCase();
  if (!msg) return true;

  // Explicit recipient-rejected SMTP codes (550 5.1.1 User unknown, etc.)
  const isRecipientBounce =
    (msg.includes('550') || msg.includes('551') || msg.includes('553')) &&
    (msg.includes('user unknown') ||
      msg.includes('does not exist') ||
      msg.includes('no such user') ||
      msg.includes('recipient address rejected') ||
      msg.includes('mailbox unavailable'));

  if (isRecipientBounce) return false;

  // Server auth / connection / timeout / config issues
  return (
    msg.includes('535') ||
    msg.includes('eauth') ||
    msg.includes('app password') ||
    msg.includes('username and password not accepted') ||
    msg.includes('smtp login') ||
    msg.includes('smtp connection failed') ||
    msg.includes('smtp not configured') ||
    msg.includes('etimedout') ||
    msg.includes('econnection') ||
    msg.includes('econnrefused') ||
    msg.includes('esocket') ||
    msg.includes('enotfound') ||
    msg.includes('timeout') ||
    msg.includes('connect personal gmail')
  );
}
