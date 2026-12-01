import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Text,
  SafeAreaView,
  StatusBar,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import DashboardScreen from './src/screens/DashboardScreen';
import CaptureScreen from './src/screens/CaptureScreen';
import DatasetScreen from './src/screens/DatasetScreen';
import TrainingMonitorScreen from './src/screens/TrainingMonitorScreen';
import InferenceScreen from './src/screens/InferenceScreen';
import {
  mobileApi,
  getApiBaseUrl,
  setApiBaseUrl,
  getAuthToken,
} from './src/services/api';

export default function App() {
  const [currentTab, setCurrentTab] = useState<'home' | 'capture' | 'dataset' | 'training' | 'inference'>('home');
  const [categories, setCategories] = useState<any[]>([]);
  const [images, setImages] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Settings & Auth Modal for physical device Wi-Fi IP + JWT login
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [apiUrlInput, setApiUrlInput] = useState<string>(getApiBaseUrl());
  const [username, setUsername] = useState<string>('admin');
  const [password, setPassword] = useState<string>('FintechSam3!');

  const loadData = useCallback(async () => {
    try {
      if (!getAuthToken()) {
        await mobileApi.login(username, password);
      }

      const [cats, imgData, statsData, jobsData] = await Promise.all([
        mobileApi.getCategories(),
        mobileApi.getImages(),
        mobileApi.getStats(),
        mobileApi.getTrainingJobs(),
      ]);

      setCategories(cats || []);
      setImages(imgData?.items || []);
      setStats(statsData);
      setJobs(jobsData || []);
      setConnectionError(null);
    } catch (err: any) {
      setConnectionError(err?.message || 'Unable to reach SAM 3 Backend API.');
    }
  }, [username, password]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleSaveSettings = async () => {
    setApiBaseUrl(apiUrlInput);
    try {
      await mobileApi.login(username.trim(), password);
      setShowSettings(false);
      await loadData();
    } catch (err: any) {
      Alert.alert('Connection Failed', err.message || 'Check server IP and credentials.');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#090D16" />

      {/* Explicit Offline / Connection Banner (replaces silent mock data masking) */}
      {connectionError && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText} numberOfLines={2}>
            ⚠️ Offline: {connectionError}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={styles.bannerBtn} onPress={loadData}>
              <Text style={styles.bannerBtnText}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.bannerBtn} onPress={() => setShowSettings(true)}>
              <Text style={styles.bannerBtnText}>Server IP</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Top Settings Trigger */}
      <View style={styles.topUtilityBar}>
        <Text style={styles.endpointLabel} numberOfLines={1}>
          API: {getApiBaseUrl()}
        </Text>
        <TouchableOpacity onPress={() => setShowSettings(true)}>
          <Text style={styles.configLink}>⚙️ Configure</Text>
        </TouchableOpacity>
      </View>

      {/* Active Screen */}
      <View style={styles.content}>
        {currentTab === 'home' && (
          <DashboardScreen stats={stats} categories={categories} jobs={jobs} onNavigate={setCurrentTab} />
        )}
        {currentTab === 'capture' && (
          <CaptureScreen categories={categories} onUploaded={loadData} onNavigate={setCurrentTab} />
        )}
        {currentTab === 'dataset' && (
          <DatasetScreen images={images} onRefresh={loadData} />
        )}
        {currentTab === 'training' && (
          <TrainingMonitorScreen jobs={jobs} stats={stats} onRefresh={loadData} />
        )}
        {currentTab === 'inference' && <InferenceScreen />}
      </View>

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        <TouchableOpacity style={styles.tabBtn} onPress={() => setCurrentTab('home')}>
          <Text style={[styles.tabIcon, currentTab === 'home' && styles.tabActive]}>📊</Text>
          <Text style={[styles.tabText, currentTab === 'home' && styles.tabActiveText]}>Overview</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabBtn} onPress={() => setCurrentTab('capture')}>
          <Text style={[styles.tabIcon, currentTab === 'capture' && styles.tabActive]}>📷</Text>
          <Text style={[styles.tabText, currentTab === 'capture' && styles.tabActiveText]}>Deposit</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabBtn} onPress={() => setCurrentTab('dataset')}>
          <Text style={[styles.tabIcon, currentTab === 'dataset' && styles.tabActive]}>🗂️</Text>
          <Text style={[styles.tabText, currentTab === 'dataset' && styles.tabActiveText]}>Assets</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabBtn} onPress={() => setCurrentTab('training')}>
          <Text style={[styles.tabIcon, currentTab === 'training' && styles.tabActive]}>⚙️</Text>
          <Text style={[styles.tabText, currentTab === 'training' && styles.tabActiveText]}>Train</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabBtn} onPress={() => setCurrentTab('inference')}>
          <Text style={[styles.tabIcon, currentTab === 'inference' && styles.tabActive]}>⚡</Text>
          <Text style={[styles.tabText, currentTab === 'inference' && styles.tabActiveText]}>Test</Text>
        </TouchableOpacity>
      </View>

      {/* Server Endpoint & JWT Login Modal */}
      <Modal visible={showSettings} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>API Endpoint & Auth</Text>
            <Text style={styles.modalLabel}>Backend API URL (LAN IP for physical device):</Text>
            <TextInput
              style={styles.input}
              value={apiUrlInput}
              onChangeText={setApiUrlInput}
              autoCapitalize="none"
              placeholder="http://192.168.1.10:5000/api"
              placeholderTextColor="#64748B"
            />

            <Text style={styles.modalLabel}>Username:</Text>
            <TextInput
              style={styles.input}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
            />

            <Text style={styles.modalLabel}>Password:</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowSettings(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveSettings}>
                <Text style={styles.saveBtnText}>Connect & Sign In</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#090D16' },
  content: { flex: 1 },
  topUtilityBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#0D1322',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  endpointLabel: { color: '#64748B', fontSize: 11, fontFamily: 'monospace', flex: 1, marginRight: 8 },
  configLink: { color: '#10B981', fontSize: 12, fontWeight: '700' },
  offlineBanner: {
    backgroundColor: 'rgba(244, 63, 94, 0.16)',
    borderBottomWidth: 1,
    borderBottomColor: '#F43F5E',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  offlineText: { color: '#FDA4AF', fontSize: 12, flex: 1 },
  bannerBtn: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  bannerBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingVertical: 10,
    paddingBottom: 16,
  },
  tabBtn: { flex: 1, alignItems: 'center' },
  tabIcon: { fontSize: 18, marginBottom: 4 },
  tabText: { fontSize: 11, color: '#64748B', fontWeight: '600' },
  tabActive: { transform: [{ scale: 1.15 }] },
  tabActiveText: { color: '#10B981', fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#111827',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800', marginBottom: 14 },
  modalLabel: { color: '#94A3B8', fontSize: 12, marginBottom: 6, marginTop: 8 },
  input: {
    backgroundColor: '#090D16',
    color: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtnText: { color: '#FFFFFF', fontWeight: '600' },
  saveBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveBtnText: { color: '#FFFFFF', fontWeight: '800' },
});
