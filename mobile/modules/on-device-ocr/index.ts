/**
 * Optional local native module for 100% on-device grocery receipt OCR.
 *
 * - iOS development/production build: Apple's native Vision framework
 *   (`VNRecognizeTextRequest` with `.accurate` recognition level).
 * - Android development/production build: Bundled on-device Google ML Kit
 *   Text Recognition (`com.google.mlkit:text-recognition`).
 * - Expo Go and Web: `requireOptionalNativeModule` returns `null`, so callers
 *   gracefully fall back to manual receipt entry or pasted receipt text without
 *   crashing or sending images to any paid/cloud OCR API.
 *
 * Zero per-scan AI/OCR charges. Images never leave the device.
 */

import { Platform } from 'react-native';

export interface OcrLine {
  text: string;
  /** Normalized top-left X coordinate (0..1) when reported by the OS OCR engine. */
  x?: number;
  /** Normalized top-left Y coordinate (0..1, 0 = top of receipt) when available. */
  y?: number;
  /** Normalized bounding box width (0..1). */
  width?: number;
  /** Normalized bounding box height (0..1). */
  height?: number;
  confidence?: number;
}

export interface OnDeviceOcrResult {
  engine: 'apple-vision' | 'android-mlkit';
  text: string;
  lines: OcrLine[];
}

interface OnDeviceOcrNative {
  isAvailable(): boolean;
  recognizeText(imageUri: string): Promise<OnDeviceOcrResult>;
}

let cachedModule: OnDeviceOcrNative | null | undefined;

function loadNativeModule(): OnDeviceOcrNative | null {
  if (cachedModule !== undefined) return cachedModule;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    cachedModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo-modules-core') as {
      requireOptionalNativeModule: <T>(name: string) => T | null;
    };
    cachedModule = requireOptionalNativeModule<OnDeviceOcrNative>('OnDeviceOcr');
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

export function isOnDeviceOcrAvailable(): boolean {
  const mod = loadNativeModule();
  if (!mod) return false;
  try {
    return Boolean(mod.isAvailable());
  } catch {
    return false;
  }
}

export async function recognizeTextOnDevice(imageUri: string): Promise<OnDeviceOcrResult> {
  const mod = loadNativeModule();
  if (!mod) {
    throw new Error('ON_DEVICE_OCR_UNAVAILABLE');
  }
  return mod.recognizeText(imageUri);
}
