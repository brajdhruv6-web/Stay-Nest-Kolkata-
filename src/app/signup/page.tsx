'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import {
  signUp,
  signInWithGoogle,
  completeGoogleAccountCreation,
  signOut,
  type PendingGoogleUser,
} from '@/lib/firebase/auth';
import { validateStrictEmail, validateStrictPhone } from '@/lib/strict-validation';
import {
  CUSTOM_SECURITY_QUESTION_VALUE,
  PRESET_SECURITY_QUESTIONS,
  validateSecurityQuestionInput,
} from '@/lib/security-questions';
import { ConnectGmailButton } from '@/components/connect-gmail-button';
import { ForgotPasswordDialog } from '@/components/forgot-password-dialog';
import {
  Loader2,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
  MailCheck,
  ArrowLeft,
  ShieldQuestion,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { useAuth, useFirestore } from '@/firebase';

const formSchema = z
  .object({
    role: z.enum(['student', 'landlord']),
    name: z
      .string()
      .trim()
      .min(2, 'Please enter your full name (at least 2 characters).')
      .max(100, 'Name is too long.'),
    email: z
      .string()
      .trim()
      .superRefine((val, ctx) => {
        const res = validateStrictEmail(val);
        if (!res.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: res.error || 'Please enter a valid email address.',
          });
        }
      }),
    phoneNumber: z
      .string()
      .trim()
      .superRefine((val, ctx) => {
        // Optional or 10-digit mobile number — NO OTP required for phone number
        if (!val) return;
        const res = validateStrictPhone(val);
        if (!res.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: res.error || 'Please enter a valid 10-digit mobile number.',
          });
        }
      }),
    password: z.string().min(6, 'Password must be at least 6 characters long.'),
    securityQuestionPreset: z.string().min(1, 'Please select a security question.'),
    customSecurityQuestion: z.string().trim().max(180).optional(),
    securityAnswer: z
      .string()
      .trim()
      .min(2, 'Please enter a security answer (at least 2 characters).')
      .max(120, 'Security answer is too long.'),
  })
  .superRefine((data, ctx) => {
    const resolvedQuestion =
      data.securityQuestionPreset === CUSTOM_SECURITY_QUESTION_VALUE
        ? data.customSecurityQuestion || ''
        : data.securityQuestionPreset;
    const sqCheck = validateSecurityQuestionInput(resolvedQuestion, data.securityAnswer);
    if (!sqCheck.valid) {
      if (sqCheck.field === 'question') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path:
            data.securityQuestionPreset === CUSTOM_SECURITY_QUESTION_VALUE
              ? ['customSecurityQuestion']
              : ['securityQuestionPreset'],
          message: sqCheck.error || 'Please enter a valid security question.',
        });
      } else {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['securityAnswer'],
          message: sqCheck.error || 'Please enter a valid security answer.',
        });
      }
    }
  });

type FormValues = z.infer<typeof formSchema>;

export default function SignupPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showSecurityAnswer, setShowSecurityAnswer] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const auth = useAuth();
  const firestore = useFirestore();

  // Step 2A: Email-ONLY 6-digit OTP verification (when server SMTP is active)
  const [otpStep, setOtpStep] = useState<{
    pendingValues: FormValues;
    normalizedEmail: string;
    resolvedSecurityQuestion: string;
  } | null>(null);
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [resendingOtp, setResendingOtp] = useState(false);

  // Step 2B: Real Firebase Auth email verification link confirmation (when SMTP is unavailable)
  const [emailLinkStep, setEmailLinkStep] = useState<{
    email: string;
    role: 'student' | 'landlord';
    firebaseVerificationSent: boolean;
  } | null>(null);
  const [checkingLinkVerify, setCheckingLinkVerify] = useState(false);
  const [resendingLink, setResendingLink] = useState(false);

  // Google Sign-In onboarding step (name + optional security question)
  const [pendingGoogleUser, setPendingGoogleUser] = useState<PendingGoogleUser | null>(null);
  const [googleName, setGoogleName] = useState('');
  const [googleRole, setGoogleRole] = useState<'student' | 'landlord'>('student');
  const [googleSecurityQuestion, setGoogleSecurityQuestion] = useState<string>(
    PRESET_SECURITY_QUESTIONS[0]
  );
  const [googleSecurityAnswer, setGoogleSecurityAnswer] = useState('');

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      role: 'student',
      name: '',
      email: '',
      password: '',
      phoneNumber: '',
      securityQuestionPreset: PRESET_SECURITY_QUESTIONS[0],
      customSecurityQuestion: '',
      securityAnswer: '',
    },
  });

  const role = form.watch('role');
  const selectedPreset = form.watch('securityQuestionPreset');
  const typedEmail = form.watch('email');

  const resolveSecurityQuestion = (values: FormValues): string => {
    return values.securityQuestionPreset === CUSTOM_SECURITY_QUESTION_VALUE
      ? (values.customSecurityQuestion || '').trim()
      : values.securityQuestionPreset.trim();
  };

  const handleGoogleSignIn = async () => {
    if (!auth || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Initialization error',
        description: 'Firebase services are not ready. Please try again in a moment.',
      });
      return;
    }
    setGoogleLoading(true);
    try {
      const result = await signInWithGoogle(auth, role, firestore);
      if (result.error) {
        if (result.error.code !== 'auth/popup-closed-by-user') {
          toast({
            variant: 'destructive',
            title: 'Google sign up failed',
            description: result.error.message || 'Could not sign up with Google.',
          });
        }
        return;
      }

      if (result.needsNameCompletion && result.pendingGoogleUser) {
        setPendingGoogleUser(result.pendingGoogleUser);
        setGoogleName(result.pendingGoogleUser.suggestedName || '');
        setGoogleRole(role);
        toast({
          title: 'Google Account Verified!',
          description: 'Confirm your name and recovery question to finish creating your account.',
        });
        return;
      }

      if (result.userProfile) {
        toast({ title: `Welcome back, ${result.userProfile.name}!` });
        router.push(result.userProfile.role === 'landlord' ? '/my-properties' : '/');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleCompleteGoogleName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth || !firestore) return;

    const cleanName = googleName.trim();
    if (cleanName.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Enter Your Name',
        description: 'Please enter your full name (at least 2 characters).',
      });
      return;
    }

    const cleanAnswer = googleSecurityAnswer.trim();
    if (cleanAnswer.length > 0 && cleanAnswer.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Security Answer Too Short',
        description: 'Please enter at least 2 characters for your security answer.',
      });
      return;
    }

    setGoogleLoading(true);
    try {
      const result = await completeGoogleAccountCreation(auth, firestore, {
        name: cleanName,
        role: googleRole,
        ...(cleanAnswer.length >= 2
          ? {
              securityQuestion: googleSecurityQuestion,
              securityAnswer: cleanAnswer,
            }
          : {}),
      });

      if (result.error) {
        toast({
          variant: 'destructive',
          title: 'Could Not Complete Account',
          description: result.error.message || 'Please try again.',
        });
        return;
      }

      if (result.userProfile) {
        setPendingGoogleUser(null);
        toast({
          title: `Welcome to Stay Nest Kolkata, ${result.userProfile.name}!`,
          description: 'Your Google-verified account is ready.',
        });
        router.push(result.userProfile.role === 'landlord' ? '/my-properties' : '/');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleCancelGoogleOnboarding = async () => {
    setPendingGoogleUser(null);
    setGoogleName('');
    setGoogleSecurityAnswer('');
    if (auth) {
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
    }
  };

  const handleSignupFirebaseError = (error: any) => {
    console.error('Account creation error:', error);
    if (error?.code === 'auth/email-already-in-use') {
      setOtpStep(null);
      form.setError('email', {
        type: 'server',
        message: 'This email is already registered. Sign in or use Forgot Password below.',
      });
      toast({
        variant: 'destructive',
        title: 'Email Already Registered',
        description: 'This email already has an account. Sign in or click Forgot Password to reset it.',
      });
    } else if (error?.code === 'auth/weak-password') {
      setOtpStep(null);
      form.setError('password', {
        type: 'server',
        message: 'Password is too weak. Please use at least 6 characters.',
      });
      toast({
        variant: 'destructive',
        title: 'Weak Password',
        description: 'Please choose a password with at least 6 characters.',
      });
    } else if (error?.code === 'auth/invalid-email') {
      setOtpStep(null);
      form.setError('email', {
        type: 'server',
        message: 'Please enter a valid email address.',
      });
    } else {
      toast({
        variant: 'destructive',
        title: 'Sign up failed',
        description: error?.message || 'An unexpected error occurred. Please try again.',
      });
    }
  };

  // Step 1: Request Email-ONLY verification (no phone OTP required!)
  async function requestEmailVerification(values: FormValues) {
    if (!auth || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Services Initializing',
        description: 'Authentication services are loading. Please try again in a moment.',
      });
      return;
    }

    const resolvedQuestion = resolveSecurityQuestion(values);
    setLoading(true);
    form.clearErrors();

    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          email: values.email,
          name: values.name,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.ok) {
        if (data?.field === 'email') {
          form.setError('email', { type: 'server', message: data.error });
        }
        toast({
          variant: 'destructive',
          title: 'Email Check Failed',
          description: data?.error || 'Please check your email address and try again.',
        });
        return;
      }

      const normalizedEmail: string = data.normalizedEmail || values.email.trim().toLowerCase();

      // Mode A: Server SMTP sent a real 6-digit OTP to their email inbox
      if (data.deliveryMethod === 'email_otp' && data.emailOtpSent) {
        setOtpStep({
          pendingValues: values,
          normalizedEmail,
          resolvedSecurityQuestion: resolvedQuestion,
        });
        setEmailOtpInput('');
        toast({
          title: '6-Digit Code Sent to Your Email!',
          description: `Check ${normalizedEmail} (including Spam) for your verification code.`,
        });
        return;
      }

      // Mode B: Server SMTP unavailable — create account and dispatch REAL Firebase verification email!
      const cred = await signUp(auth, firestore, {
        ...values,
        email: normalizedEmail,
        emailVerified: false,
        phoneVerified: false,
        contactVerified: false,
        securityQuestion: resolvedQuestion,
        securityAnswer: values.securityAnswer,
      });

      setEmailLinkStep({
        email: normalizedEmail,
        role: values.role,
        firebaseVerificationSent: Boolean(cred?.firebaseVerificationSent),
      });

      toast({
        title: 'Verification Email Sent!',
        description: `We sent a real verification link to ${normalizedEmail}. Check your inbox to verify your email.`,
      });
    } catch (err: any) {
      handleSignupFirebaseError(err);
    } finally {
      setLoading(false);
    }
  }

  // Step 2A: Verify Email-ONLY 6-digit OTP on server, then create Firebase Auth + Firestore account
  async function handleVerifyEmailOtpAndCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!otpStep || !auth || !firestore) return;

    const cleanEmailOtp = emailOtpInput.trim();
    if (!/^\d{6}$/.test(cleanEmailOtp)) {
      toast({
        variant: 'destructive',
        title: 'Invalid Code',
        description: 'Enter the exact 6-digit code sent to your email.',
      });
      return;
    }

    setLoading(true);
    try {
      const verifyRes = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          email: otpStep.normalizedEmail,
          emailOtp: cleanEmailOtp,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));

      if (!verifyRes.ok || !verifyData?.ok) {
        toast({
          variant: 'destructive',
          title: 'Verification Failed',
          description: verifyData?.error || 'Incorrect verification code. Please try again.',
        });
        return;
      }

      await signUp(auth, firestore, {
        ...otpStep.pendingValues,
        email: otpStep.normalizedEmail,
        emailVerified: true,
        phoneVerified: false,
        contactVerified: true,
        securityQuestion: otpStep.resolvedSecurityQuestion,
        securityAnswer: otpStep.pendingValues.securityAnswer,
      });

      toast({
        title: 'Verified Account Created!',
        description: 'Welcome to Stay Nest Kolkata! Your security question has been saved.',
      });
      router.push(otpStep.pendingValues.role === 'landlord' ? '/my-properties' : '/');
    } catch (error: any) {
      handleSignupFirebaseError(error);
    } finally {
      setLoading(false);
    }
  }

  async function handleResendEmailOtp() {
    if (!otpStep) return;
    setResendingOtp(true);
    try {
      await requestEmailVerification(otpStep.pendingValues);
    } finally {
      setResendingOtp(false);
    }
  }

  // Step 2B handlers: Check Firebase verification link or resend it
  async function handleCheckFirebaseVerification() {
    if (!auth?.currentUser || !emailLinkStep) {
      router.push('/');
      return;
    }
    setCheckingLinkVerify(true);
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) {
        toast({
          title: 'Email Verified!',
          description: 'Welcome to Stay Nest Kolkata! Your account is fully verified.',
        });
        router.push(emailLinkStep.role === 'landlord' ? '/my-properties' : '/');
      } else {
        toast({
          title: 'Not Verified Yet',
          description:
            'Please click the verification link sent to your email inbox (check Spam too), then tap this button again.',
        });
      }
    } catch {
      router.push(emailLinkStep.role === 'landlord' ? '/my-properties' : '/');
    } finally {
      setCheckingLinkVerify(false);
    }
  }

  async function handleResendFirebaseVerification() {
    if (!auth?.currentUser) return;
    setResendingLink(true);
    try {
      await sendEmailVerification(auth.currentUser);
      toast({
        title: 'Verification Email Resent!',
        description: `Check ${auth.currentUser.email} (and Spam folder) for the link.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Please Wait a Moment',
        description:
          err?.code === 'auth/too-many-requests'
            ? 'Verification email was just sent. Please wait a minute before resending.'
            : err?.message || 'Could not resend verification email right now.',
      });
    } finally {
      setResendingLink(false);
    }
  }

  // Screen: Google Onboarding
  if (pendingGoogleUser) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md shadow-xl border-amber-500/40">
          <CardHeader className="text-center pb-4">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <CardTitle className="font-headline text-2xl">Finish Creating Your Account</CardTitle>
            <CardDescription>
              Google verified your email. Confirm your name and optional recovery question to finish.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCompleteGoogleName} className="space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm">
                <p className="text-xs text-muted-foreground">Verified Google Account</p>
                <p className="font-medium text-foreground">{pendingGoogleUser.email}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="google-signup-name">Your Full Name</Label>
                <Input
                  id="google-signup-name"
                  type="text"
                  value={googleName}
                  onChange={(e) => setGoogleName(e.target.value)}
                  placeholder="Enter your full name"
                  maxLength={100}
                  required
                  autoFocus
                />
              </div>

              <div className="space-y-2">
                <Label>I am a...</Label>
                <RadioGroup
                  value={googleRole}
                  onValueChange={(val) => setGoogleRole(val as 'student' | 'landlord')}
                  className="grid grid-cols-2 gap-3"
                >
                  <label className="flex items-center space-x-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="student" id="g-signup-student" />
                    <span className="text-sm font-medium">Student</span>
                  </label>
                  <label className="flex items-center space-x-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="landlord" id="g-signup-landlord" />
                    <span className="text-sm font-medium">Landlord</span>
                  </label>
                </RadioGroup>
              </div>

              <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <Label className="flex items-center gap-1.5 text-xs font-semibold">
                  <ShieldQuestion className="h-3.5 w-3.5 text-primary" />
                  Security Question (Optional — Editable in Profile)
                </Label>
                <Select
                  value={googleSecurityQuestion}
                  onValueChange={setGoogleSecurityQuestion}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a security question" />
                  </SelectTrigger>
                  <SelectContent>
                    {PRESET_SECURITY_QUESTIONS.map((q) => (
                      <SelectItem key={q} value={q}>
                        {q}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="text"
                  value={googleSecurityAnswer}
                  onChange={(e) => setGoogleSecurityAnswer(e.target.value)}
                  placeholder="Your security answer (optional)"
                  maxLength={120}
                />
              </div>

              <Button type="submit" className="w-full" disabled={googleLoading}>
                {googleLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create Account
              </Button>

              <Button
                type="button"
                variant="ghost"
                className="w-full text-xs text-muted-foreground"
                onClick={handleCancelGoogleOnboarding}
                disabled={googleLoading}
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                Back to Sign Up
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Screen 2A: Email-ONLY 6-Digit OTP Entry
  if (otpStep) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md shadow-xl border-amber-500/40">
          <CardHeader className="text-center pb-4">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-500">
              <MailCheck className="h-6 w-6" />
            </div>
            <CardTitle className="font-headline text-2xl">Verify Your Email</CardTitle>
            <CardDescription>
              Enter the 6-digit verification code sent to{' '}
              <strong className="text-foreground">{otpStep.normalizedEmail}</strong>. No mobile OTP
              is required.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleVerifyEmailOtpAndCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email-otp-code">Email 6-Digit Verification Code</Label>
                <Input
                  id="email-otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={emailOtpInput}
                  onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code from your email"
                  className="text-center font-mono text-lg tracking-[0.35em]"
                  required
                  autoFocus
                />
              </div>

              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Verify Email &amp; Create Account
              </Button>

              <div className="flex items-center justify-between pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setOtpStep(null)}
                  disabled={loading}
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Edit Details
                </Button>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={handleResendEmailOtp}
                  disabled={loading || resendingOtp}
                >
                  {resendingOtp ? 'Resending...' : 'Resend Code'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Screen 2B: Real Firebase Verification Email Sent Confirmation
  if (emailLinkStep) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md shadow-xl border-emerald-500/40">
          <CardHeader className="text-center pb-4">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <MailCheck className="h-6 w-6" />
            </div>
            <CardTitle className="font-headline text-2xl">Account Created — Verify Email</CardTitle>
            <CardDescription>
              We sent a real verification email to{' '}
              <strong className="text-foreground">{emailLinkStep.email}</strong>. Open your inbox
              (or Spam folder) and click the link to verify your email.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">
                Your account &amp; security question are saved!
              </p>
              <p>
                Only email verification is needed — no phone OTP is required. You can also update
                your security question anytime in My Account.
              </p>
            </div>

            <Button
              type="button"
              className="w-full"
              onClick={handleCheckFirebaseVerification}
              disabled={checkingLinkVerify}
            >
              {checkingLinkVerify && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              I&apos;ve Verified My Email — Continue
            </Button>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResendFirebaseVerification}
                disabled={resendingLink}
              >
                {resendingLink ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                )}
                Resend Email
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  router.push(emailLinkStep.role === 'landlord' ? '/my-properties' : '/')
                }
              >
                Continue to App
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md animate-in fade-in-0 zoom-in-95 duration-500 shadow-xl">
        <CardHeader className="text-center pb-4">
          <CardTitle className="font-headline text-2xl">Create a Verified Account</CardTitle>
          <CardDescription>
            Sign up fast with Google or verify your email address. No mobile OTP required.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ConnectGmailButton
            onClick={handleGoogleSignIn}
            loading={googleLoading}
            disabled={loading}
            label="Continue with Google"
            className="w-full"
          />

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-card px-2 text-muted-foreground">or sign up with email</span>
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(requestEmailVerification)} className="space-y-4">
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem className="space-y-2">
                    <FormLabel>I am a...</FormLabel>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                        className="grid grid-cols-2 gap-4"
                      >
                        <FormItem className="flex items-center space-x-2">
                          <FormControl>
                            <RadioGroupItem value="student" id="student" />
                          </FormControl>
                          <FormLabel htmlFor="student" className="font-normal cursor-pointer">
                            Student
                          </FormLabel>
                        </FormItem>
                        <FormItem className="flex items-center space-x-2">
                          <FormControl>
                            <RadioGroupItem value="landlord" id="landlord" />
                          </FormControl>
                          <FormLabel htmlFor="landlord" className="font-normal cursor-pointer">
                            Landlord
                          </FormLabel>
                        </FormItem>
                      </RadioGroup>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Full Name</FormLabel>
                    <FormControl>
                      <Input placeholder="Your full name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email Address (Email Verification Only)</FormLabel>
                    <FormControl>
                      <Input placeholder="yourname@gmail.com" type="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phoneNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mobile Number (No OTP Required)</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. 9830123456 (optional)" inputMode="tel" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel>Password</FormLabel>
                      <button
                        type="button"
                        onClick={() => setForgotOpen(true)}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <FormControl>
                        <Input
                          type={showPassword ? 'text' : 'password'}
                          placeholder="At least 6 characters"
                          {...field}
                          className="pr-10"
                        />
                      </FormControl>
                      <button
                        type="button"
                        onClick={() => setShowPassword((show) => !show)}
                        className="absolute inset-y-0 right-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="h-5 w-5" />
                        ) : (
                          <Eye className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Security Question & Answer for future Forgot Password recovery */}
              <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3.5">
                <div className="flex items-center gap-2">
                  <ShieldQuestion className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Password Recovery Security Question
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Used if you ever forget your password. You can change it anytime on your
                      Profile.
                    </p>
                  </div>
                </div>

                <FormField
                  control={form.control}
                  name="securityQuestionPreset"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Security Question</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Choose a security question" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {PRESET_SECURITY_QUESTIONS.map((q) => (
                            <SelectItem key={q} value={q}>
                              {q}
                            </SelectItem>
                          ))}
                          <SelectItem value={CUSTOM_SECURITY_QUESTION_VALUE}>
                            Write my own custom question...
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {selectedPreset === CUSTOM_SECURITY_QUESTION_VALUE && (
                  <FormField
                    control={form.control}
                    name="customSecurityQuestion"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Your Custom Security Question</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="e.g. What was my favorite college hangout spot?"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="securityAnswer"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Security Answer</FormLabel>
                      <div className="relative">
                        <FormControl>
                          <Input
                            type={showSecurityAnswer ? 'text' : 'password'}
                            placeholder="Enter an answer only you know"
                            className="pr-10"
                            {...field}
                          />
                        </FormControl>
                        <button
                          type="button"
                          onClick={() => setShowSecurityAnswer((v) => !v)}
                          className="absolute inset-y-0 right-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
                          aria-label={
                            showSecurityAnswer ? 'Hide security answer' : 'Show security answer'
                          }
                        >
                          {showSecurityAnswer ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="flex items-start gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  OTP verification is only for your email address — no OTP is required for your
                  phone number.
                </span>
              </div>

              <Button type="submit" className="w-full" disabled={loading || googleLoading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Verify Email &amp; Create Account
              </Button>
            </form>
          </Form>

          <div className="flex flex-col items-center gap-2 pt-1 text-center text-sm">
            <button
              type="button"
              onClick={() => setForgotOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Forgot your password? Reset using Security Question
            </button>
            <div>
              Already have an account?{' '}
              <Link href="/login" className="text-primary hover:underline font-medium">
                Sign in
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>

      <ForgotPasswordDialog
        open={forgotOpen}
        onOpenChange={setForgotOpen}
        defaultEmail={typedEmail}
      />
    </div>
  );
}
