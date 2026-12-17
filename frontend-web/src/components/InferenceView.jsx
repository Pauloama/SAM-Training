import React, { useState, useEffect, useCallback } from 'react';
import { Eye, Zap, Clock, AlertTriangle, History, Cpu } from 'lucide-react';
import { api, resolveAssetUrl } from '../services/api';
import { generateFintechSamplePng } from '../utils/canvasSampleGenerator';

export default function InferenceView({ notify }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const [promptPoint, setPromptPoint] = useState(null);
  const [isInferring, setIsInferring] = useState(false);
  const [predictionResult, setPredictionResult] = useState(null);
  const [showMask, setShowMask] = useState(true);
  const [maskOpacity, setMaskOpacity] = useState(0.75);

  const [models, setModels] = useState([]);
  const [selectedModelJobId, setSelectedModelJobId] = useState('');
  const [history, setHistory] = useState([]);

  const loadModelsAndHistory = useCallback(async () => {
    try {
      const [availModels, hist] = await Promise.all([
        api.getAvailableModels().catch(() => []),
        api.getInferenceHistory(10).catch(() => []),
      ]);
      setModels(availModels || []);
      setHistory(hist || []);
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    loadModelsAndHistory();
  }, [loadModelsAndHistory]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  const setNewFile = (file) => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setSelectedFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    setPromptPoint(null);
    setPredictionResult(null);
  };

  const handleFileSelect = (e) => {
    if (e.target.files?.[0]) {
      setNewFile(e.target.files[0]);
    }
  };

  const handleImageClick = (e) => {
    if (!imagePreviewUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setPromptPoint({ x, y });
  };

  const handleRunInference = async () => {
    if (!selectedFile) return;
    setIsInferring(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      if (promptPoint) {
        const x1 = Math.max(0, promptPoint.x - 25) / 100;
        const y1 = Math.max(0, promptPoint.y - 25) / 100;
        const x2 = Math.min(100, promptPoint.x + 25) / 100;
        const y2 = Math.min(100, promptPoint.y + 25) / 100;
        formData.append('promptJson', JSON.stringify({
          point: [promptPoint.x / 100, promptPoint.y / 100],
          box: [x1, y1, x2, y2],
        }));
      }
      if (selectedModelJobId) {
        formData.append('checkpointJobId', selectedModelJobId);
      }

      const res = await api.predict(formData);
      setPredictionResult(res);
      if (res.usedFallback) {
        notify('ML Engine offline — degraded fallback response returned.', 'error');
      } else {
        notify(`Classified as "${res.categoryName}" (${(res.confidence * 100).toFixed(1)}%)`, 'success');
      }
      await loadModelsAndHistory();
    } catch (err) {
      notify('Inference failed: ' + err.message, 'error');
    } finally {
      setIsInferring(false);
    }
  };

  const handleSelectPreset = async (presetConfig) => {
    const pngFile = await generateFintechSamplePng(presetConfig);
    setNewFile(pngFile);
  };

  const maskDataUri = predictionResult?.maskBase64Png
    ? `data:image/png;base64,${predictionResult.maskBase64Png}`
    : predictionResult?.maskUrl
      ? resolveAssetUrl(predictionResult.maskUrl)
      : null;

  const probEntries = predictionResult?.classProbabilities
    ? Object.entries(predictionResult.classProbabilities).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div>
      {/* Studio Controls & Checkpoint Selector */}
      <div className="fintech-card" style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '6px' }}>
              Interactive SAM 3 Testing Studio
            </h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
              Select a trained checkpoint, upload a raster image (or PNG preset), click to place a prompt point, and inspect the real SAM 3 segmentation mask.
            </p>
          </div>

          <div style={{ minWidth: '260px' }}>
            <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '5px' }}>
              <Cpu size={13} color="var(--emerald-accent)" /> Active Model Checkpoint:
            </label>
            <select
              className="fintech-select"
              value={selectedModelJobId}
              onChange={(e) => setSelectedModelJobId(e.target.value)}
            >
              <option value="">Latest Completed Checkpoint (Auto)</option>
              {models.map((m) => (
                <option key={m.jobId} value={m.jobId}>
                  {m.modelName} ({m.accuracy ? `${(m.accuracy * 100).toFixed(1)}%` : 'Trained'})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Real PNG Presets */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>PNG Test Presets:</span>
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => handleSelectPreset({ fileName: 'test_credit_card.png', primaryColor: '#8A05BE', accentColor: '#C084FC', title: 'NUBANK MASTERCARD', subtitle: 'CREDIT CARD', shape: 'card' })}
          >
            Credit Card
          </button>
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => handleSelectPreset({ fileName: 'test_cnh.png', primaryColor: '#065F46', accentColor: '#34D399', title: 'CNH DIGITAL BRASIL', subtitle: 'IDENTITY KYC', shape: 'id' })}
          >
            Identity (CNH)
          </button>
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => handleSelectPreset({ fileName: 'test_receipt.png', primaryColor: '#475569', accentColor: '#94A3B8', title: 'NOTA FISCAL DANFE', subtitle: 'FISCAL RECEIPT', shape: 'receipt' })}
          >
            Fiscal Receipt
          </button>
          <button
            className="btn-secondary"
            style={{ padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => handleSelectPreset({ fileName: 'test_banknote.png', primaryColor: '#0369A1', accentColor: '#38BDF8', title: 'R$ 100 REAIS', subtitle: 'BANCO CENTRAL', shape: 'banknote' })}
          >
            Banknote Currency
          </button>
        </div>
      </div>

      {/* Viewport & Results */}
      <div className="responsive-two-col" style={{ marginBottom: '28px' }}>
        <div className="fintech-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              INPUT VIEWPORT & REAL SAM 3 MASK OVERLAY
            </span>
            {promptPoint && (
              <span className="badge" style={{ background: 'rgba(6, 182, 212, 0.15)', color: 'var(--cyan-accent)' }}>
                Prompt: ({promptPoint.x}%, {promptPoint.y}%)
              </span>
            )}
          </div>

          <div
            onClick={handleImageClick}
            style={{
              position: 'relative',
              width: '100%',
              minHeight: '300px',
              background: '#070A10',
              borderRadius: '12px',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: imagePreviewUrl ? 'crosshair' : 'default',
              overflow: 'hidden',
            }}
          >
            {imagePreviewUrl ? (
              <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
                <img
                  src={imagePreviewUrl}
                  alt="Inference Target"
                  style={{ maxWidth: '100%', maxHeight: '360px', display: 'block' }}
                />

                {/* REAL Segmentation Mask PNG from SAM 3 */}
                {showMask && maskDataUri && (
                  <img
                    src={maskDataUri}
                    alt="SAM 3 Segmentation Mask"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      opacity: maskOpacity,
                      pointerEvents: 'none',
                    }}
                  />
                )}

                {promptPoint && (
                  <div style={{
                    position: 'absolute',
                    left: `${promptPoint.x}%`,
                    top: `${promptPoint.y}%`,
                    width: '14px',
                    height: '14px',
                    borderRadius: '50%',
                    background: 'var(--cyan-accent)',
                    border: '2px solid #FFFFFF',
                    transform: 'translate(-50%, -50%)',
                    boxShadow: '0 0 12px var(--cyan-accent)',
                    pointerEvents: 'none',
                  }} />
                )}
              </div>
            ) : (
              <label style={{ textAlign: 'center', cursor: 'pointer', padding: '40px 20px' }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileSelect} style={{ display: 'none' }} />
                <Eye size={40} color="var(--text-faint)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontWeight: 600, color: '#FFFFFF' }}>Upload a PNG/JPG/WebP image</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Or click one of the real PNG test presets above
                </div>
              </label>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <label className="btn-secondary" style={{ padding: '8px 14px', fontSize: '0.82rem', cursor: 'pointer' }}>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileSelect} style={{ display: 'none' }} />
              Choose Custom Image
            </label>

            <button
              className="btn-primary"
              onClick={handleRunInference}
              disabled={isInferring || !selectedFile}
            >
              <Zap size={16} /> {isInferring ? 'Running SAM 3 Engine...' : 'Run SAM 3 Prediction'}
            </button>
          </div>
        </div>

        {/* Scorecard */}
        <div className="fintech-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <h4 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: '14px' }}>
            Classification & Mask Analysis
          </h4>

          {predictionResult ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}>
              {predictionResult.usedFallback && (
                <div style={{
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  color: '#FCD34D',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}>
                  <AlertTriangle size={16} />
                  <span>ML Engine offline — degraded fallback result shown.</span>
                </div>
              )}

              <div style={{
                background: 'rgba(15, 23, 42, 0.6)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '16px',
                textAlign: 'center',
              }}>
                <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600 }}>
                  Predicted Classification
                </span>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#FFFFFF', marginTop: '4px' }}>
                  {predictionResult.categoryName}
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--emerald-accent)', fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
                  {predictionResult.modelVersion}
                </div>
              </div>

              {/* Latency & Real Mask IoU */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ background: 'rgba(15, 23, 42, 0.4)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={12} /> Latency
                  </div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                    {predictionResult.inferenceTimeMs} ms
                  </div>
                </div>

                <div style={{ background: 'rgba(15, 23, 42, 0.4)', padding: '10px', borderRadius: '10px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Predicted Mask IoU</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--cyan-accent)' }}>
                    {predictionResult.maskIoU !== null && predictionResult.maskIoU !== undefined
                      ? predictionResult.maskIoU.toFixed(3)
                      : 'N/A'}
                  </div>
                </div>
              </div>

              {/* Real Class Probability Breakdown */}
              {probEntries.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                    CLASS PROBABILITIES
                  </div>
                  {probEntries.map(([label, score]) => (
                    <div key={label}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: '3px' }}>
                        <span>{label}</span>
                        <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--emerald-accent)' }}>
                          {(score * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div style={{ height: '5px', background: 'rgba(255,255,255,0.07)', borderRadius: '999px', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${score * 100}%`, background: 'linear-gradient(90deg, #10B981, #06B6D4)' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Mask Overlay Controls */}
              <div style={{ marginTop: 'auto', paddingTop: '12px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1 }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Opacity:</span>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={maskOpacity}
                    onChange={(e) => setMaskOpacity(Number(e.target.value))}
                    style={{ width: '90px' }}
                  />
                </div>
                <button
                  className="btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                  onClick={() => setShowMask(!showMask)}
                >
                  {showMask ? 'Hide Mask' : 'Show Mask'}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ margin: 'auto', textAlign: 'center', padding: '40px 10px', color: 'var(--text-faint)' }}>
              <Zap size={34} style={{ margin: '0 auto 10px', opacity: 0.5 }} />
              <div>Awaiting inference execution.</div>
              <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                Select an image and click "Run SAM 3 Prediction".
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Audit History from Backend */}
      <div className="fintech-card">
        <h4 style={{ fontSize: '1.05rem', fontWeight: 800, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <History size={17} color="var(--cyan-accent)" />
          Recent Inference Audit Log
        </h4>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '8px 12px' }}>Preview</th>
                <th style={{ padding: '8px 12px' }}>Category</th>
                <th style={{ padding: '8px 12px' }}>Confidence</th>
                <th style={{ padding: '8px 12px' }}>Latency</th>
                <th style={{ padding: '8px 12px' }}>Model</th>
                <th style={{ padding: '8px 12px' }}>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {history.length > 0 ? (
                history.map((item) => (
                  <tr key={item.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                    <td style={{ padding: '8px 12px' }}>
                      <img
                        src={resolveAssetUrl(item.imageUrl)}
                        alt="Pred"
                        style={{ width: '48px', height: '34px', objectFit: 'cover', borderRadius: '6px' }}
                      />
                    </td>
                    <td style={{ padding: '8px 12px', fontWeight: 600 }}>{item.predictedCategoryName}</td>
                    <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)', color: 'var(--emerald-accent)' }}>
                      {(item.confidenceScore * 100).toFixed(1)}%
                    </td>
                    <td style={{ padding: '8px 12px', fontFamily: 'var(--font-mono)' }}>{item.inferenceTimeMs} ms</td>
                    <td style={{ padding: '8px 12px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{item.modelVersion}</td>
                    <td style={{ padding: '8px 12px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {new Date(item.createdAtUtc).toLocaleString()}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-faint)' }}>
                    No inference predictions recorded yet.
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
