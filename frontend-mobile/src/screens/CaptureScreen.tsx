import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, ScrollView, Alert, ActivityIndicator } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { mobileApi } from '../services/api';

export default function CaptureScreen({ categories, onUploaded, onNavigate }: any) {
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categories[0]?.id || '');
  const [split, setSplit] = useState<number>(0);
  const [isUploading, setIsUploading] = useState<boolean>(false);

  useEffect(() => {
    if (!selectedCategoryId && categories?.length > 0) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const handleOpenCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Camera Permission', 'Camera access is required to capture financial documents.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsEditing: true,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setSelectedImageUri(result.assets[0].uri);
    }
  };

  const handlePickFromGallery = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Gallery Permission', 'Photo library permission is required to select images.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsEditing: true,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setSelectedImageUri(result.assets[0].uri);
    }
  };

  const handleUpload = async () => {
    if (!selectedImageUri || !selectedCategoryId) {
      Alert.alert('Required', 'Capture or select an image and choose a category first.');
      return;
    }

    setIsUploading(true);
    try {
      await mobileApi.uploadImage(selectedImageUri, selectedCategoryId, split);
      Alert.alert('Success', 'Asset deposited into the SAM 3 dataset!');
      setSelectedImageUri(null);
      if (onUploaded) onUploaded();
      onNavigate('dataset');
    } catch (err: any) {
      Alert.alert('Upload Error', err.message || 'Could not upload to backend API.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Mobile Asset Deposit</Text>
      <Text style={styles.subtitle}>Capture credit cards, IDs, or receipts using your camera or gallery.</Text>

      <View style={styles.previewBox}>
        {selectedImageUri ? (
          <Image source={{ uri: selectedImageUri }} style={styles.previewImage} resizeMode="contain" />
        ) : (
          <View style={styles.placeholderContainer}>
            <Text style={{ fontSize: 40, marginBottom: 8 }}>📷</Text>
            <Text style={styles.placeholderText}>No image selected</Text>
            <Text style={styles.placeholderSub}>Use the camera or photo library below</Text>
          </View>
        )}
      </View>

      {/* Real Camera & Gallery Controls */}
      <View style={styles.captureRow}>
        <TouchableOpacity style={styles.captureBtn} onPress={handleOpenCamera}>
          <Text style={styles.captureBtnText}>📸 Open Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.captureBtn} onPress={handlePickFromGallery}>
          <Text style={styles.captureBtnText}>🖼️ Photo Library</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.label}>Assign Category Target:</Text>
      <View style={styles.categoryWrap}>
        {categories.map((c: any) => {
          const isSelected = c.id === selectedCategoryId;
          return (
            <TouchableOpacity
              key={c.id}
              style={[
                styles.catChip,
                isSelected && { borderColor: c.colorHex || '#10B981', backgroundColor: 'rgba(16, 185, 129, 0.15)' },
              ]}
              onPress={() => setSelectedCategoryId(c.id)}
            >
              <View style={[styles.colorDot, { backgroundColor: c.colorHex || '#10B981' }]} />
              <Text style={[styles.catChipText, isSelected && { color: '#FFFFFF', fontWeight: '700' }]}>
                {c.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.label}>Dataset Partition:</Text>
      <View style={styles.splitRow}>
        <TouchableOpacity
          style={[styles.splitBtn, split === 0 && styles.splitBtnActive]}
          onPress={() => setSplit(0)}
        >
          <Text style={[styles.splitText, split === 0 && styles.splitTextActive]}>Train Set (80%)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.splitBtn, split === 1 && styles.splitBtnActive]}
          onPress={() => setSplit(1)}
        >
          <Text style={[styles.splitText, split === 1 && styles.splitTextActive]}>Validation Set (20%)</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.depositBtn, (!selectedImageUri || isUploading) && { opacity: 0.5 }]}
        onPress={handleUpload}
        disabled={!selectedImageUri || isUploading}
      >
        {isUploading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.depositBtnText}>🚀 Deposit into SAM 3 Dataset</Text>
        )}
      </TouchableOpacity>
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
    marginBottom: 16,
  },
  previewImage: { width: '100%', height: '100%' },
  placeholderContainer: { alignItems: 'center' },
  placeholderText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  placeholderSub: { color: '#64748B', fontSize: 12, marginTop: 4 },
  captureRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  captureBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  captureBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  label: { fontSize: 12, fontWeight: '700', color: '#94A3B8', marginBottom: 8, letterSpacing: 0.5 },
  categoryWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  colorDot: { width: 8, height: 8, borderRadius: 2, marginRight: 8 },
  catChipText: { color: '#94A3B8', fontSize: 12 },
  splitRow: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  splitBtn: {
    flex: 1,
    backgroundColor: '#111827',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  splitBtnActive: { borderColor: '#10B981', backgroundColor: 'rgba(16, 185, 129, 0.15)' },
  splitText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  splitTextActive: { color: '#10B981', fontWeight: '700' },
  depositBtn: {
    backgroundColor: '#10B981',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  depositBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
});
