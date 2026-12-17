import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Database,
  Terminal,
  Eye,
  Sparkles,
  RefreshCw,
  LogOut,
  UserCheck,
} from 'lucide-react';
import Header from './components/Header';
import OverviewView from './components/OverviewView';
import DatasetView from './components/DatasetView';
import TrainingView from './components/TrainingView';
import InferenceView from './components/InferenceView';
import LoginModal from './components/LoginModal';
import ToastContainer from './components/ToastContainer';
import { api, authStorage } from './services/api';

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentTab, setCurrentTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [categories, setCategories] = useState([]);
  const [stats, setStats] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [health, setHealth] = useState(null);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Verify existing JWT token on startup
  useEffect(() => {
    const checkAuth = async () => {
      if (!authStorage.getToken()) {
        setAuthChecked(true);
        return;
      }
      try {
        const me = await api.getMe();
        setUser(me);
      } catch {
        authStorage.clearToken();
        setUser(null);
      } finally {
        setAuthChecked(true);
      }
    };
    checkAuth();

    const handleUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('sam3:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('sam3:unauthorized', handleUnauthorized);
  }, []);

  const loadData = useCallback(async () => {
    if (!authStorage.getToken()) return;
    try {
      const [cats, statsData, jobsData, healthData] = await Promise.all([
        api.getCategories().catch(() => []),
        api.getStats().catch(() => null),
        api.getTrainingJobs().catch(() => []),
        api.getHealth().catch(() => null),
      ]);

      setCategories(cats || []);
      setStats(statsData);
      setJobs(jobsData || []);
      setHealth(healthData);
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadData();
      // Gentle background refresh (30s) since TrainingView uses real-time SignalR
      const interval = setInterval(loadData, 30000);
      return () => clearInterval(interval);
    }
  }, [user, loadData]);

  const handleLogout = () => {
    authStorage.clearToken();
    setUser(null);
    notify('Signed out securely.', 'info');
  };

  if (!authChecked) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        Initializing SAM 3 Fintech Vision Lab...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginModal onAuthenticated={(u) => { setUser(u); notify(`Welcome, ${u.username} (${u.role})`, 'success'); }} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const navigateTo = (tab) => {
    setCurrentTab(tab);
    setSidebarOpen(false);
  };

  return (
    <div className="app-container">
      {/* Fintech Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand-header">
          <div className="brand-icon-box">
            <Sparkles size={22} color="#FFFFFF" />
          </div>
          <div>
            <div className="brand-title">SAM 3 Fintech</div>
            <div className="brand-tag">VISION LAB v2.0</div>
          </div>
        </div>

        <nav>
          <ul className="nav-list">
            <li>
              <button
                className={`nav-item-btn ${currentTab === 'overview' ? 'active' : ''}`}
                onClick={() => navigateTo('overview')}
              >
                <LayoutDashboard size={18} />
                <span>Overview & Assets</span>
              </button>
            </li>
            <li>
              <button
                className={`nav-item-btn ${currentTab === 'dataset' ? 'active' : ''}`}
                onClick={() => navigateTo('dataset')}
              >
                <Database size={18} />
                <span>Dataset Repository</span>
              </button>
            </li>
            <li>
              <button
                className={`nav-item-btn ${currentTab === 'training' ? 'active' : ''}`}
                onClick={() => navigateTo('training')}
              >
                <Terminal size={18} />
                <span>SAM 3 Training</span>
              </button>
            </li>
            <li>
              <button
                className={`nav-item-btn ${currentTab === 'inference' ? 'active' : ''}`}
                onClick={() => navigateTo('inference')}
              >
                <Eye size={18} />
                <span>Inference Studio</span>
              </button>
            </li>
          </ul>
        </nav>

        {/* Sidebar Footer */}
        <div style={{ marginTop: 'auto', paddingTop: '18px', borderTop: '1px solid var(--border)' }}>
          <div style={{
            background: 'rgba(15, 23, 42, 0.7)',
            borderRadius: '12px',
            padding: '12px',
            border: '1px solid var(--border)',
            marginBottom: '10px',
            fontSize: '0.76rem',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#FFFFFF', fontWeight: 700, marginBottom: '4px' }}>
              <UserCheck size={14} color="var(--emerald-accent)" />
              <span>{user.username} ({user.role})</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
              <span>Total Assets:</span>
              <span style={{ color: '#FFFFFF', fontWeight: 600 }}>{stats?.totalImages ?? 0}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              className="btn-secondary"
              style={{ flex: 1, justifyContent: 'center', fontSize: '0.78rem', padding: '8px' }}
              onClick={loadData}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              className="btn-secondary"
              style={{ justifyContent: 'center', fontSize: '0.78rem', padding: '8px 10px', color: 'var(--rose-accent)' }}
              onClick={handleLogout}
              title="Sign Out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        <Header
          currentTab={currentTab}
          health={health}
          onToggleSidebar={() => setSidebarOpen((o) => !o)}
        />

        {currentTab === 'overview' && (
          <OverviewView
            stats={stats}
            categories={categories}
            jobs={jobs}
            onNavigate={navigateTo}
          />
        )}

        {currentTab === 'dataset' && (
          <DatasetView
            categories={categories}
            onRefresh={loadData}
            notify={notify}
          />
        )}

        {currentTab === 'training' && (
          <TrainingView
            jobs={jobs}
            onRefresh={loadData}
            stats={stats}
            notify={notify}
          />
        )}

        {currentTab === 'inference' && (
          <InferenceView notify={notify} />
        )}
      </main>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
