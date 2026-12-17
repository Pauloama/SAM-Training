import { Platform } from 'react-native';

const DEFAULT_URL = Platform.select({
  android: 'http://10.0.2.2:5000/api',
  ios: 'http://localhost:5000/api',
  default: 'http://localhost:5000/api',
}) as string;

export let API_BASE_URL = DEFAULT_URL;
let authToken: string | null = null;

export const setApiBaseUrl = (url: string) => {
  API_BASE_URL = url.trim().replace(/\/+$/, '');
};

export const getApiBaseUrl = () => API_BASE_URL;

export const setAuthToken = (token: string | null) => {
  authToken = token;
};

export const getAuthToken = () => authToken;

export const resolveAssetUrl = (relativeOrAbsoluteUrl?: string | null) => {
  if (!relativeOrAbsoluteUrl) return '';
  if (relativeOrAbsoluteUrl.startsWith('http://') || relativeOrAbsoluteUrl.startsWith('https://') || relativeOrAbsoluteUrl.startsWith('data:')) {
    return relativeOrAbsoluteUrl;
  }
  const origin = API_BASE_URL.replace(/\/api$/, '');
  return `${origin}${relativeOrAbsoluteUrl.startsWith('/') ? '' : '/'}${relativeOrAbsoluteUrl}`;
};

async function authFetch(path: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || err.message || `HTTP ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const mobileApi = {
  async login(username: string, password: string) {
    const data = await authFetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (data?.accessToken) {
      authToken = data.accessToken;
    }
    return data;
  },

  async getCategories() {
    return authFetch('/categories');
  },

  async getStats() {
    return authFetch('/images/stats');
  },

  async getImages(page = 1, pageSize = 20) {
    return authFetch(`/images?page=${page}&pageSize=${pageSize}`);
  },

  async uploadImage(imageUri: string, categoryId: string, split: number = 0) {
    const formData = new FormData();
    const rawName = imageUri.split('/').pop()?.split('?')[0] || `capture_${Date.now()}.jpg`;
    const isPng = rawName.toLowerCase().endsWith('.png');

    formData.append('files', {
      uri: imageUri,
      name: rawName,
      type: isPng ? 'image/png' : 'image/jpeg',
    } as any);

    formData.append('categoryId', categoryId);
    formData.append('split', split.toString());
    formData.append('source', '1'); // Mobile

    return authFetch('/images/upload', {
      method: 'POST',
      body: formData,
    });
  },

  async getTrainingJobs() {
    return authFetch('/training/jobs');
  },

  async startTraining(name: string, epochs: number = 10) {
    return authFetch('/training/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobName: name,
        epochs,
        batchSize: 4,
        learningRate: 0.0005,
        freezeBackbone: true,
        baseModel: 'SAM-3-ViT-B',
      }),
    });
  },

  async predictImage(imageUri: string) {
    const formData = new FormData();
    const rawName = imageUri.split('/').pop()?.split('?')[0] || 'predict.jpg';
    const isPng = rawName.toLowerCase().endsWith('.png');

    formData.append('file', {
      uri: imageUri,
      name: rawName,
      type: isPng ? 'image/png' : 'image/jpeg',
    } as any);

    return authFetch('/inference/predict', {
      method: 'POST',
      body: formData,
    });
  },
};
