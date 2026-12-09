'use client';
import { useEffect } from 'react';
import { FirestorePermissionError } from '@/firebase/errors';
import AiSecurityRulesWizard from '@/components/ai-security-rules-wizard';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // This could be used to log errors to an external service
    console.error("Global Error Boundary Caught:", error);
  }, [error]);

  // Check if the error is our specific Firestore permission error
  if (error instanceof FirestorePermissionError) {
    return (
        <html>
            <body>
                <AiSecurityRulesWizard error={error} reset={reset} />
            </body>
        </html>
    );
  }

  // Fallback for all other errors
  return (
    <html>
      <body>
        <div style={{
            fontFamily: 'sans-serif',
            height: '100vh',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center'
        }}>
          <h2>Something went wrong!</h2>
          <p>{error.message}</p>
          <button
            onClick={() => reset()}
            style={{
                marginTop: '20px',
                padding: '10px 20px',
                fontSize: '16px',
                cursor: 'pointer'
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
