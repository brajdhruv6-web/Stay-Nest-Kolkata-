'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useToast } from '@/hooks/use-toast';
import {
  signInWithEmailPassword,
  signInWithDeveloperKey,
  signInWithGoogle,
  completeGoogleAccountCreation,
  signOut,
  type PendingGoogleUser,
} from '@/lib/firebase/auth';
import {
  PRESET_SECURITY_QUESTIONS,
  validateLoginEmail,
} from '@/lib/security-questions';
import { ConnectGmailButton } from '@/components/connect-gmail-button';
import { ForgotPasswordDialog } from '@/components/forgot-password-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Loader2,
  Eye,
  EyeOff,
  CheckCircle2,
  ShieldCheck,
  ArrowLeft,
  ShieldQuestion,
} from 'lucide-react';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const emailPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .superRefine((val, ctx) => {
      const check = validateLoginEmail(val);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: check.error || 'Please enter a valid email address.',
        });
      }
    }),
  password: z.string().min(1, 'Password is required.'),
});
type EmailPasswordValues = z.infer<typeof emailPasswordSchema>;

const developerSchema = z.object({
  securityKey: z.string().min(1, 'Security key is required.'),
});
type DeveloperValues = z.infer<typeof developerSchema>;

export default function LoginPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('student');
  const [showPassword, setShowPassword] = useState(false);
  const [showSecurityKey, setShowSecurityKey] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const auth = useAuth();
  const firestore = useFirestore();
  const { user, loading: userLoading } = useUser();

  const devClickCountRef = useRef(0);
  const [showDevTab, setShowDevTab] = useState(false);

  // Google first-time onboarding state
  const [pendingGoogleUser, setPendingGoogleUser] = useState<PendingGoogleUser | null>(null);
  const [googleName, setGoogleName] = useState('');
  const [googleRole, setGoogleRole] = useState<'student' | 'landlord'>('student');
  const [googleSecurityQuestion, setGoogleSecurityQuestion] = useState<string>(
    PRESET_SECURITY_QUESTIONS[0]
  );
  const [googleSecurityAnswer, setGoogleSecurityAnswer] = useState('');

  useEffect(() => {
    if (!userLoading && user && !pendingGoogleUser) {
      if (user.profile?.role === 'student') {
        router.push('/');
      } else if (user.profile?.role === 'landlord') {
        router.push('/my-properties');
      } else if (user.profile?.role === 'developer') {
        router.push('/admin');
      }
    }
  }, [user, userLoading, router, pendingGoogleUser]);

  const handleTitleClick = () => {
    devClickCountRef.current += 1;
    if (devClickCountRef.current >= 7) {
      if (!showDevTab) {
        setShowDevTab(true);
        toast({
          title: 'Developer Mode Unlocked',
          description: 'Enter your developer security key to sign in.',
        });
      }
      setActiveTab('developer');
    }
  };

  const emailPasswordForm = useForm<EmailPasswordValues>({
    resolver: zodResolver(emailPasswordSchema),
    defaultValues: { email: '', password: '' },
  });

  const typedLoginEmail = emailPasswordForm.watch('email');

  const developerForm = useForm<DeveloperValues>({
    resolver: zodResolver(developerSchema),
    defaultValues: { securityKey: '' },
  });

  const handleFirebaseAuthError = (error: any) => {
    console.error('Firebase auth error:', error);
    let description = error.message || 'An unexpected error occurred.';

    if (
      error.code === 'auth/invalid-credential' ||
      error.code === 'auth/user-not-found' ||
      error.code === 'auth/wrong-password'
    ) {
      description = 'Incorrect email or password. Use "Forgot Password?" if you need to reset it.';
    } else if (error.code === 'auth/too-many-requests') {
      description = 'Too many failed attempts. Wait a few minutes or click "Forgot Password?".';
    }

    toast({
      variant: 'destructive',
      title: 'Sign in failed',
      description,
    });
  };

  async function onEmailPasswordSubmit(values: EmailPasswordValues) {
    setLoading(true);
    try {
      if (!auth || !firestore) {
        handleFirebaseAuthError({ message: 'Firebase services not ready.' });
        return;
      }

      const result = await signInWithEmailPassword(auth, firestore, values.email, values.password);

      if (result.error) {
        handleFirebaseAuthError(result.error);
      } else if (result.userProfile) {
        toast({ title: 'Signed in successfully!' });

        if (result.userProfile.role === 'landlord') {
          router.push('/my-properties');
        } else if (result.userProfile.role === 'developer') {
          router.push('/admin');
        } else {
          router.push('/');
        }
      }
    } catch (error: any) {
      handleFirebaseAuthError(error);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (!auth || !firestore) {
      handleFirebaseAuthError({ message: 'Firebase services are not ready yet.' });
      return;
    }

    const chosenRole: 'student' | 'landlord' =
      activeTab === 'landlord' ? 'landlord' : 'student';

    setGoogleLoading(true);
    try {
      const result = await signInWithGoogle(auth, chosenRole, firestore);
      if (result.error) {
        if (result.error.code !== 'auth/popup-closed-by-user') {
          handleFirebaseAuthError(result.error);
        }
        return;
      }

      if (result.needsNameCompletion && result.pendingGoogleUser) {
        setPendingGoogleUser(result.pendingGoogleUser);
        setGoogleName(result.pendingGoogleUser.suggestedName || '');
        setGoogleRole(chosenRole);
        toast({
          title: 'Google Account Verified!',
          description: 'Just enter your name below to finish creating your account.',
        });
        return;
      }

      if (result.userProfile) {
        toast({ title: `Welcome back, ${result.userProfile.name}!` });
        if (result.userProfile.role === 'landlord') {
          router.push('/my-properties');
        } else if (result.userProfile.role === 'developer') {
          router.push('/admin');
        } else {
          router.push('/');
        }
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleCompleteGoogleName(e: React.FormEvent) {
    e.preventDefault();
    if (!auth || !firestore) return;

    const cleanName = googleName.trim();
    if (cleanName.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Enter Your Name',
        description: 'Please enter your full name (at least 2 characters) to create your account.',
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
        handleFirebaseAuthError(result.error);
        return;
      }

      if (result.userProfile) {
        setPendingGoogleUser(null);
        toast({
          title: `Welcome to Stay Nest Kolkata, ${result.userProfile.name}!`,
          description: 'Your verified Google account has been created.',
        });
        router.push(result.userProfile.role === 'landlord' ? '/my-properties' : '/');
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleCancelGoogleOnboarding() {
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
  }

  async function onDeveloperSubmit(values: DeveloperValues) {
    setLoading(true);
    try {
      if (!auth || !firestore) throw new Error('Firebase services not ready.');

      await signInWithDeveloperKey(auth, firestore, values.securityKey);

      toast({ title: 'Developer sign-in successful!' });
      router.push('/admin');
    } catch (error: any) {
      console.error('Developer sign-in failed:', error);
      toast({
        variant: 'destructive',
        title: 'Developer Sign-in Failed',
        description: error.message || 'An unexpected error occurred. Check the key.',
      });
    } finally {
      setLoading(false);
    }
  }

  const emailPasswordFormContent = (
    <div className="space-y-4">
      <ConnectGmailButton
        onClick={handleGoogleLogin}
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
          <span className="bg-card px-2 text-muted-foreground">or sign in with verified email</span>
        </div>
      </div>

      <Form {...emailPasswordForm}>
        <form onSubmit={emailPasswordForm.handleSubmit(onEmailPasswordSubmit)} className="space-y-4">
          <FormField
            control={emailPasswordForm.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email Address</FormLabel>
                <FormControl>
                  <Input placeholder="yourname@gmail.com" type="email" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={emailPasswordForm.control}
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
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <Button type="submit" className="w-full" disabled={loading || googleLoading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Sign In
          </Button>
        </form>
      </Form>
    </div>
  );

  const developerFormContent = (
    <Form {...developerForm}>
      <form onSubmit={developerForm.handleSubmit(onDeveloperSubmit)} className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Enter the universal security key to access the developer dashboard.
        </p>
        <FormField
          control={developerForm.control}
          name="securityKey"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Security Key</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input
                    type={showSecurityKey ? 'text' : 'password'}
                    {...field}
                    className="pr-10"
                  />
                </FormControl>
                <button
                  type="button"
                  onClick={() => setShowSecurityKey((show) => !show)}
                  className="absolute inset-y-0 right-0 flex items-center justify-center w-10 text-muted-foreground hover:text-foreground"
                  aria-label={showSecurityKey ? 'Hide security key' : 'Show security key'}
                >
                  {showSecurityKey ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Sign In as Developer
        </Button>
      </form>
    </Form>
  );

  if (userLoading || (user && !pendingGoogleUser)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  // Name-only account creation step for new Google users
  if (pendingGoogleUser) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
        <Card className="w-full max-w-md shadow-xl border-amber-500/40">
          <CardHeader className="text-center pb-4">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <CardTitle className="font-headline text-2xl">Complete Your Account</CardTitle>
            <CardDescription>
              Google verified your real email. Just confirm your name to create your account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCompleteGoogleName} className="space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm">
                <p className="text-xs text-muted-foreground">Verified Google Account</p>
                <p className="font-medium text-foreground">{pendingGoogleUser.email}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="google-full-name">Your Full Name</Label>
                <Input
                  id="google-full-name"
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
                <Label>Account Type</Label>
                <RadioGroup
                  value={googleRole}
                  onValueChange={(val) => setGoogleRole(val as 'student' | 'landlord')}
                  className="grid grid-cols-2 gap-3"
                >
                  <label className="flex items-center space-x-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="student" id="g-login-student" />
                    <span className="text-sm font-medium">Student</span>
                  </label>
                  <label className="flex items-center space-x-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="landlord" id="g-login-landlord" />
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
                Use a different account
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md animate-in fade-in-0 zoom-in-95 duration-500 shadow-xl relative overflow-hidden">
        <Tabs value={activeTab} className="w-full" onValueChange={setActiveTab}>
          <CardHeader className="text-center pb-4">
            <CardTitle className="font-headline text-2xl">
              <button
                type="button"
                onClick={handleTitleClick}
                className="inline-block select-none touch-manipulation cursor-pointer bg-transparent border-0 p-0 font-inherit text-inherit focus:outline-none"
              >
                Welcome Back
              </button>
            </CardTitle>
            <CardDescription>
              Sign in with Google or your verified Stay Nest Kolkata account.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TabsList className={cn('grid w-full', showDevTab ? 'grid-cols-3' : 'grid-cols-2')}>
              <TabsTrigger value="student">Student</TabsTrigger>
              <TabsTrigger value="landlord">Landlord</TabsTrigger>
              {showDevTab && <TabsTrigger value="developer">Developer</TabsTrigger>}
            </TabsList>

            <TabsContent value="student" className="pt-4">
              {emailPasswordFormContent}
            </TabsContent>

            <TabsContent value="landlord" className="pt-4">
              {emailPasswordFormContent}
            </TabsContent>

            {showDevTab && (
              <TabsContent value="developer" className="pt-4">
                {developerFormContent}
              </TabsContent>
            )}

            <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>Secure email &amp; security question recovery enabled</span>
            </div>

            <div className="mt-3 text-center text-sm">
              Don&apos;t have an account?{' '}
              <Link href="/signup" className="text-primary hover:underline font-medium">
                Sign up
              </Link>
            </div>
          </CardContent>
        </Tabs>
      </Card>

      <ForgotPasswordDialog
        open={forgotOpen}
        onOpenChange={setForgotOpen}
        defaultEmail={typedLoginEmail}
      />
    </div>
  );
}
