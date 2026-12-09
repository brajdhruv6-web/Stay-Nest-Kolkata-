'use server';

import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const RentalInsightsAndTrendsInputSchema = z.object({
  needs: z
    .string()
    .describe('The specific needs and preferences of the student, e.g., proximity to university, specific amenities.'),
  budget: z.string().describe('The budget range for the rental property.'),
});
export type RentalInsightsAndTrendsInput = z.infer<typeof RentalInsightsAndTrendsInputSchema>;

const RentalInsightsAndTrendsOutputSchema = z.object({
  insights: z
    .string()
    .describe(
      "Insights into Kolkata's rental market trends, popular amenities, and suitable areas based on the student's needs and budget."
    ),
});
export type RentalInsightsAndTrendsOutput = z.infer<typeof RentalInsightsAndTrendsOutputSchema>;

export async function getRentalInsightsAndTrends(
  input: RentalInsightsAndTrendsInput
): Promise<RentalInsightsAndTrendsOutput> {
  const parsed = RentalInsightsAndTrendsInputSchema.parse(input);
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
  if (!apiKey) {
    throw new Error('Rental insights service is not configured on the server.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are an AI assistant specializing in providing insights into Kolkata's rental market trends for students.

Based on the student's needs and budget, provide insights into suitable areas, average rental prices, and popular amenities.
Needs: ${parsed.needs}
Budget: ${parsed.budget}

Focus on providing actionable and informative insights that help students make informed decisions about where to live in Kolkata.`,
  });

  return {
    insights: response.text || 'Unable to generate rental insights at the moment. Please try again.',
  };
}
