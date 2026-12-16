/**
 * One-time user consent for sending photos to the AI backend. Stored in
 * AsyncStorage; mock mode never uploads so consent is skipped there.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';

const KEY = 'fridgecheck/ai-consent/v1';

let cached: boolean | null = null;

export async function hasAiConsent(): Promise<boolean> {
  if (cached !== null) return cached;
  try {
    cached = (await AsyncStorage.getItem(KEY)) === 'yes';
  } catch {
    cached = false;
  }
  return cached;
}

async function setAiConsent(value: boolean) {
  cached = value;
  try {
    await AsyncStorage.setItem(KEY, value ? 'yes' : 'no');
  } catch {
    // non-fatal — we just ask again next session
  }
}

/**
 * Resolves true when the user has agreed to send photos to the backend for
 * recognition; asks once and remembers the answer.
 */
export async function ensureAiConsent(): Promise<boolean> {
  if (await hasAiConsent()) return true;
  return new Promise((resolve) => {
    Alert.alert(
      'Send photos for AI recognition?',
      'Your photos are sent to the Fridge Check backend, which uses OpenAI vision to identify items. Images are not stored.',
      [
        {
          text: 'Not now',
          style: 'cancel',
          onPress: () => resolve(false),
        },
        {
          text: 'Agree & continue',
          onPress: () => {
            void setAiConsent(true).then(() => resolve(true));
          },
        },
      ],
    );
  });
}
