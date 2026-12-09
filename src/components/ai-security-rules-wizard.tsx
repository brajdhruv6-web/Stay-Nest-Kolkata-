'use client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ShieldAlert } from 'lucide-react';
import type { FirestorePermissionError } from '@/firebase/errors';

interface AiSecurityRulesWizardProps {
    error: FirestorePermissionError;
    reset: () => void;
}

export default function AiSecurityRulesWizard({ error, reset }: AiSecurityRulesWizardProps) {

    const handleReload = () => {
        window.location.reload();
    };

    return (
        <div className="bg-wizard-gradient min-h-screen w-full py-12 px-4">
            <main className="mx-auto max-w-4xl animate-in fade-in-0 duration-700">
                <Card className="bg-background/80 backdrop-blur-sm shadow-2xl">
                    <CardHeader>
                        <div className="flex items-center gap-3">
                            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
                                <ShieldAlert className="h-6 w-6 text-destructive" />
                            </div>
                            <div>
                                <CardTitle className="font-headline text-2xl">Firestore Security Rule Error</CardTitle>
                                <CardDescription>A permission error was caught by the security wizard.</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <Alert variant="destructive">
                            <AlertTitle>Request Denied</AlertTitle>
                            <AlertDescription>
                                The operation on path <strong>{error.request.path}</strong> was denied by your security rules.
                            </AlertDescription>
                        </Alert>

                        <details>
                            <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                                View raw error context
                            </summary>
                            <div className="mt-2 rounded-md bg-muted p-4 font-code text-sm">
                                <pre className="overflow-x-auto">{JSON.stringify(error.request, null, 2)}</pre>
                            </div>
                        </details>
                        
                        <div className="flex flex-col sm:flex-row gap-2 pt-4 border-t">
                            <Button onClick={handleReload} variant="outline" className="w-full sm:w-auto">
                                Ignore and Reload App
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </main>
        </div>
    );
}
