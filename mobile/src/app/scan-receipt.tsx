import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { inferItemDefaults } from '@/domain/autofill';
import {
  computeReceiptFingerprint,
  findDuplicateManualPurchase,
  isDuplicateReceipt,
  parseReceiptText,
  validateReceiptTotals,
} from '@/domain/receiptParser';
import { normalizeStoreText } from '@/domain/stores';
import type {
  Category,
  ParsedReceiptDiscount,
  ReceiptCurrency,
} from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';
import { alertDialog } from '@/lib/dialogs';
import {
  createReceiptImageAsset,
  cropReceiptMargins,
  recognizeReceiptImagesOnDevice,
  rotateReceiptImage,
  type ReceiptImageAsset,
} from '@/services/receiptOcr';
import { useAppStore } from '@/store/AppContext';

type Phase = 'capture' | 'review' | 'done';

interface EditableReceiptItem {
  id: string;
  rawName: string;
  name: string;
  category: Category;
  quantityText: string;
  priceText: string;
  included: boolean;
  isRefund?: boolean;
  isNonGrocery?: boolean;
  expandedFromAbbrev?: boolean;
}

const MAX_RECEIPT_IMAGES = 6;

let nextLocalId = 1;
const localId = (prefix: string) => `${prefix}-${nextLocalId++}`;

function parseNum(input: string): number | undefined {
  const cleaned = input.replace(/[^0-9.-]/g, '');
  if (!cleaned) return undefined;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export default function ScanReceiptScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, confirmReceiptImport } = useAppStore();

  const [phase, setPhase] = useState<Phase>('capture');
  const [images, setImages] = useState<ReceiptImageAsset[]>([]);
  const [rawText, setRawText] = useState('');
  const [processing, setProcessing] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [redactedCount, setRedactedCount] = useState(0);

  // Editable confirmation state
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('');
  const [transactionDate, setTransactionDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [currency, setCurrency] = useState<ReceiptCurrency>('USD');
  const [items, setItems] = useState<EditableReceiptItem[]>([]);
  const [discounts, setDiscounts] = useState<ParsedReceiptDiscount[]>([]);
  const [subtotalText, setSubtotalText] = useState('');
  const [taxText, setTaxText] = useState('');
  const [totalText, setTotalText] = useState('');
  const [importedCount, setImportedCount] = useState(0);

  const savedStores = useMemo(() => state.savedStores ?? [], [state.savedStores]);

  // ── Capture & preprocessing helpers ─────────────────────────────────

  const captureFromCamera = async () => {
    if (Platform.OS === 'web') {
      await pickFromLibrary();
      return;
    }
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        alertDialog('Camera access needed', 'Enable camera access in Settings or choose a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (res.canceled || res.assets.length === 0) return;
      const a = res.assets[0];
      const next = createReceiptImageAsset({
        id: localId('img'),
        uri: a.uri,
        width: a.width,
        height: a.height,
        fileSize: a.fileSize,
      });
      setImages((prev) => [...prev, next].slice(0, MAX_RECEIPT_IMAGES));
    } catch {
      alertDialog('Camera failed', 'Could not capture receipt photo. Try choosing from library.');
    }
  };

  const pickFromLibrary = async () => {
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          alertDialog('Photo access needed', 'Allow photo library access in Settings.');
          return;
        }
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsMultipleSelection: true,
        selectionLimit: MAX_RECEIPT_IMAGES,
      });
      if (res.canceled || res.assets.length === 0) return;
      const added = res.assets.map((a) =>
        createReceiptImageAsset({
          id: localId('img'),
          uri: a.uri,
          width: a.width,
          height: a.height,
          fileSize: a.fileSize,
        }),
      );
      setImages((prev) => [...prev, ...added].slice(0, MAX_RECEIPT_IMAGES));
    } catch {
      alertDialog('Could not open photos');
    }
  };

  const handleRotate = async (id: string) => {
    const target = images.find((i) => i.id === id);
    if (!target) return;
    try {
      const rotated = await rotateReceiptImage(target, 90);
      setImages((prev) => prev.map((i) => (i.id === id ? rotated : i)));
    } catch {
      alertDialog('Could not rotate image');
    }
  };

  const handleCrop = async (id: string) => {
    const target = images.find((i) => i.id === id);
    if (!target) return;
    try {
      const cropped = await cropReceiptMargins(target);
      setImages((prev) => prev.map((i) => (i.id === id ? cropped : i)));
    } catch {
      alertDialog('Could not crop image');
    }
  };

  const openReviewFromText = (text: string) => {
    const parsed = parseReceiptText(text, {
      learnedAbbreviations: state.receiptAbbrevMap ?? {},
    });

    // Try matching the detected store name against user's saved stores.
    const matchedStore = parsed.storeName
      ? savedStores.find(
          (s) => normalizeStoreText(s.name) === normalizeStoreText(parsed.storeName!),
        )
      : savedStores.find((s) => s.selected);

    setSelectedStoreId(matchedStore?.id ?? null);
    setStoreName(matchedStore?.name ?? parsed.storeName ?? '');
    setTransactionDate(parsed.transactionDate ?? new Date().toISOString().slice(0, 10));
    setCurrency(parsed.currency);
    setDiscounts(parsed.discounts);
    setSubtotalText(parsed.subtotal !== undefined ? parsed.subtotal.toFixed(2) : '');
    setTaxText(parsed.tax !== undefined ? parsed.tax.toFixed(2) : '');
    setTotalText(parsed.total !== undefined ? parsed.total.toFixed(2) : '');
    setRedactedCount(parsed.redactedLineCount);

    setItems(
      parsed.items.map((it) => ({
        id: it.id,
        rawName: it.rawName,
        name: it.name,
        category: it.category,
        quantityText: String(it.quantity ?? 1),
        priceText:
          it.unitPrice !== undefined
            ? it.unitPrice.toFixed(2)
            : it.lineTotal !== undefined
              ? Math.abs(it.lineTotal).toFixed(2)
              : '',
        included: !it.isNonGrocery && !it.isRefund,
        isRefund: it.isRefund,
        isNonGrocery: it.isNonGrocery,
        expandedFromAbbrev: it.expandedFromAbbrev,
      })),
    );

    // Privacy: discard receipt images from memory once text has been extracted.
    setImages([]);
    setPhase('review');
  };

  const handleRunOnDeviceOcr = async () => {
    setProcessing(true);
    setOcrNotice(null);
    const outcome = await recognizeReceiptImagesOnDevice(images.map((i) => i.uri));
    setProcessing(false);

    if (outcome.status === 'ok') {
      setRawText(outcome.text);
      openReviewFromText(outcome.text);
      return;
    }

    setOcrNotice(outcome.message);
  };

  const handleStartManualEntry = () => {
    if (rawText.trim().length > 0) {
      openReviewFromText(rawText);
      return;
    }
    const defaultStore = savedStores.find((s) => s.selected);
    setSelectedStoreId(defaultStore?.id ?? null);
    setStoreName(defaultStore?.name ?? '');
    setTransactionDate(new Date().toISOString().slice(0, 10));
    setCurrency('USD');
    setDiscounts([]);
    setSubtotalText('');
    setTaxText('');
    setTotalText('');
    setRedactedCount(0);
    setItems([
      {
        id: localId('manual'),
        rawName: '',
        name: '',
        category: 'other',
        quantityText: '1',
        priceText: '',
        included: true,
      },
    ]);
    setImages([]);
    setPhase('review');
  };

  // ── Live arithmetic & duplicate checks during confirmation ──────────

  const parsedItemsForChecks = useMemo(
    () =>
      items
        .filter((i) => i.included && i.name.trim().length > 0)
        .map((i) => {
          const qty = Math.max(1, parseNum(i.quantityText) ?? 1);
          const unitPrice = parseNum(i.priceText);
          const lineTotal =
            unitPrice !== undefined ? Math.round(unitPrice * qty * 100) / 100 : undefined;
          return {
            id: i.id,
            rawName: i.rawName || i.name,
            name: i.name.trim(),
            category: i.category,
            quantity: qty,
            unitPrice,
            lineTotal,
            isRefund: i.isRefund,
            isNonGrocery: i.isNonGrocery,
          };
        }),
    [items],
  );

  const liveDiscrepancy = useMemo(
    () =>
      validateReceiptTotals({
        items: parsedItemsForChecks,
        discounts,
        subtotal: parseNum(subtotalText),
        tax: parseNum(taxText),
        total: parseNum(totalText),
      }),
    [parsedItemsForChecks, discounts, subtotalText, taxText, totalText],
  );

  const liveFingerprint = useMemo(
    () =>
      computeReceiptFingerprint({
        storeName,
        transactionDate,
        total: parseNum(totalText),
        items: parsedItemsForChecks,
      }),
    [storeName, transactionDate, totalText, parsedItemsForChecks],
  );

  const duplicateWarning = useMemo(() => {
    if (isDuplicateReceipt(liveFingerprint, state.importedReceiptFingerprints ?? [])) {
      return 'This exact receipt appears to have been imported already.';
    }
    const manualDup = findDuplicateManualPurchase(
      {
        storeName,
        transactionDate,
        total: parseNum(totalText),
        items: parsedItemsForChecks,
      },
      state.purchases,
      state.shoppingTrips ?? [],
    );
    return manualDup.isDuplicate ? manualDup.reason ?? 'A matching purchase already exists.' : null;
  }, [
    liveFingerprint,
    state.importedReceiptFingerprints,
    state.purchases,
    state.shoppingTrips,
    storeName,
    transactionDate,
    totalText,
    parsedItemsForChecks,
  ]);

  const handleConfirmImport = (allowDuplicate = false) => {
    if (parsedItemsForChecks.length === 0) {
      alertDialog('No items selected', 'Add or check at least one grocery item to import.');
      return;
    }

    const res = confirmReceiptImport({
      fingerprint: liveFingerprint,
      storeId: selectedStoreId ?? undefined,
      storeName: storeName.trim() || undefined,
      transactionDate: transactionDate.trim() || undefined,
      totalSpend: parseNum(totalText),
      currency,
      items: parsedItemsForChecks.map((i) => ({
        rawName: i.rawName,
        name: i.name,
        category: i.category,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      allowDuplicate,
    });

    if (!res.imported) {
      alertDialog(
        'Duplicate receipt prevented',
        res.duplicateReason ?? 'These items were already imported.',
      );
      return;
    }

    setImportedCount(res.addedCount);
    setPhase('done');
  };

  const addBlankItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: localId('manual'),
        rawName: '',
        name: '',
        category: 'other',
        quantityText: '1',
        priceText: '',
        included: true,
      },
    ]);
  };

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.background, paddingTop: insets.top + Spacing.two },
      ]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
          hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>Scan Receipt</Text>
          <Text style={[styles.headerSub, { color: theme.textSecondary }]}>
            100% on-device · zero AI API charges
          </Text>
        </View>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        {phase === 'capture' && (
          <>
            {/* Privacy guarantee banner */}
            <View
              style={[
                styles.privacyBanner,
                { backgroundColor: Brand.green100, borderColor: Brand.green300 },
              ]}>
              <Ionicons name="shield-checkmark" size={16} color={Brand.green900} />
              <Text style={styles.privacyText}>
                Private &amp; on-device: receipt images are discarded after scan, and card numbers,
                auth codes, loyalty IDs, and cashier IDs are stripped automatically.
              </Text>
            </View>

            {/* Photo capture & library card */}
            <Card style={styles.card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                1. Capture or select receipt photos
              </Text>
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                Supports multiple photos for long receipts, plus local crop &amp; rotation.
              </Text>
              <View style={styles.rowGap}>
                <Button
                  title="Take photo"
                  icon="camera-outline"
                  compact
                  onPress={captureFromCamera}
                  style={styles.flexBtn}
                />
                <Button
                  title="Photo library"
                  variant="soft"
                  icon="images-outline"
                  compact
                  onPress={pickFromLibrary}
                  style={styles.flexBtn}
                />
              </View>

              {images.length > 0 && (
                <View style={styles.imageList}>
                  {images.map((img, idx) => (
                    <View
                      key={img.id}
                      style={[
                        styles.imageRow,
                        { borderColor: theme.border, backgroundColor: theme.background },
                      ]}>
                      <Image source={{ uri: img.uri }} style={styles.thumb} contentFit="cover" />
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[styles.imageLabel, { color: theme.text }]}>
                          Photo {idx + 1}
                          {img.width && img.height ? ` · ${img.width}×${img.height}` : ''}
                        </Text>
                        {img.quality.warnings.map((w, wi) => (
                          <Text key={wi} style={[styles.warnText, { color: Brand.amber }]}>
                            {w}
                          </Text>
                        ))}
                        <View style={styles.rowGap}>
                          <Button
                            title="Rotate"
                            variant="ghost"
                            icon="refresh-outline"
                            compact
                            onPress={() => handleRotate(img.id)}
                          />
                          <Button
                            title="Crop"
                            variant="ghost"
                            icon="crop-outline"
                            compact
                            onPress={() => handleCrop(img.id)}
                          />
                          <Button
                            title="Remove"
                            variant="ghost"
                            icon="trash-outline"
                            compact
                            onPress={() => setImages((prev) => prev.filter((i) => i.id !== img.id))}
                          />
                        </View>
                      </View>
                    </View>
                  ))}

                  <Button
                    title={processing ? 'Recognizing on device…' : 'Scan receipt on-device'}
                    icon="scan-outline"
                    disabled={processing}
                    onPress={handleRunOnDeviceOcr}
                  />
                  {processing && <ActivityIndicator color={Brand.green700} />}
                </View>
              )}

              {ocrNotice && (
                <View
                  style={[
                    styles.noticeBox,
                    { backgroundColor: theme.backgroundElement, borderColor: theme.border },
                  ]}>
                  <Ionicons name="information-circle-outline" size={16} color={Brand.green900} />
                  <Text style={[styles.noticeText, { color: theme.text }]}>{ocrNotice}</Text>
                </View>
              )}
            </Card>

            {/* Manual entry / paste receipt text fallback */}
            <Card style={styles.card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                2. Paste receipt text or enter manually
              </Text>
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                Works on Web, Expo Go, and offline. Paste receipt lines to parse abbreviations,
                prices, discounts, and totals locally.
              </Text>
              <TextInput
                value={rawText}
                onChangeText={setRawText}
                multiline
                numberOfLines={6}
                placeholder={'TRADER JOE\'S\n12/18/2026\nBNLS CHKN BRST  8.99\nORG EGGS  4.49\nGAL MILK  3.99\nSUBTOTAL  17.47\nTOTAL  17.47'}
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.multilineInput,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />
              <View style={styles.rowGap}>
                <Button
                  title={rawText.trim() ? 'Parse receipt text' : 'Enter receipt manually'}
                  icon="checkmark-circle-outline"
                  compact
                  onPress={handleStartManualEntry}
                  style={styles.flexBtn}
                />
              </View>
            </Card>
          </>
        )}

        {phase === 'review' && (
          <>
            {redactedCount > 0 && (
              <View
                style={[
                  styles.privacyBanner,
                  { backgroundColor: Brand.green100, borderColor: Brand.green300 },
                ]}>
                <Ionicons name="shield-checkmark" size={15} color={Brand.green900} />
                <Text style={styles.privacyText}>
                  Removed {redactedCount} sensitive{' '}
                  {redactedCount === 1 ? 'line' : 'lines'} (payment/loyalty/cashier info) before
                  review.
                </Text>
              </View>
            )}

            {duplicateWarning && (
              <View
                style={[
                  styles.alertBox,
                  { backgroundColor: Brand.amberSoft, borderColor: Brand.amber },
                ]}>
                <Ionicons name="warning-outline" size={18} color={Brand.amber} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.alertTitle, { color: theme.text }]}>
                    Possible duplicate receipt
                  </Text>
                  <Text style={[styles.alertBody, { color: theme.textSecondary }]}>
                    {duplicateWarning}
                  </Text>
                </View>
              </View>
            )}

            {liveDiscrepancy.hasDiscrepancy && liveDiscrepancy.message && (
              <View
                style={[
                  styles.alertBox,
                  { backgroundColor: Brand.amberSoft, borderColor: Brand.amber },
                ]}>
                <Ionicons name="calculator-outline" size={18} color={Brand.amber} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.alertTitle, { color: theme.text }]}>
                    Receipt total discrepancy
                  </Text>
                  <Text style={[styles.alertBody, { color: theme.textSecondary }]}>
                    {liveDiscrepancy.message}
                  </Text>
                </View>
              </View>
            )}

            {/* Store & Date */}
            <Card style={styles.card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Store &amp; Date</Text>
              {savedStores.length > 0 && (
                <View style={styles.chipsWrap}>
                  {savedStores.map((s) => {
                    const active = selectedStoreId === s.id;
                    return (
                      <Pressable
                        key={s.id}
                        accessibilityRole="button"
                        onPress={() => {
                          setSelectedStoreId(active ? null : s.id);
                          setStoreName(active ? '' : s.name);
                        }}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? Brand.green900 : theme.backgroundElement,
                            borderColor: active ? Brand.green900 : theme.border,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.chipText,
                            { color: active ? '#FFFFFF' : theme.text },
                          ]}>
                          {s.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              <TextInput
                value={storeName}
                onChangeText={(t) => {
                  setStoreName(t);
                  setSelectedStoreId(null);
                }}
                placeholder="Grocery store name"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.input,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />
              <TextInput
                value={transactionDate}
                onChangeText={setTransactionDate}
                placeholder="Transaction date (YYYY-MM-DD)"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.input,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />
            </Card>

            {/* Editable Items */}
            <Card style={styles.card}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  Detected Items ({parsedItemsForChecks.length} selected)
                </Text>
                <Button title="Add item" variant="soft" icon="add" compact onPress={addBlankItem} />
              </View>

              {items.map((item) => (
                <View
                  key={item.id}
                  style={[
                    styles.itemRow,
                    {
                      borderColor: theme.border,
                      opacity: item.included ? 1 : 0.55,
                    },
                  ]}>
                  <View style={styles.itemTopRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: item.included }}
                      onPress={() =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, included: !x.included } : x,
                          ),
                        )
                      }
                      hitSlop={8}>
                      <Ionicons
                        name={item.included ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={item.included ? Brand.green700 : theme.textSecondary}
                      />
                    </Pressable>
                    <TextInput
                      value={item.name}
                      onChangeText={(text) => {
                        const inferred = inferItemDefaults(text);
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id
                              ? { ...x, name: text, category: inferred?.category ?? x.category }
                              : x,
                          ),
                        );
                      }}
                      placeholder="Product name"
                      placeholderTextColor={theme.textSecondary}
                      style={[
                        styles.itemNameInput,
                        { color: theme.text, borderColor: theme.border },
                      ]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove item"
                      onPress={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      hitSlop={8}>
                      <Ionicons name="trash-outline" size={18} color={theme.textSecondary} />
                    </Pressable>
                  </View>

                  <View style={styles.itemMetaRow}>
                    <View style={styles.fieldMini}>
                      <Text style={[styles.miniLabel, { color: theme.textSecondary }]}>Qty</Text>
                      <TextInput
                        value={item.quantityText}
                        onChangeText={(t) =>
                          setItems((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, quantityText: t } : x)),
                          )
                        }
                        keyboardType="numeric"
                        style={[styles.miniInput, { color: theme.text, borderColor: theme.border }]}
                      />
                    </View>
                    <View style={styles.fieldMini}>
                      <Text style={[styles.miniLabel, { color: theme.textSecondary }]}>
                        Unit Price
                      </Text>
                      <TextInput
                        value={item.priceText}
                        onChangeText={(t) =>
                          setItems((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, priceText: t } : x)),
                          )
                        }
                        placeholder="—"
                        placeholderTextColor={theme.textSecondary}
                        keyboardType="decimal-pad"
                        style={[styles.miniInput, { color: theme.text, borderColor: theme.border }]}
                      />
                    </View>
                    <View style={styles.badgesRow}>
                      {item.isNonGrocery && <Badge label="Non-grocery" tone="amber" />}
                      {item.isRefund && <Badge label="Refund" tone="amber" />}
                      {item.expandedFromAbbrev && item.rawName && (
                        <Text style={[styles.abbrevHint, { color: theme.textSecondary }]}>
                          OCR: {item.rawName}
                        </Text>
                      )}
                    </View>
                  </View>
                </View>
              ))}
            </Card>

            {/* Totals */}
            <Card style={styles.card}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                Receipt Totals ({currency})
              </Text>
              <View style={styles.totalsGrid}>
                <View style={styles.totalField}>
                  <Text style={[styles.miniLabel, { color: theme.textSecondary }]}>Subtotal</Text>
                  <TextInput
                    value={subtotalText}
                    onChangeText={setSubtotalText}
                    placeholder="—"
                    placeholderTextColor={theme.textSecondary}
                    keyboardType="decimal-pad"
                    style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                  />
                </View>
                <View style={styles.totalField}>
                  <Text style={[styles.miniLabel, { color: theme.textSecondary }]}>Tax</Text>
                  <TextInput
                    value={taxText}
                    onChangeText={setTaxText}
                    placeholder="—"
                    placeholderTextColor={theme.textSecondary}
                    keyboardType="decimal-pad"
                    style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                  />
                </View>
                <View style={styles.totalField}>
                  <Text style={[styles.miniLabel, { color: theme.textSecondary }]}>Total</Text>
                  <TextInput
                    value={totalText}
                    onChangeText={setTotalText}
                    placeholder="—"
                    placeholderTextColor={theme.textSecondary}
                    keyboardType="decimal-pad"
                    style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                  />
                </View>
              </View>
              {discounts.length > 0 && (
                <Text style={[styles.hint, { color: Brand.green700 }]}>
                  Discounts detected: -${discounts.reduce((s, d) => s + d.amount, 0).toFixed(2)}
                </Text>
              )}
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                Computed from selected items: ${liveDiscrepancy.computedTotal.toFixed(2)}
              </Text>
            </Card>

            <View style={styles.rowGap}>
              <Button
                title="Back"
                variant="soft"
                onPress={() => setPhase('capture')}
              />
              <Button
                title={duplicateWarning ? 'Import anyway' : 'Confirm & add to Fridge'}
                icon="checkmark-circle"
                onPress={() => handleConfirmImport(Boolean(duplicateWarning))}
                style={styles.flexBtn}
              />
            </View>
          </>
        )}

        {phase === 'done' && (
          <Card style={[styles.card, { alignItems: 'center', paddingVertical: Spacing.five }]}>
            <Ionicons name="checkmark-circle" size={48} color={Brand.green700} />
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              Imported {importedCount} {importedCount === 1 ? 'item' : 'items'}
            </Text>
            <Text style={[styles.hint, { color: theme.textSecondary, textAlign: 'center' }]}>
              Added to your fridge, updated your shopping list, saved purchase &amp; price history,
              and refreshed store preferences &amp; restocking forecasts.
            </Text>
            <View style={styles.rowGap}>
              <Button
                title="Scan another"
                variant="soft"
                onPress={() => {
                  setRawText('');
                  setItems([]);
                  setPhase('capture');
                }}
              />
              <Button title="Done" onPress={() => router.back()} />
            </View>
          </Card>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  headerSub: { fontSize: 12 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    paddingBottom: 48,
  },
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  privacyText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Brand.green900,
    fontWeight: '500',
  },
  card: { gap: Spacing.two + 2 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  hint: { fontSize: 13, lineHeight: 18 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  flexBtn: { flex: 1 },
  imageList: { gap: Spacing.two, marginTop: Spacing.one },
  imageRow: {
    flexDirection: 'row',
    gap: Spacing.two + 2,
    padding: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumb: { width: 68, height: 92, borderRadius: Radius.sm },
  imageLabel: { fontSize: 13, fontWeight: '700' },
  warnText: { fontSize: 12, lineHeight: 16 },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  multilineInput: {
    minHeight: 118,
    textAlignVertical: 'top',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    padding: Spacing.three,
    fontSize: 13.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  alertTitle: { fontSize: 14, fontWeight: '700' },
  alertBody: { fontSize: 12.5, lineHeight: 17 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
    fontSize: 14,
  },
  itemRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two + 2,
    gap: Spacing.two,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  itemNameInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 14,
    fontWeight: '600',
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
    paddingLeft: 30,
  },
  fieldMini: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  miniLabel: { fontSize: 12, fontWeight: '600' },
  miniInput: {
    width: 68,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 13,
    textAlign: 'center',
  },
  badgesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  abbrevHint: { fontSize: 11.5 },
  totalsGrid: { flexDirection: 'row', gap: Spacing.two },
  totalField: { flex: 1, gap: 4 },
});
