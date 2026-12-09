'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Bot, Loader2, TrendingUp } from 'lucide-react';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { getRentalInsightsAndTrends } from '@/ai/flows/rental-insights-and-trends';
import { useState } from 'react';
import { Separator } from './ui/separator';

const formSchema = z.object({
  budget: z.string().min(3, 'Please enter a valid budget.'),
  needs: z.string().min(10, 'Please describe your needs in more detail.'),
});

type FormValues = z.infer<typeof formSchema>;
type AIResponse = { insights: string } | null;

export function RentalInsightsForm() {
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<AIResponse>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      budget: '',
      needs: '',
    },
  });

  async function onSubmit(values: FormValues) {
    setLoading(true);
    setResponse(null);
    try {
      const result = await getRentalInsightsAndTrends(values);
      setResponse(result);
    } catch (error) {
      console.error('Error fetching AI insights:', error);
      // You could show a toast notification here
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle className="font-headline text-2xl">Find Your Area</CardTitle>
          <CardDescription>
            Fill out the form below to get your personalized recommendations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="budget"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Your Monthly Budget (e.g., "5000-8000 INR")</FormLabel>
                    <FormControl>
                      <Input placeholder="Enter your budget range" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="needs"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Your Needs & Preferences</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="e.g., Near a university, need Wi-Fi and a quiet study area, prefer a single room..."
                        className="min-h-[100px]"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Bot className="mr-2 h-4 w-4" />
                    Get AI Insights
                  </>
                )}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
      
      {loading && (
        <Card className="mt-8 animate-in fade-in-0 duration-500">
            <CardHeader>
                <CardTitle className="flex items-center gap-2 font-headline">
                    <TrendingUp className="h-5 w-5 text-primary" />
                    Generating Insights
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted"></div>
                <div className="h-4 w-full animate-pulse rounded bg-muted"></div>
                <div className="h-4 w-5/6 animate-pulse rounded bg-muted"></div>
            </CardContent>
        </Card>
      )}

      {response && (
        <Card className="mt-8 animate-in fade-in-0 duration-500">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 font-headline">
              <TrendingUp className="h-5 w-5 text-primary" />
              Here are your personalized rental insights:
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="prose prose-sm max-w-none dark:prose-invert">
                <p>{response.insights}</p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
