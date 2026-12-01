const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN || '').replace(/\/+$/, '');
const API_BASE = import.meta.env.VITE_API_URL || `${API_ORIGIN}/api`;
const TOKEN_KEY = 'sam3_fintech_jwt';

export const authStorage = {
  getToken: () => sessionStorage.getItem(TOKEN_KEY),
  setToken: (token) => sessionStorage.setItem(TOKEN_KEY, token),
  clearToken: () => sessionStorage.removeItem(TOKEN_KEY),
};

export function resolveAssetUrl(relativeOrAbsoluteUrl) {
  if (!relativeOrAbsoluteUrl) return '';
  if (relativeOrAbsoluteUrl.startsWith('http://') || relativeOrAbsoluteUrl.startsWith('https://') || relativeOrAbsoluteUrl.startsWith('data:')) {
    return relativeOrAbsoluteUrl;
  }
  return `${API_ORIGIN}${relativeOrAbsoluteUrl.startsWith('/') ? '' : '/'}${relativeOrAbsoluteUrl}`;
}

export function getHubUrl(path = '/hubs/training') {
  return `${API_ORIGIN}${path}`;
}

async function apiFetch(url, options = {}) {
  const token = authStorage.getToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    authStorage.clearToken();
    window.dispatchEvent(new CustomEvent('sam3:unauthorized'));
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.detail || 'Authentication required. Please sign in.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || err.message || err.title || `HTTP ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  // Auth & Health
  async login(username, password) {
    const data = await apiFetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (data?.accessToken) {
      authStorage.setToken(data.accessToken);
    }
    return data;
  },

  async getMe() {
    return apiFetch(`${API_BASE}/auth/me`);
  },

  async getHealth() {
    const res = await fetch(`${API_ORIGIN}/health`);
    if (!res.ok) return null;
    return res.json();
  },

  // Categories
  async getCategories() {
    return apiFetch(`${API_BASE}/categories`);
  },

  async createCategory(data) {
    return apiFetch(`${API_BASE}/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  // Images & Dataset
  async getImages(params = {}) {
    const cleaned = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'all')
    );
    const query = new URLSearchParams(cleaned).toString();
    return apiFetch(`${API_BASE}/images${query ? `?${query}` : ''}`);
  },

  async getStats() {
    return apiFetch(`${API_BASE}/images/stats`);
  },

  async uploadImages(formData) {
    return apiFetch(`${API_BASE}/images/upload`, {
      method: 'POST',
      body: formData,
    });
  },

  async deleteImage(id) {
    await apiFetch(`${API_BASE}/images/${id}`, { method: 'DELETE' });
    return true;
  },

  // Training
  async getTrainingJobs(limit = 20) {
    return apiFetch(`${API_BASE}/training/jobs?limit=${limit}`);
  },

  async getTrainingJob(id) {
    return apiFetch(`${API_BASE}/training/jobs/${id}`);
  },

  async startTraining(config) {
    return apiFetch(`${API_BASE}/training/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
  },

  async getAvailableModels() {
    return apiFetch(`${API_BASE}/training/models`);
  },

  // Inference
  async predict(formData) {
    return apiFetch(`${API_BASE}/inference/predict`, {
      method: 'POST',
      body: formData,
    });
  },

  async getInferenceHistory(limit = 15) {
    return apiFetch(`${API_BASE}/inference/history?limit=${limit}`);
  },
};
