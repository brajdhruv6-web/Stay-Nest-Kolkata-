import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { normalizeSecurityAnswer } from './security-questions';

export interface StoredSecurityQuestionRecord {
  uid: string;
  email: string;
  question: string;
  answerSalt: string;
  answerHash: string;
  updatedAt: number;
}

interface SecurityQuestionStoreFile {
  byEmail: Record<string, StoredSecurityQuestionRecord>;
}

const STORE_PATH = path.join('/tmp', 'staynest-security-questions.json');
let memoryCache: SecurityQuestionStoreFile | null = null;

function loadStore(): SecurityQuestionStoreFile {
  if (memoryCache) return memoryCache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SecurityQuestionStoreFile>;
      if (parsed && parsed.byEmail && typeof parsed.byEmail === 'object') {
        memoryCache = { byEmail: parsed.byEmail };
        return memoryCache;
      }
    }
  } catch (err) {
    console.warn('Could not load security question store, initializing empty store:', err);
  }
  memoryCache = { byEmail: {} };
  return memoryCache;
}

function saveStore(store: SecurityQuestionStoreFile): void {
  memoryCache = store;
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(store), 'utf8');
  } catch (err) {
    console.warn('Could not persist security question store:', err);
  }
}

export function hashSecurityAnswer(
  rawAnswer: string,
  saltHex?: string
): { salt: string; hash: string } {
  const normalized = normalizeSecurityAnswer(rawAnswer);
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return { salt, hash: derived };
}

export function verifySecurityAnswerHash(
  rawAnswer: string,
  saltHex: string,
  expectedHashHex: string
): boolean {
  if (!saltHex || !expectedHashHex) return false;
  const { hash } = hashSecurityAnswer(rawAnswer, saltHex);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHashHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function upsertUserSecurityQuestion(params: {
  uid: string;
  email: string;
  question: string;
  answer: string;
}): { question: string; updatedAt: number } {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanQuestion = params.question.trim().replace(/\s+/g, ' ').slice(0, 180);
  const { salt, hash } = hashSecurityAnswer(params.answer);
  const updatedAt = Date.now();

  const store = loadStore();
  store.byEmail[cleanEmail] = {
    uid: params.uid,
    email: cleanEmail,
    question: cleanQuestion,
    answerSalt: salt,
    answerHash: hash,
    updatedAt,
  };
  saveStore(store);

  return { question: cleanQuestion, updatedAt };
}

export function getSecurityQuestionRecordByEmail(
  rawEmail: string
): StoredSecurityQuestionRecord | null {
  const cleanEmail = rawEmail.trim().toLowerCase();
  const store = loadStore();
  return store.byEmail[cleanEmail] || null;
}

export function getSecurityQuestionByUid(
  uid: string,
  emailHint?: string
): { question: string; updatedAt: number } | null {
  const store = loadStore();
  if (emailHint) {
    const byEmail = store.byEmail[emailHint.trim().toLowerCase()];
    if (byEmail && byEmail.uid === uid) {
      return { question: byEmail.question, updatedAt: byEmail.updatedAt };
    }
  }
  for (const record of Object.values(store.byEmail)) {
    if (record.uid === uid) {
      return { question: record.question, updatedAt: record.updatedAt };
    }
  }
  return null;
}
