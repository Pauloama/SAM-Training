import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Alert, ActivityIndicator } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { mobileApi } from '../services/api';

export default function InferenceScreen() {
  const [testImageUri, setTestImageUri] = useState<string | null>(null);
  const [isInferring, setIsInferring] = useState<boolean>(false);
  const [prediction, setPrediction] = useState<any>(null);
  const [showMask, setShowMask] = useState<boolean>(true);

  const pickImage = async (useCamera: boolean) => {
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Permission Required', 'Grant camera or photo access to run SAM 3 inference.');
      return;
    }

    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setTestImageUri(result.assets[0].uri);
      setPrediction(null);
    }
  };

  const handlePredict = async () => {
    if (!testImageUri) return;
    setIsInferring(true);
    try {
      const res = await mobileApi.predictImage(testImageUri);
      setPrediction(res);
    } catch (err: any) {
      Alert.alert('Inference Error', err.message);
    } finally {
      setIsInferring(false);
    }
  };

  const maskDataUri = prediction?.maskBase64Png ? `data:image/png;base64,${prediction.maskBase64Png}` : null;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>SAM 3 Inference Studio</Text>
      <Text style={styles.subtitle}>Capture or select an asset and inspect the real SAM 3 segmentation mask.</Text>

      <View style={styles.previewBox}>
        {testImageUri ? (
          <View style={{ width: '100%', height: '100%', position: 'relative' }}>
            <Image source={{ uri: testImageUri }} style={styles.previewImage} resizeMode="contain" />
            {showMask && maskDataUri && (
              <Image
                source={{ uri: maskDataUri }}
                style={[styles.previewImage, { position: 'absolute', top: 0, left: 0, opacity: 0.7 }]}
                resizeMode="contain"
              />
            )}
          </View>
        ) : (
          <View style={styles.placeholderContainer}>
            <Text style={{ fontSize: 40, marginBottom: 8 }}>⚡</Text>
            <Text style={styles.placeholderText}>Select or capture an image to classify</Text>
          </View>
        )}
      </View>

      <View style={styles.captureRow}>
        <TouchableOpacity style={styles.captureBtn} onPress={() => pickImage(true)}>
          <Text style={styles.captureBtnText}>📸 Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.captureBtn} onPress={() => pickImage(false)}>
          <Text style={styles.captureBtnText}>🖼️ Gallery</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.predictBtn, (!testImageUri || isInferring) && { opacity: 0.5 }]}
        onPress={handlePredict}
        disabled={!testImageUri || isInferring}
      >
        {isInferring ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.predictBtnText}>⚡ Run SAM 3 Classification</Text>
        )}
      </TouchableOpacity>

      {prediction && (
        <View style={styles.resultCard}>
          <Text style={styles.resultLabel}>PREDICTED ASSET CLASS</Text>
          <Text style={styles.resultCategory}>{prediction.categoryName}</Text>

          <View style={styles.metricRow}>
            <View>
              <Text style={styles.metaLabel}>Confidence</Text>
              <Text style={styles.metaValue}>{(prediction.confidence * 100).toFixed(1)}%</Text>
            </View>
            <View>
              <Text style={styles.metaLabel}>Mask IoU</Text>
              <Text style={styles.metaValue}>
                {prediction.maskIoU !== null && prediction.maskIoU !== undefined ? prediction.maskIoU.toFixed(3) : '—'}
              </Text>
            </View>
            <View>
              <Text style={styles.metaLabel}>Latency</Text>
              <Text style={styles.metaValue}>{prediction.inferenceTimeMs} ms</Text>
            </View>
          </View>

          {maskDataUri && (
            <TouchableOpacity style={styles.toggleBtn} onPress={() => setShowMask(!showMask)}>
              <Text style={styles.toggleBtnText}>{showMask ? 'Hide Mask Overlay' : 'Show Mask Overlay'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#090D16' },
  content: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', marginTop: 10 },
  subtitle: { fontSize: 13, color: '#94A3B8', marginBottom: 18 },
  previewBox: {
    height: 230,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    marginBottom: 14,
  },
  previewImage: { width: '100%', height: '100%' },
  placeholderContainer: { alignItems: 'center' },
  placeholderText: { color: '#64748B', fontWeight: '600', fontSize: 14 },
  captureRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  captureBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  captureBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  predictBtn: {
    backgroundColor: '#10B981',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 20,
  },
  predictBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  resultCard: {
    backgroundColor: '#111827',
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#10B981',
  },
  resultLabel: { fontSize: 10, color: '#94A3B8', letterSpacing: 0.5, fontWeight: '700' },
  resultCategory: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', marginVertical: 6 },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  metaLabel: { fontSize: 11, color: '#64748B' },
  metaValue: { fontSize: 14, fontWeight: '700', color: '#10B981', marginTop: 2, fontFamily: 'monospace' },
  toggleBtn: {
    marginTop: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  toggleBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
});
