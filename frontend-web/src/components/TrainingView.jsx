import React, { useState, useEffect, useCallback } from 'react';
import * as signalR from '@microsoft/signalr';
import { Play, CheckCircle2, Terminal, Sliders, Radio } from 'lucide-react';
import { api, authStorage, getHubUrl } from '../services/api';

export default function TrainingView({ jobs, onRefresh, stats, notify }) {
  const [selectedJobId, setSelectedJobId] = useState(jobs[0]?.id || null);
  const [selectedJobDetails, setSelectedJobDetails] = useState(null);
  const [isStarting, setIsStarting] = useState(false);
  const [signalRConnected, setSignalRConnected] = useState(false);

  // Hyperparameters
  const [runName, setRunName] = useState(`SAM3-Fintech-Run-${new Date().toISOString().slice(0, 10)}`);
  const [epochs, setEpochs] = useState(5);
  const [batchSize, setBatchSize] = useState(4);
  const [learningRate, setLearningRate] = useState(0.0005);
  const [freezeBackbone, setFreezeBackbone] = useState(true);

  useEffect(() => {
    if (!selectedJobId && jobs.length > 0) {
      setSelectedJobId(jobs[0].id);
    }
  }, [jobs, selectedJobId]);

  const fetchJobDetails = useCallback(async (id) => {
    if (!id) return;
    try {
      const details = await api.getTrainingJob(id);
      setSelectedJobDetails(details);
    } catch (err) {
      console.error('Error fetching job details', err);
    }
  }, []);

  useEffect(() => {
    if (selectedJobId) {
      fetchJobDetails(selectedJobId);
    }
  }, [selectedJobId, fetchJobDetails]);

  // Real-time SignalR streaming (replaces aggressive 3s polling loop)
  useEffect(() => {
    const token = authStorage.getToken();
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(getHubUrl('/hubs/training'), {
        accessTokenFactory: () => token || '',
      })
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.Warning)
      .build();

    connection.on('TrainingJobUpdated', (event) => {
      if (event?.jobId && event.jobId === selectedJobId) {
        fetchJobDetails(selectedJobId);
      }
      if (event?.eventType === 'completed' || event?.eventType === 'failed' || event?.eventType === 'enqueued') {
        onRefresh();
      }
    });

    connection
      .start()
      .then(() => setSignalRConnected(true))
      .catch(() => setSignalRConnected(false));

    return () => {
      connection.stop().catch(() => {});
    };
  }, [selectedJobId, fetchJobDetails, onRefresh]);

  const handleStartTraining = async (e) => {
    e.preventDefault();
    if ((stats?.totalImages || 0) === 0) {
      notify('Cannot start fine-tuning: Dataset has 0 images. Deposit images first.', 'error');
      return;
    }

    setIsStarting(true);
    try {
      const res = await api.startTraining({
        jobName: runName,
        epochs: Number(epochs),
        batchSize: Number(batchSize),
        learningRate: Number(learningRate),
        freezeBackbone: Boolean(freezeBackbone),
        baseModel: 'SAM-3-ViT-B',
      });

      setSelectedJobId(res.jobId);
      notify(`Training run "${runName}" enqueued!`, 'success');
      onRefresh();
    } catch (err) {
      notify('Failed to start training: ' + err.message, 'error');
    } finally {
      setIsStarting(false);
    }
  };

  const activeJob = selectedJobDetails || jobs.find((j) => j.id === selectedJobId) || jobs[0];
  const progressPercent = activeJob && activeJob.epochs > 0
    ? Math.min(Math.round((activeJob.currentEpoch / activeJob.epochs) * 100), 100)
    : 0;

  return (
    <div>
      {/* Hyperparameters Card */}
      <div className="fintech-card" style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Sliders size={20} color="var(--emerald-accent)" />
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800 }}>Configure SAM 3 Fine-Tuning Hyperparameters</h3>
          </div>
          <span className="badge" style={{
            background: signalRConnected ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.14)',
            color: signalRConnected ? 'var(--emerald-accent)' : 'var(--amber-accent)',
          }}>
            <Radio size={12} /> {signalRConnected ? 'SIGNALR LIVE STREAM' : 'CONNECTING STREAM'}
          </span>
        </div>

        <form onSubmit={handleStartTraining}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Experiment Name:
              </label>
              <input
                type="text"
                className="fintech-input"
                value={runName}
                onChange={(e) => setRunName(e.target.value)}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Epochs (1–200):
              </label>
              <input
                type="number"
                min={1}
                max={200}
                className="fintech-input"
                value={epochs}
                onChange={(e) => setEpochs(e.target.value)}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Batch Size (1–64):
              </label>
              <input
                type="number"
                min={1}
                max={64}
                className="fintech-input"
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Learning Rate (AdamW):
              </label>
              <input
                type="number"
                step="0.00001"
                min="0.000001"
                max="1"
                className="fintech-input"
                value={learningRate}
                onChange={(e) => setLearningRate(e.target.value)}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                Backbone Strategy:
              </label>
              <select
                className="fintech-select"
                value={freezeBackbone ? 'true' : 'false'}
                onChange={(e) => setFreezeBackbone(e.target.value === 'true')}
              >
                <option value="true">Freeze Pretrained Backbone (PEFT Adapter)</option>
                <option value="false">Full Fine-Tuning (All Layers)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Dataset Pool: <strong style={{ color: '#FFFFFF' }}>{stats?.totalImages || 0} images</strong> across {stats?.totalCategories || 0} categories
            </span>
            <button type="submit" className="btn-primary" disabled={isStarting}>
              <Play size={16} /> {isStarting ? 'Submitting...' : 'Enqueue SAM 3 Fine-Tuning Run'}
            </button>
          </div>
        </form>
      </div>

      {/* Real-Time Run Monitor & Metrics */}
      {activeJob && (
        <div className="responsive-two-col" style={{ marginBottom: '28px' }}>
          <div className="fintech-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '10px' }}>
              <div>
                <h4 style={{ fontSize: '1.1rem', fontWeight: 800 }}>{activeJob.jobName}</h4>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                  <span className="badge" style={{
                    background:
                      activeJob.status === 'Completed' ? 'rgba(16, 185, 129, 0.2)' :
                      activeJob.status === 'Failed' ? 'rgba(244, 63, 94, 0.2)' :
                      activeJob.status === 'Running' ? 'rgba(6, 182, 212, 0.2)' : 'rgba(255,255,255,0.08)',
                    color:
                      activeJob.status === 'Completed' ? 'var(--emerald-accent)' :
                      activeJob.status === 'Failed' ? 'var(--rose-accent)' :
                      activeJob.status === 'Running' ? 'var(--cyan-accent)' : '#FFFFFF',
                  }}>
                    {activeJob.status}
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    LR={activeJob.learningRate} • BS={activeJob.batchSize}
                  </span>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '1.4rem', fontWeight: 800, fontFamily: 'var(--font-mono)', color: 'var(--emerald-accent)' }}>
                  {progressPercent}%
                </span>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Epoch {activeJob.currentEpoch} / {activeJob.epochs}
                </div>
              </div>
            </div>

            <div style={{ height: '8px', background: 'rgba(255,255,255,0.06)', borderRadius: '999px', overflow: 'hidden', marginBottom: '20px' }}>
              <div style={{
                height: '100%',
                width: `${progressPercent}%`,
                background: activeJob.status === 'Failed' ? 'var(--rose-accent)' : 'linear-gradient(90deg, #10B981, #06B6D4)',
                transition: 'width 0.4s ease',
              }} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '20px' }}>
              <div style={{ background: 'rgba(15, 23, 42, 0.6)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Train Loss</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                  {activeJob.currentLoss !== null && activeJob.currentLoss !== undefined ? activeJob.currentLoss.toFixed(4) : '—'}
                </div>
              </div>

              <div style={{ background: 'rgba(15, 23, 42, 0.6)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Val Accuracy</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--emerald-accent)' }}>
                  {activeJob.bestAccuracy !== null && activeJob.bestAccuracy !== undefined ? `${(activeJob.bestAccuracy * 100).toFixed(1)}%` : '—'}
                </div>
              </div>

              <div style={{ background: 'rgba(15, 23, 42, 0.6)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>SAM mIoU</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--cyan-accent)' }}>
                  {activeJob.bestMeanIoU !== null && activeJob.bestMeanIoU !== undefined ? `${(activeJob.bestMeanIoU * 100).toFixed(1)}%` : '—'}
                </div>
              </div>

              <div style={{ background: 'rgba(15, 23, 42, 0.6)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Samples</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                  {activeJob.totalSamples}
                </div>
              </div>
            </div>

            {/* Loss Convergence Chart */}
            <div style={{
              background: '#070A10',
              border: '1px solid var(--border)',
              borderRadius: '12px',
              padding: '14px',
              height: '130px',
              display: 'flex',
              alignItems: 'flex-end',
              gap: '6px',
            }}>
              {activeJob.metrics && activeJob.metrics.length > 0 ? (
                (() => {
                  const maxLoss = Math.max(...activeJob.metrics.map((m) => m.trainLoss), 0.1);
                  return activeJob.metrics.map((m, idx) => {
                    const heightPercent = Math.max(8, Math.min(100, Math.round((m.trainLoss / maxLoss) * 100)));
                    return (
                      <div
                        key={idx}
                        style={{
                          flex: 1,
                          height: `${heightPercent}%`,
                          background: 'linear-gradient(180deg, #06B6D4 0%, rgba(16, 185, 129, 0.35) 100%)',
                          borderRadius: '4px 4px 0 0',
                        }}
                        title={`Epoch ${m.epoch} — Train Loss: ${m.trainLoss.toFixed(4)} | Acc: ${((m.accuracy || 0) * 100).toFixed(1)}%`}
                      />
                    );
                  });
                })()
              ) : (
                <div style={{ margin: 'auto', color: 'var(--text-faint)', fontSize: '0.84rem' }}>
                  Awaiting first training epoch metrics from PyTorch ML Engine...
                </div>
              )}
            </div>
          </div>

          {/* Live PyTorch Log Stream */}
          <div className="fintech-card" style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.95rem' }}>
                <Terminal size={16} color="var(--cyan-accent)" />
                PyTorch Training Logs
              </div>
              <span className="status-dot dot-running" />
            </div>

            <pre style={{
              flex: 1,
              background: '#070A10',
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '14px',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.76rem',
              color: '#34D399',
              overflowY: 'auto',
              maxHeight: '320px',
              whiteSpace: 'pre-wrap',
              lineHeight: 1.6,
            }}>
              {activeJob.logs || `Job ${activeJob.id} queued. Start the ML service (run-ml-service.bat) or worker daemon to execute training.`}
            </pre>
          </div>
        </div>
      )}

      {/* All Runs & Checkpoints Registry */}
      <div className="fintech-card">
        <h4 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} color="var(--emerald-accent)" />
          Training Runs & Checkpoints Registry
        </h4>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.86rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '10px 12px' }}>Run Name</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px' }}>Epochs</th>
                <th style={{ padding: '10px 12px' }}>Accuracy</th>
                <th style={{ padding: '10px 12px' }}>SAM mIoU</th>
                <th style={{ padding: '10px 12px' }}>Checkpoint</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length > 0 ? (
                jobs.map((j) => (
                  <tr
                    key={j.id}
                    onClick={() => setSelectedJobId(j.id)}
                    style={{
                      borderBottom: '1px solid rgba(255,255,255,0.04)',
                      cursor: 'pointer',
                      background: j.id === selectedJobId ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '10px 12px', fontWeight: 600 }}>{j.jobName}</td>
                    <td style={{ padding: '10px 12px' }}>
                      <span className="badge" style={{
                        background: j.status === 'Completed' ? 'rgba(16, 185, 129, 0.15)' :
                                    j.status === 'Failed' ? 'rgba(244, 63, 94, 0.15)' : 'rgba(6, 182, 212, 0.15)',
                        color: j.status === 'Completed' ? 'var(--emerald-accent)' :
                               j.status === 'Failed' ? 'var(--rose-accent)' : 'var(--cyan-accent)',
                      }}>
                        {j.status}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)' }}>{j.currentEpoch}/{j.epochs}</td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', color: 'var(--emerald-accent)' }}>
                      {j.bestAccuracy !== null && j.bestAccuracy !== undefined ? `${(j.bestAccuracy * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', color: 'var(--cyan-accent)' }}>
                      {j.bestMeanIoU !== null && j.bestMeanIoU !== undefined ? `${(j.bestMeanIoU * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {j.checkpointRelativePath || '—'}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-faint)' }}>
                    No training runs yet. Configure hyperparameters above and enqueue a run.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
