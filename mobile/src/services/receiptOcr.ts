/**
 * On-device grocery receipt image preprocessing and OCR service.
 *
 * Guarantees:
 * - Zero per-scan AI/OCR API charges — never calls OpenAI, Google Cloud Vision,
 *   AWS Textract, or any cloud OCR endpoint.
 * - Uses Apple Vision (iOS) or bundled ML Kit (Android) via `modules/on-device-ocr`.
 * - Uses `expo-image-manipulator` locally for cropping and 90-degree rotation.
 * - Receipt images are processed transiently in memory/temp cache and NEVER
 *   persisted into app state or cloud storage by default.
 */

import * as ImageManipulator from 'expo-image-manipulator';
import { Platform } from 'react-native';

import {
  isOnDeviceOcrAvailable,
  recognizeTextOnDevice,
  type OcrLine,
} from '../../modules/on-device-ocr';
import { validateReceiptImageQuality } from '@/domain/receiptParser';
import type { ReceiptImageQuality } from '@/domain/types';

export interface ReceiptImageAsset {
  id: string;
  uri: string;
  width?: number;
  height?: number;
  fileSize?: number;
  quality: ReceiptImageQuality;
}

export type ReceiptOcrOutcome =
  | {
      status: 'ok';
      engine: 'apple-vision' | 'android-mlkit';
      text: string;
      lines: OcrLine[];
    }
  | {
      status: 'unavailable';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

export function createReceiptImageAsset(params: {
  id: string;
  uri: string;
  width?: number;
  height?: number;
  fileSize?: number;
}): ReceiptImageAsset {
  return {
    id: params.id,
    uri: params.uri,
    width: params.width,
    height: params.height,
    fileSize: params.fileSize,
    quality: validateReceiptImageQuality({
      width: params.width,
      height: params.height,
      fileSizeBytes: params.fileSize,
    }),
  };
}

/** Rotates a receipt image 90 degrees clockwise locally on-device. */
export async function rotateReceiptImage(
  asset: ReceiptImageAsset,
  degrees: 90 | -90 = 90,
): Promise<ReceiptImageAsset> {
  const result = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ rotate: degrees }],
    { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
  );
  return createReceiptImageAsset({
    id: asset.id,
    uri: result.uri,
    width: result.width,
    height: result.height,
  });
}

/**
 * Trims outer background margins (10% left/right, 5% top/bottom) around a
 * receipt photo so on-device OCR focuses on the printed receipt column.
 */
export async function cropReceiptMargins(
  asset: ReceiptImageAsset,
): Promise<ReceiptImageAsset> {
  const w = asset.width ?? 0;
  const h = asset.height ?? 0;
  if (w < 100 || h < 100) return asset;

  const originX = Math.round(w * 0.1);
  const originY = Math.round(h * 0.05);
  const cropWidth = Math.max(100, Math.round(w * 0.8));
  const cropHeight = Math.max(100, Math.round(h * 0.9));

  const result = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ crop: { originX, originY, width: cropWidth, height: cropHeight } }],
    { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
  );
  return createReceiptImageAsset({
    id: asset.id,
    uri: result.uri,
    width: result.width,
    height: result.height,
  });
}

/**
 * Runs on-device OCR across one or more receipt images (e.g. long multi-part
 * grocery receipts) and stitches their recognized lines in order.
 */
export async function recognizeReceiptImagesOnDevice(
  imageUris: string[],
): Promise<ReceiptOcrOutcome> {
  if (!isOnDeviceOcrAvailable()) {
    return {
      status: 'unavailable',
      message:
        Platform.OS === 'web'
          ? 'On-device native OCR (Apple Vision / Android ML Kit) is available in iOS and Android development builds. Paste receipt text or enter items manually below.'
          : 'On-device OCR requires an iOS or Android development build (not bundled in Expo Go). Paste receipt text or enter items manually below.',
    };
  }

  if (imageUris.length === 0) {
    return { status: 'error', message: 'Add at least one receipt photo first.' };
  }

  try {
    const allLines: OcrLine[] = [];
    const textChunks: string[] = [];
    let engine: 'apple-vision' | 'android-mlkit' =
      Platform.OS === 'android' ? 'android-mlkit' : 'apple-vision';

    for (const uri of imageUris) {
      const res = await recognizeTextOnDevice(uri);
      engine = res.engine;
      if (res.text.trim()) textChunks.push(res.text.trim());
      allLines.push(...res.lines);
    }

    return {
      status: 'ok',
      engine,
      text: textChunks.join('\n'),
      lines: allLines,
    };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'On-device text recognition failed. Try rotating/cropping the photo or enter items manually.',
    };
  }
}
