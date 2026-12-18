/**
 * Recognition service seam.
 *
 * The UI only talks to `recognizer`. `HttpRecognizer` POSTs images to the
 * FastAPI backend (`lib/api.ts`); `MockRecognizer` is the clearly-labeled
 * development mode — enable it with `EXPO_PUBLIC_MOCK_AI=1` when no backend
 * (or no OpenAI key) is available.
 */

import { mockScan } from '@/domain/scan';
import type { DetectedItem, MealIngredient } from '@/domain/types';
import { scanFridge, scanRecipe } from '@/lib/api';
import type { ScannedRecipe } from '@/lib/recognition-map';
import { isGuestSession } from '@/store/AuthContext';

export interface Recognizer {
  /** True when results are simulated rather than model output. */
  readonly simulated: boolean;
  detect(imageUris: string[]): Promise<DetectedItem[]>;
  detectRecipe(imageUris: string[]): Promise<ScannedRecipe>;
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class HttpRecognizer implements Recognizer {
  readonly simulated = false;
  detect(imageUris: string[]) {
    return scanFridge(imageUris);
  }
  detectRecipe(imageUris: string[]) {
    return scanRecipe(imageUris);
  }
}

class MockRecognizer implements Recognizer {
  readonly simulated = true;
  private calls = 0;

  async detect(_imageUris: string[]): Promise<DetectedItem[]> {
    await delay(1400);
    return mockScan(this.calls++);
  }

  async detectRecipe(_imageUris: string[]): Promise<ScannedRecipe> {
    await delay(1200);
    const ingredients: MealIngredient[] = [
      { name: 'Penne Pasta', category: 'pantry', quantity: 1, unit: 'pack' },
      { name: 'Crushed Tomatoes', category: 'pantry', quantity: 2, unit: 'can' },
      { name: 'Heavy Cream', category: 'dairy', quantity: 1, unit: 'bottle' },
      { name: 'Parmesan', category: 'dairy', quantity: 1, unit: 'pack' },
      { name: 'Garlic', category: 'produce', quantity: 3, unit: 'count' },
      { name: 'Fresh Basil', category: 'produce', quantity: 1, unit: 'bunch' },
    ];
    return {
      meal: {
        id: 'meal-scanned-mock',
        name: 'Creamy Tomato Pasta',
        servings: 4,
        prepMinutes: 0,
        ingredients,
      },
      inferredFields: ['some ingredient amounts'],
      instructions: [
        'Boil pasta until al dente.',
        'Simmer tomatoes with garlic; stir in cream.',
        'Toss pasta in sauce and finish with parmesan and basil.',
      ],
    };
  }
}

const mockRecognizer = new MockRecognizer();
const httpRecognizer = new HttpRecognizer();

const isSimulated = (): boolean =>
  isGuestSession() || Boolean(__DEV__ && process.env.EXPO_PUBLIC_MOCK_AI);

// Signed-in production builds always call the real backend (and api.ts
// enforces an https URL there). Guest demo mode and dev EXPO_PUBLIC_MOCK_AI
// route through MockRecognizer so visitors can try scanning without an account.
export const recognizer: Recognizer = {
  get simulated() {
    return isSimulated();
  },
  detect(imageUris: string[]) {
    return isSimulated()
      ? mockRecognizer.detect(imageUris)
      : httpRecognizer.detect(imageUris);
  },
  detectRecipe(imageUris: string[]) {
    return isSimulated()
      ? mockRecognizer.detectRecipe(imageUris)
      : httpRecognizer.detectRecipe(imageUris);
  },
};
