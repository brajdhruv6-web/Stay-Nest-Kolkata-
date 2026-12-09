'use client';

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { validateLoginEmail } from '@/lib/security-questions';
import { sendUserPasswordResetEmail } from '@/lib/firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MailCheck,
  ShieldQuestion,
} from 'lucide-react';

interface ForgotPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultEmail?: string;
}

type Step = 'email' | 'question' | 'no_question' | 'sent';

export function ForgotPasswordDialog({
  open,
  onOpenChange,
  defaultEmail = '',
}: ForgotPasswordDialogProps) {
  const auth = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(defaultEmail);
  const [normalizedEmail, setNormalizedEmail] = useState('');
  const [securityQuestion, setSecurityQuestion] = useState('');
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [verifiedViaQuestion, setVerifiedViaQuestion] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tryingAnotherWay, setTryingAnotherWay] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep('email');
      setEmail(defaultEmail || '');
      setNormalizedEmail('');
      setSecurityQuestion('');
      setSecurityAnswer('');
      setVerifiedViaQuestion(false);
      setShowAnswer(false);
      setErrorMsg(null);
      setLoading(false);
      setTryingAnotherWay(false);
    }
  }, [open, defaultEmail]);

  const dispatchResetEmail = async (targetEmail: string, viaSecurityQuestion = false) => {
    if (!auth) {
      setErrorMsg('Authentication service is initializing. Please try again.');
      return false;
    }
    const res = await sendUserPasswordResetEmail(auth, targetEmail);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not send password reset email. Please try again.');
      return false;
    }
    setNormalizedEmail(targetEmail);
    setVerifiedViaQuestion(viaSecurityQuestion);
    setStep('sent');
    toast({
      title: 'Password Reset Link Sent',
      description: `Check ${targetEmail} (including Spam/Promotions) to reset your password.`,
    });
    return true;
  };

  // Primary flow: Enter registered email -> send password reset link immediately
  const handleSendResetLinkDirectly = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const check = validateLoginEmail(email);
    if (!check.valid) {
      setErrorMsg(check.error || 'Please enter a valid registered email address.');
      return;
    }

    setLoading(true);
    try {
      await dispatchResetEmail(check.normalized, false);
    } finally {
      setLoading(false);
    }
  };

  // Secondary flow: "Try another way" -> Security Question verification
  const handleTryAnotherWay = async (overrideEmail?: string) => {
    setErrorMsg(null);
    const candidate = overrideEmail || email || normalizedEmail;
    const check = validateLoginEmail(candidate);
    if (!check.valid) {
      setErrorMsg('Enter your registered email address first so we can load your security question.');
      return;
    }

    setTryingAnotherWay(true);
    try {
      const res = await fetch('/api/auth/security-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'lookup',
          email: check.normalized,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'Could not load your security question. Please try again.');
        return;
      }

      const resolvedEmail = data.normalizedEmail || check.normalized;
      setNormalizedEmail(resolvedEmail);

      if (data.hasSecurityQuestion && data.question) {
        setSecurityQuestion(data.question);
        setSecurityAnswer('');
        setStep('question');
      } else {
        setStep('no_question');
      }
    } catch {
      setErrorMsg('Network error. Please check your connection and try again.');
    } finally {
      setTryingAnotherWay(false);
    }
  };

  const handleVerifyAnswerAndSendReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!securityAnswer.trim()) {
      setErrorMsg('Please enter your security answer.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/security-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          email: normalizedEmail,
          answer: securityAnswer.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok || !data?.verified) {
        setErrorMsg(data?.error || 'Incorrect security answer. Please try again.');
        return;
      }

      await dispatchResetEmail(normalizedEmail, true);
    } catch {
      setErrorMsg('Could not verify your security answer. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendReset = async () => {
    const target = normalizedEmail || email.trim().toLowerCase();
    if (!target) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      await dispatchResetEmail(target, verifiedViaQuestion);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
            {step === 'sent' ? (
              <MailCheck className="h-5 w-5 text-emerald-500" />
            ) : step === 'question' || step === 'no_question' ? (
              <ShieldQuestion className="h-5 w-5" />
            ) : (
              <KeyRound className="h-5 w-5" />
            )}
          </div>
          <DialogTitle className="text-center font-headline text-xl">
            {step === 'email' && 'Forgot Password'}
            {step === 'question' && 'Verify via Security Question'}
            {step === 'no_question' && 'No Security Question Saved'}
            {step === 'sent' && 'Reset Link Sent'}
          </DialogTitle>
          <DialogDescription className="text-center">
            {step === 'email' &&
              'Enter your registered account email and we will send a password reset link directly to your inbox.'}
            {step === 'question' &&
              `Answer the security question saved for ${normalizedEmail} to verify your identity and receive your reset link.`}
            {step === 'no_question' &&
              `No security question is configured for ${normalizedEmail} yet. You can still reset your password directly via your registered email.`}
            {step === 'sent' &&
              (verifiedViaQuestion
                ? `Security question verified. A password reset link has been sent to ${normalizedEmail}.`
                : `We sent a password reset link to ${normalizedEmail}. Open the email and follow the link to set a new password.`)}
          </DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMsg}
          </div>
        )}

        {step === 'email' && (
          <form onSubmit={handleSendResetLinkDirectly} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email">Registered Email Address</Label>
              <Input
                id="forgot-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="yourname@gmail.com"
                autoFocus
                required
              />
            </div>

            <Button type="submit" className="w-full" disabled={loading || tryingAnotherWay}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send Reset Link to Email
            </Button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-border" />
              <span className="mx-3 shrink-0 text-[11px] uppercase tracking-wider text-muted-foreground">
                or
              </span>
              <div className="flex-grow border-t border-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              onClick={() => void handleTryAnotherWay()}
              disabled={loading || tryingAnotherWay}
            >
              {tryingAnotherWay ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldQuestion className="h-4 w-4 text-primary" />
              )}
              Try another way (Security Question)
            </Button>
          </form>
        )}

        {step === 'question' && (
          <form onSubmit={handleVerifyAnswerAndSendReset} className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Your Security Question
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">{securityQuestion}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="forgot-security-answer">Your Answer</Label>
              <div className="relative">
                <Input
                  id="forgot-security-answer"
                  type={showAnswer ? 'text' : 'password'}
                  value={securityAnswer}
                  onChange={(e) => setSecurityAnswer(e.target.value)}
                  placeholder="Type your security answer"
                  className="pr-10"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowAnswer((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label={showAnswer ? 'Hide answer' : 'Show answer'}
                >
                  {showAnswer ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Answers are not case-sensitive.
              </p>
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Verify Answer &amp; Send Reset Link
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-xs text-muted-foreground"
              onClick={() => {
                setErrorMsg(null);
                setStep('email');
              }}
              disabled={loading}
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to email reset
            </Button>
          </form>
        )}

        {step === 'no_question' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm">
              <p className="text-xs text-muted-foreground">Registered Email</p>
              <p className="font-medium text-foreground">{normalizedEmail}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                After signing back in, you can set a Security Question anytime under{' '}
                <strong className="text-foreground">My Account</strong>.
              </p>
            </div>

            <Button
              type="button"
              className="w-full"
              onClick={handleResendReset}
              disabled={loading}
            >
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send Reset Link to Email
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-xs text-muted-foreground"
              onClick={() => {
                setErrorMsg(null);
                setStep('email');
              }}
              disabled={loading}
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Use a different email
            </Button>
          </div>
        )}

        {step === 'sent' && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-muted-foreground">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              <span>
                A password reset link has been sent to{' '}
                <strong className="text-foreground">{normalizedEmail}</strong>. Check your Spam or
                Promotions folder if you don&apos;t see it within a minute.
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <Button type="button" className="w-full" onClick={() => onOpenChange(false)}>
                Done
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={handleResendReset}
                disabled={loading || tryingAnotherWay}
              >
                {loading && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                Resend Reset Link
              </Button>
              {!verifiedViaQuestion && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  onClick={() => void handleTryAnotherWay(normalizedEmail)}
                  disabled={loading || tryingAnotherWay}
                >
                  {tryingAnotherWay ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldQuestion className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Try another way (Security Question)
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
