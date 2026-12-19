import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CategoryIcon } from '@/components/category-icon';
import { Screen } from '@/components/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { recognizer } from '@/services/recognition';
import { ensureAiConsent } from '@/lib/consent';
import { alertDialog } from '@/lib/dialogs';
import type { DetectedItem, ScanRecord } from '@/domain/types';
import { Brand, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/store/AppContext';

type Phase = 'camera' | 'preview' | 'analyzing' | 'review' | 'done' | 'error';
type EditableDetection = DetectedItem & { included: boolean };

const MAX_IMAGES = 6;

function formatScanDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function ScanScreen() {
  const theme = useTheme();
  const { state, confirmDetections } = useAppStore();

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [phase, setPhase] = useState<Phase>('camera');
  const [images, setImages] = useState<string[]>([]);
  const [pendingPhoto, setPendingPhoto] = useState<string | null>(null);
  const [detections, setDetections] = useState<EditableDetection[]>([]);
  const [source, setSource] = useState<ScanRecord['source']>('camera');
  const [addedCount, setAddedCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  // Scanline animation for the analyzing phase.
  const [scanY] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (phase !== 'analyzing') return;
    const loop = Animated.loop(
      Animated.timing(scanY, {
        toValue: 220,
        duration: 1300,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      scanY.setValue(0);
    };
  }, [phase, scanY]);

  const capture = async () => {
    if (!cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.7 });
      if (photo?.uri) {
        setPendingPhoto(photo.uri);
        setPhase('preview');
      }
    } catch {
      alertDialog('Capture failed', 'Could not take a photo — try again.');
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
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        allowsMultipleSelection: true,
        selectionLimit: MAX_IMAGES,
      });
      if (result.canceled || result.assets.length === 0) return;
      setSource('library');
      setImages((prev) =>
        [...prev, ...result.assets.map((a) => a.uri)].slice(0, MAX_IMAGES),
      );
    } catch {
      alertDialog('Could not open photos');
    }
  };

  const keepPhoto = () => {
    if (!pendingPhoto) return;
    setSource('camera');
    setImages((prev) => [...prev, pendingPhoto].slice(0, MAX_IMAGES));
    setPendingPhoto(null);
    setPhase('camera');
  };

  const analyzeImages = async (uris: string[]) => {
    if (uris.length === 0) return;
    if (!recognizer.simulated) {
      const consent = await ensureAiConsent();
      if (!consent) return;
    }
    setPhase('analyzing');
    try {
      const found = await recognizer.detect(uris);
      setDetections(found.map((d) => ({ ...d, included: true })));
      setPhase('review');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Recognition failed — try again.');
      setPhase('error');
    }
  };

  const analyze = () => analyzeImages(images);

  const runSampleScan = () => {
    setSource('library');
    void analyzeImages(['demo://sample-fridge']);
  };

  const confirm = () => {
    const chosen = detections.filter((d) => d.included);
    if (chosen.length === 0) return;
    confirmDetections(source, chosen, images[0]);
    setAddedCount(chosen.length);
    setPhase('done');
  };

  const reset = () => {
    setPhase('camera');
    setImages([]);
    setPendingPhoto(null);
    setDetections([]);
  };

  const included = detections.filter((d) => d.included).length;

  return (
    <Screen
      header={
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.text }]}>Scan</Text>
              <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                Point the camera at your shelves — or scan a grocery receipt on-device.
              </Text>
            </View>
            <Button
              title="Scan Receipt"
              variant="soft"
              icon="receipt-outline"
              compact
              onPress={() => router.push('/scan-receipt')}
            />
          </View>
        </View>
      }>
      {phase === 'camera' && (
        <Card style={styles.cameraCard}>
          <View style={styles.viewfinder}>
            {Platform.OS === 'web' ? (
              <View style={styles.noCamera}>
                <Ionicons name="cloud-upload-outline" size={44} color={Brand.green300} />
                <Text style={styles.noCameraText}>
                  Upload fridge photos from your device
                </Text>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button
                    title="Choose photos"
                    variant="soft"
                    icon="images-outline"
                    compact
                    onPress={pickFromLibrary}
                  />
                  {recognizer.simulated && (
                    <Button
                      title="Try sample scan"
                      variant="primary"
                      icon="sparkles"
                      compact
                      onPress={runSampleScan}
                    />
                  )}
                </View>
              </View>
            ) : permission?.granted ? (
              <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
            ) : (
              <View style={styles.noCamera}>
                <Ionicons name="camera-outline" size={40} color={Brand.green300} />
                <Text style={styles.noCameraText}>
                  {permission && !permission.granted
                    ? 'Camera access is off'
                    : 'Camera preview'}
                </Text>
                {permission && !permission.granted && (
                  <Button title="Enable camera" variant="soft" compact onPress={requestPermission} />
                )}
              </View>
            )}
            <View style={styles.corners} pointerEvents="none" />
          </View>

          {images.length > 0 && (
            <View style={styles.thumbStrip}>
              {images.map((uri, i) => (
                <View key={`${uri}-${i}`} style={styles.thumbWrap}>
                  <Image source={{ uri }} style={styles.thumb} contentFit="cover" />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    onPress={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                    style={styles.thumbRemove}
                    hitSlop={6}>
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose from library"
              onPress={pickFromLibrary}
              style={styles.sideBtn}>
              <Ionicons name="images-outline" size={22} color={Brand.green900} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              onPress={capture}
              disabled={!permission?.granted}
              style={[styles.shutter, !permission?.granted && { opacity: 0.4 }]}>
              <View style={styles.shutterInner} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Analyze photos"
              onPress={analyze}
              disabled={images.length === 0}
              style={[styles.sideBtn, images.length === 0 && { opacity: 0.4 }]}>
              <Ionicons name="sparkles" size={22} color={Brand.green900} />
            </Pressable>
          </View>
          <Text style={[styles.hint, { color: theme.textSecondary }]}>
            {images.length > 0
              ? `${images.length} photo${images.length > 1 ? 's' : ''} ready — tap ✦ to analyze`
              : 'Take a photo or pick several from your library'}
          </Text>
        </Card>
      )}

      {phase === 'preview' && pendingPhoto && (
        <Card style={styles.cameraCard}>
          <Image source={{ uri: pendingPhoto }} style={styles.previewImage} contentFit="cover" />
          <View style={styles.previewActions}>
            <Button
              title="Retake"
              variant="outline"
              icon="camera-reverse-outline"
              onPress={() => {
                setPendingPhoto(null);
                setPhase('camera');
              }}
              style={styles.previewBtn}
            />
            <Button
              title="Keep photo"
              icon="checkmark"
              onPress={keepPhoto}
              style={styles.previewBtn}
            />
          </View>
        </Card>
      )}

      {phase === 'analyzing' && (
        <Card style={styles.cameraCard}>
          <View style={styles.analyzeFrame}>
            <Image source={{ uri: images[0] }} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={styles.analyzeShade} />
            <Animated.View
              style={[styles.scanline, { transform: [{ translateY: scanY }] }]}
            />
          </View>
          <Text style={[styles.analyzingTitle, { color: theme.text }]}>
            {recognizer.simulated ? 'Analyzing…' : 'Uploading & analyzing…'}
          </Text>
          <Text style={[styles.hint, { color: theme.textSecondary }]}>
            {recognizer.simulated
              ? 'Simulated recognition — results are demo data for now.'
              : `Sending ${images.length} photo${images.length > 1 ? 's' : ''} to the recognition service.`}
          </Text>
        </Card>
      )}

      {phase === 'error' && (
        <Card style={styles.doneCard}>
          <View style={[styles.doneIcon, { backgroundColor: Brand.red }]}>
            <Ionicons name="cloud-offline-outline" size={34} color="#FFFFFF" />
          </View>
          <Text style={[styles.analyzingTitle, { color: theme.text }]}>
            Couldn&apos;t analyze
          </Text>
          <Text style={[styles.hint, { color: theme.textSecondary }]}>{errorMessage}</Text>
          <View style={styles.reviewActions}>
            <Button title="Cancel" variant="ghost" compact onPress={reset} />
            <Button title="Retry" icon="refresh" compact onPress={analyze} />
          </View>
        </Card>
      )}

      {phase === 'review' && (
        <Card style={styles.review}>
          {images[0] && (
            <Image source={{ uri: images[0] }} style={styles.reviewImage} contentFit="cover" />
          )}
          <View style={styles.reviewHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              Review detected items
            </Text>
            <Badge label={`${included} selected`} tone="green" />
          </View>
          <View style={styles.simulatedBanner}>
            <Ionicons name="information-circle-outline" size={15} color={Brand.amber} />
            <Text style={styles.simulatedText}>
              {recognizer.simulated
                ? 'Simulated results — recognition is mocked in this build.'
                : 'AI results — review and adjust before saving.'}
            </Text>
          </View>
          {detections.map((d, i) => (
            <View
              key={`${d.name}-${i}`}
              style={[styles.detectionRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: d.included }}
                onPress={() =>
                  setDetections((prev) =>
                    prev.map((x, j) => (j === i ? { ...x, included: !x.included } : x)),
                  )
                }
                style={[styles.check, d.included && styles.checkActive]}>
                {d.included && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
              </Pressable>
              <CategoryIcon category={d.category} size={34} />
              <View style={styles.detectionText}>
                <Text style={[styles.itemName, { color: theme.text }]}>{d.name}</Text>
                <View style={styles.qtyLine}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Decrease ${d.name}`}
                    onPress={() =>
                      setDetections((prev) =>
                        prev.map((x, j) =>
                          j === i
                            ? { ...x, quantity: Math.max(1, (x.quantity ?? 1) - 1) }
                            : x,
                        ),
                      )
                    }
                    style={styles.miniStep}>
                    <Ionicons name="remove" size={13} color={Brand.green700} />
                  </Pressable>
                  <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                    {d.quantity ?? '?'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Increase ${d.name}`}
                    onPress={() =>
                      setDetections((prev) =>
                        prev.map((x, j) =>
                          j === i ? { ...x, quantity: (x.quantity ?? 1) + 1 } : x,
                        ),
                      )
                    }
                    style={styles.miniStep}>
                    <Ionicons name="add" size={13} color={Brand.green700} />
                  </Pressable>
                  {d.requiresConfirmation && <Badge label="check qty" tone="amber" />}
                </View>
              </View>
              <Badge
                label={`${Math.round(d.confidence * 100)}%`}
                tone={d.confidence >= 0.85 ? 'green' : 'amber'}
              />
            </View>
          ))}
          <View style={styles.reviewActions}>
            <Button title="Rescan" variant="ghost" compact onPress={reset} />
            <Button
              title={`Add ${included} to fridge`}
              compact
              disabled={included === 0}
              onPress={confirm}
            />
          </View>
        </Card>
      )}

      {phase === 'done' && (
        <Card style={styles.doneCard}>
          <View style={styles.doneIcon}>
            <Ionicons name="checkmark" size={36} color="#FFFFFF" />
          </View>
          <Text style={[styles.analyzingTitle, { color: theme.text }]}>
            Added {addedCount} {addedCount === 1 ? 'item' : 'items'}
          </Text>
          <Text style={[styles.hint, { color: theme.textSecondary }]}>
            Your inventory is up to date.
          </Text>
          <Button title="Scan again" variant="outline" onPress={reset} />
        </Card>
      )}

      {state.scans.length > 0 && (
        <Card style={styles.history}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Scan history</Text>
          {state.scans.slice(0, 5).map((scan, i) => (
            <View
              key={scan.id}
              style={[styles.historyRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              {scan.imageUri ? (
                <Image source={{ uri: scan.imageUri }} style={styles.historyThumb} contentFit="cover" />
              ) : (
                <Ionicons
                  name={scan.source === 'camera' ? 'camera-outline' : 'images-outline'}
                  size={18}
                  color={theme.textSecondary}
                />
              )}
              <View style={styles.detectionText}>
                <Text style={[styles.itemName, { color: theme.text }]}>
                  {scan.detections.length} items
                </Text>
                <Text style={[styles.itemMeta, { color: theme.textSecondary }]}>
                  {formatScanDate(scan.createdAt)}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
  },
  cameraCard: {
    padding: 0,
    overflow: 'hidden',
    gap: Spacing.two,
    paddingBottom: Spacing.three,
  },
  viewfinder: {
    height: 300,
    backgroundColor: '#0E1713',
    overflow: 'hidden',
  },
  corners: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1.5,
    borderColor: 'rgba(221,242,227,0.35)',
    margin: 18,
    borderRadius: Radius.md,
    borderStyle: 'dashed',
  },
  noCamera: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  noCameraText: {
    color: Brand.green300,
    fontSize: 14,
    fontWeight: '600',
  },
  thumbStrip: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  thumbWrap: {
    width: 52,
    height: 52,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  thumbRemove: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.four,
    paddingTop: Spacing.one,
  },
  sideBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutter: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FFFFFF',
    borderWidth: 4,
    borderColor: Brand.green900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Brand.green900,
  },
  hint: {
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: Spacing.four,
  },
  previewImage: {
    height: 340,
    width: '100%',
  },
  previewActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  previewBtn: {
    flex: 1,
  },
  analyzeFrame: {
    height: 300,
    overflow: 'hidden',
  },
  analyzeShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(14,23,19,0.35)',
  },
  scanline: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 4,
    borderRadius: 2,
    backgroundColor: Brand.green300,
    shadowColor: Brand.green300,
    shadowOpacity: 0.9,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  analyzingTitle: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  review: {
    padding: 0,
    overflow: 'hidden',
  },
  reviewImage: {
    height: 170,
    width: '100%',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.three,
    paddingBottom: Spacing.two,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  simulatedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    backgroundColor: Brand.amberSoft,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.two,
    paddingVertical: 7,
  },
  simulatedText: {
    color: Brand.amber,
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  detectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#C8CBC4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkActive: {
    backgroundColor: Brand.green700,
    borderColor: Brand.green700,
  },
  detectionText: {
    flex: 1,
    gap: 3,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
  },
  qtyLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  miniStep: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Brand.green100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemMeta: {
    fontSize: 13,
  },
  reviewActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  doneCard: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.four,
  },
  doneIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Brand.green700,
    alignItems: 'center',
    justifyContent: 'center',
  },
  history: {
    gap: Spacing.one,
  },
  historyThumb: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Brand.green100,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
});
