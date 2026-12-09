
import { Shield } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function PrivacyPolicyPage() {
  return (
    <div className="container mx-auto max-w-3xl py-12 animate-in fade-in-0 duration-500">
      <Card>
        <CardHeader className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary border-2 border-primary/20">
                <Shield className="h-8 w-8" />
            </div>
            <CardTitle className="font-headline text-3xl mt-4">Privacy Policy</CardTitle>
            <p className="text-muted-foreground">Last updated: August 1, 2024</p>
        </CardHeader>
        <CardContent className="prose prose-sm dark:prose-invert max-w-none">
          <p>
            Welcome to Stay Nest Kolkata. We are committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our application.
          </p>

          <h2>1. Information We Collect</h2>
          <p>
            We may collect information about you in a variety of ways. The information we may collect on the Service includes:
          </p>
          <ul>
            <li>
              <strong>Personal Data:</strong> Personally identifiable information, such as your name, email address, and telephone number, and demographic information, such as your age, gender, and hometown, that you voluntarily give to us when you register with the application.
            </li>
            <li>
              <strong>Derivative Data:</strong> Information our servers automatically collect when you access the application, such as your IP address, your browser type, your operating system, your access times, and the pages you have viewed directly before and after accessing the application.
            </li>
            <li>
              <strong>Financial Data:</strong> We do not collect or store any financial information. All payment transactions are handled through secure third-party payment processors.
            </li>
             <li>
              <strong>Firebase Data:</strong> As part of our service, we use Firebase for authentication and database management. This may include your user UID, login timestamps, and data you store within the app (e.g., wishlists, properties).
            </li>
          </ul>

          <h2>2. Use of Your Information</h2>
          <p>
            Having accurate information about you permits us to provide you with a smooth, efficient, and customized experience. Specifically, we may use information collected about you via the application to:
          </p>
          <ul>
            <li>Create and manage your account.</li>
            <li>Email you regarding your account or order.</li>
            <li>Enable user-to-user communications (e.g., connecting students with landlords).</li>
            <li>Monitor and analyze usage and trends to improve your experience with the application.</li>
            <li>Notify you of updates to the application.</li>
            <li>Process payments and refunds (via third-party processors).</li>
            <li>Prevent fraudulent transactions, monitor against theft, and protect against criminal activity.</li>
          </ul>

          <h2>3. Disclosure of Your Information</h2>
          <p>
            We do not sell, trade, or otherwise transfer to outside parties your Personally Identifiable Information. This does not include trusted third parties who assist us in operating our application, conducting our business, or servicing you, so long as those parties agree to keep this information confidential. The main ways your information might be shared are:
          </p>
          <ul>
              <li><strong>When connecting with Landlords:</strong> If you choose to contact a landlord, we will share your necessary contact information with them to facilitate communication.</li>
              <li><strong>By Law or to Protect Rights:</strong> If we believe the release of information about you is necessary to respond to legal process, to investigate or remedy potential violations of our policies, or to protect the rights, property, and safety of others, we may share your information as permitted or required by any applicable law, rule, or regulation.</li>
          </ul>

          <h2>4. Security of Your Information</h2>
          <p>
            We use administrative, technical, and physical security measures to help protect your personal information. While we have taken reasonable steps to secure the personal information you provide to us, please be aware that despite our efforts, no security measures are perfect or impenetrable, and no method of data transmission can be guaranteed against any interception or other type of misuse.
          </p>

          <h2>5. Your Rights</h2>
          <p>
            You have the right to access, update, or delete the information we have on you. If you wish to exercise these rights, you can manage your account details in the "My Account" section or contact us directly.
          </p>

          <h2>6. Changes to This Privacy Policy</h2>
          <p>
            We may update this Privacy Policy from time to time. We will notify you of any changes by posting the new Privacy Policy on this page. You are advised to review this Privacy Policy periodically for any changes.
          </p>

          <h2>7. Contact Us</h2>
          <p>
            If you have any questions about this Privacy Policy, please contact us at: <a href="mailto:privacy@staynestkolkata.app">privacy@staynestkolkata.app</a>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
