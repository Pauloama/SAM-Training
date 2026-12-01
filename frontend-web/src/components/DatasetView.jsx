import React, { useState, useEffect, useCallback } from 'react';
import {
  UploadCloud, Plus, Trash2, Filter, Image as ImageIcon,
  Sparkles, ChevronLeft, ChevronRight, Crosshair
} from 'lucide-react';
import { api, resolveAssetUrl } from '../services/api';
import { generateFintechSamplePng } from '../utils/canvasSampleGenerator';

export default function DatasetView({ categories, onRefresh, notify }) {
  const [selectedCategory, setSelectedCategory] = useState(categories[0]?.id || '');
  const [selectedSplit, setSelectedSplit] = useState(0);
  const [filesToUpload, setFilesToUpload] = useState([]);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [bbox, setBbox] = useState([0.12, 0.15, 0.88, 0.85]); // normalized [x1, y1, x2, y2]
  const [dragStart, setDragStart] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Server-side pagination + filters
  const [page, setPage] = useState(1);
  const [pageSize] = useState(12);
  const [filterCat, setFilterCat] = useState('all');
  const [filterSplit, setFilterSplit] = useState('all');
  const [pagedData, setPagedData] = useState({ items: [], totalCount: 0, totalPages: 1 });
  const [isLoadingPage, setIsLoadingPage] = useState(false);

  // New Category Modal
  const [showCatModal, setShowCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatColor, setNewCatColor] = useState('#10B981');
  const [isCreatingCat, setIsCreatingCat] = useState(false);

  // Fix initial empty category when categories load asynchronously
  useEffect(() => {
    if (!selectedCategory && categories.length > 0) {
      setSelectedCategory(categories[0].id);
    }
  }, [categories, selectedCategory]);

  // Clean up object URL when files change
  useEffect(() => {
    if (filesToUpload.length > 0) {
      const url = URL.createObjectURL(filesToUpload[0]);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreviewUrl(null);
  }, [filesToUpload]);

  const fetchPagedImages = useCallback(async () => {
    setIsLoadingPage(true);
    try {
      const data = await api.getImages({
        page,
        pageSize,
        categoryId: filterCat !== 'all' ? filterCat : undefined,
        split: filterSplit !== 'all' ? filterSplit : undefined,
      });
      setPagedData(data || { items: [], totalCount: 0, totalPages: 1 });
    } catch (err) {
      notify(err.message || 'Failed to load dataset images.', 'error');
    } finally {
      setIsLoadingPage(false);
    }
  }, [page, pageSize, filterCat, filterSplit, notify]);

  useEffect(() => {
    fetchPagedImages();
  }, [fetchPagedImages]);

  const handleFilesSelected = (fileList) => {
    const valid = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml');
    if (valid.length === 0) {
      notify('Please select valid raster images (PNG, JPEG, or WebP). SVG files are blocked for security.', 'error');
      return;
    }
    setFilesToUpload(valid);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDraggingFile(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files?.length) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  // Interactive Bounding Box annotation on preview image
  const handleBoxMouseDown = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDragStart({ x, y });
  };

  const handleBoxMouseUp = (e) => {
    if (!dragStart) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const x1 = Number(Math.min(dragStart.x, x).toFixed(3));
    const y1 = Number(Math.min(dragStart.y, y).toFixed(3));
    const x2 = Number(Math.max(dragStart.x, x).toFixed(3));
    const y2 = Number(Math.max(dragStart.y, y).toFixed(3));
    if (x2 - x1 > 0.05 && y2 - y1 > 0.05) {
      setBbox([x1, y1, x2, y2]);
    }
    setDragStart(null);
  };

  const handleUpload = async () => {
    if (!filesToUpload.length || !selectedCategory) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      filesToUpload.forEach((f) => formData.append('files', f));
      formData.append('categoryId', selectedCategory);
      formData.append('split', selectedSplit);
      formData.append('source', 0); // Web
      formData.append('boundingBoxJson', JSON.stringify(bbox));

      await api.uploadImages(formData);
      notify(`Deposited ${filesToUpload.length} validated image(s) into dataset.`, 'success');
      setFilesToUpload([]);
      setPage(1);
      await fetchPagedImages();
      onRefresh();
    } catch (err) {
      notify('Upload failed: ' + err.message, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.deleteImage(id);
      notify('Asset deleted from dataset.', 'info');
      await fetchPagedImages();
      onRefresh();
    } catch (err) {
      notify('Failed to delete image: ' + err.message, 'error');
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setIsCreatingCat(true);
    try {
      const created = await api.createCategory({
        name: newCatName.trim(),
        code: newCatCode.trim() || undefined,
        colorHex: newCatColor,
        description: 'Custom fintech asset category',
      });
      setShowCatModal(false);
      setNewCatName('');
      setNewCatCode('');
      setSelectedCategory(created.id);
      notify(`Category "${created.name}" created.`, 'success');
      onRefresh();
    } catch (err) {
      notify('Failed to create category: ' + err.message, 'error');
    } finally {
      setIsCreatingCat(false);
    }
  };

  // Seed REAL raster PNG samples using HTML5 Canvas (passes magic-byte validation + Pillow/PyTorch!)
  const handleSeedSamples = async () => {
    if (!categories.length) {
      notify('No categories loaded yet.', 'error');
      return;
    }
    setIsUploading(true);
    try {
      const sampleDefs = [
        { fileName: 'Nubank_Violet_Card.png', cat: 'Credit Card', primaryColor: '#8A05BE', accentColor: '#C084FC', title: 'NUBANK PLATINUM', subtitle: 'CREDIT CARD • 5162 ****', shape: 'card', split: 0 },
        { fileName: 'Visa_Infinite_Black.png', cat: 'Credit Card', primaryColor: '#1E293B', accentColor: '#10B981', title: 'VISA INFINITE', subtitle: 'BLACK CARD • 4012 ****', shape: 'card', split: 1 },
        { fileName: 'Driver_License_CNH.png', cat: 'Identity Document (RG/CNH)', primaryColor: '#065F46', accentColor: '#34D399', title: 'CNH BRASIL KYC', subtitle: 'CARTEIRA NACIONAL', shape: 'id', split: 0 },
        { fileName: 'RG_Civil_Document.png', cat: 'Identity Document (RG/CNH)', primaryColor: '#0E7490', accentColor: '#22D3EE', title: 'REGISTRO GERAL', subtitle: 'IDENTIDADE CIVIL', shape: 'id', split: 1 },
        { fileName: 'Supermarket_Receipt_NFC.png', cat: 'Fiscal Invoice / Receipt', primaryColor: '#475569', accentColor: '#94A3B8', title: 'NOTA FISCAL NFC-e', subtitle: 'DANFE CUPOM FISCAL', shape: 'receipt', split: 0 },
        { fileName: 'Invoice_Tax_Slip_DANFE.png', cat: 'Fiscal Invoice / Receipt', primaryColor: '#4338CA', accentColor: '#818CF8', title: 'FATURA DANFE', subtitle: 'COMPROVANTE TRIBUTARIO', shape: 'receipt', split: 1 },
        { fileName: 'Banknote_100_Reais.png', cat: 'Banknote / Currency', primaryColor: '#0369A1', accentColor: '#38BDF8', title: 'R$ 100 REAIS', subtitle: 'BANCO CENTRAL DO BRASIL', shape: 'banknote', split: 0 },
        { fileName: 'Banknote_50_Reais.png', cat: 'Banknote / Currency', primaryColor: '#C2410C', accentColor: '#FB923C', title: 'R$ 50 REAIS', subtitle: 'CEDULA MONETARIA', shape: 'banknote', split: 1 },
        { fileName: 'Check_Signature_Bank.png', cat: 'Contract Signature Check', primaryColor: '#9D174D', accentColor: '#F472B6', title: 'CHEQUE ASSINADO', subtitle: 'VERIFICACAO ASSINATURA', shape: 'signature', split: 0 },
      ];

      for (const item of sampleDefs) {
        const catObj = categories.find((c) => c.name === item.cat) || categories[0];
        const pngFile = await generateFintechSamplePng(item);
        const formData = new FormData();
        formData.append('files', pngFile);
        formData.append('categoryId', catObj.id);
        formData.append('split', item.split);
        formData.append('source', 0);
        formData.append('boundingBoxJson', JSON.stringify([0.12, 0.15, 0.88, 0.85]));
        await api.uploadImages(formData);
      }

      notify('Seeded 9 real PNG fintech assets across Train & Validation splits!', 'success');
      setPage(1);
      await fetchPagedImages();
      onRefresh();
    } catch (err) {
      notify('Error seeding PNG samples: ' + err.message, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div>
      {/* Upload & Deposit Card */}
      <div className="fintech-card" style={{ marginBottom: '28px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800 }}>Deposit & Tag Fintech Images</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              Drag-and-drop PNG/JPG/WebP images, draw optional SAM bounding-box prompts, and assign category tags.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              className="btn-secondary"
              onClick={handleSeedSamples}
              disabled={isUploading}
            >
              <Sparkles size={16} color="var(--emerald-accent)" /> Auto-Seed Real PNG Samples
            </button>
            <button className="btn-secondary" onClick={() => setShowCatModal(true)}>
              <Plus size={16} /> New Category
            </button>
          </div>
        </div>

        <div className="responsive-two-col">
          {/* Dropzone + Interactive Bounding Box Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label
              className="dropzone"
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              style={{
                display: 'block',
                borderColor: isDraggingFile ? 'var(--emerald-accent)' : undefined,
                background: isDraggingFile ? 'rgba(16, 185, 129, 0.08)' : undefined,
              }}
            >
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleFilesSelected(e.target.files)}
                style={{ display: 'none' }}
              />
              <UploadCloud size={36} color="var(--emerald-accent)" style={{ margin: '0 auto 10px' }} />
              <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#FFFFFF' }}>
                {filesToUpload.length > 0
                  ? `${filesToUpload.length} raster image(s) queued for deposit`
                  : 'Click or drag & drop PNG/JPG/WebP images here'}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                Validated by server-side magic bytes (real width/height extracted automatically)
              </div>
            </label>

            {previewUrl && (
              <div style={{ background: '#070A10', borderRadius: '12px', padding: '12px', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Crosshair size={14} color="var(--cyan-accent)" /> Drag on preview to set SAM Bounding Box prompt
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--cyan-accent)' }}>
                    [{bbox.join(', ')}]
                  </span>
                </div>
                <div
                  onMouseDown={handleBoxMouseDown}
                  onMouseUp={handleBoxMouseUp}
                  style={{ position: 'relative', display: 'inline-block', width: '100%', cursor: 'crosshair', userSelect: 'none' }}
                >
                  <img
                    src={previewUrl}
                    alt="Upload Preview"
                    draggable={false}
                    style={{ width: '100%', maxHeight: '200px', objectFit: 'contain', display: 'block' }}
                  />
                  <div style={{
                    position: 'absolute',
                    left: `${bbox[0] * 100}%`,
                    top: `${bbox[1] * 100}%`,
                    width: `${(bbox[2] - bbox[0]) * 100}%`,
                    height: `${(bbox[3] - bbox[1]) * 100}%`,
                    border: '2px solid var(--cyan-accent)',
                    background: 'rgba(6, 182, 212, 0.14)',
                    pointerEvents: 'none',
                  }} />
                </div>
              </div>
            )}
          </div>

          {/* Tagging Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>
                Assigned Category Target:
              </label>
              <select
                className="fintech-select"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code || 'CAT'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>
                Dataset Partition Split:
              </label>
              <select
                className="fintech-select"
                value={selectedSplit}
                onChange={(e) => setSelectedSplit(Number(e.target.value))}
              >
                <option value={0}>Training Set (80% Default)</option>
                <option value={1}>Validation Set (20% Default)</option>
                <option value={2}>Test Evaluation Set</option>
              </select>
            </div>

            <button
              className="btn-primary"
              style={{ marginTop: 'auto', justifyContent: 'center' }}
              onClick={handleUpload}
              disabled={isUploading || filesToUpload.length === 0 || !selectedCategory}
            >
              {isUploading ? 'Depositing...' : `Deposit ${filesToUpload.length} Asset(s)`}
            </button>
          </div>
        </div>
      </div>

      {/* Filter & Pagination Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <Filter size={18} color="var(--text-muted)" />
          <select
            className="fintech-select"
            style={{ width: '220px', padding: '6px 12px', fontSize: '0.82rem' }}
            value={filterCat}
            onChange={(e) => { setFilterCat(e.target.value); setPage(1); }}
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.imageCount})</option>
            ))}
          </select>

          <select
            className="fintech-select"
            style={{ width: '170px', padding: '6px 12px', fontSize: '0.82rem' }}
            value={filterSplit}
            onChange={(e) => { setFilterSplit(e.target.value); setPage(1); }}
          >
            <option value="all">All Splits</option>
            <option value="Train">Train Set</option>
            <option value="Validation">Validation Set</option>
            <option value="Test">Test Set</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            {pagedData.totalCount} total • Page {page} / {Math.max(pagedData.totalPages || 1, 1)}
          </span>
          <button
            className="btn-secondary"
            style={{ padding: '6px 10px' }}
            disabled={page <= 1 || isLoadingPage}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="btn-secondary"
            style={{ padding: '6px 10px' }}
            disabled={page >= (pagedData.totalPages || 1) || isLoadingPage}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      {/* Images Grid */}
      {pagedData.items.length > 0 ? (
        <div className="dataset-grid">
          {pagedData.items.map((img) => (
            <div key={img.id} className="dataset-card">
              <img
                src={resolveAssetUrl(img.url)}
                alt={img.originalFileName}
                className="dataset-thumb"
                loading="lazy"
              />
              <div style={{ padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '6px' }}>
                  <span
                    className="badge"
                    style={{
                      background: `${img.categoryColor}22`,
                      color: img.categoryColor,
                      border: `1px solid ${img.categoryColor}44`,
                      maxWidth: '145px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {img.categoryName}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' }}>
                    {img.split}
                  </span>
                </div>

                <div style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}>
                  {img.originalFileName}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {img.width}x{img.height} • {(img.fileSizeBytes / 1024).toFixed(1)} KB
                  </span>
                  <button
                    onClick={() => handleDelete(img.id)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--rose-accent)', cursor: 'pointer', padding: '4px' }}
                    title="Delete image"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="fintech-card" style={{ textAlign: 'center', padding: '56px 20px' }}>
          <ImageIcon size={46} color="var(--text-faint)" style={{ margin: '0 auto 14px' }} />
          <h4 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '6px' }}>Dataset Repository Empty</h4>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: '430px', margin: '0 auto 20px' }}>
            Upload PNG/JPG/WebP assets or click "Auto-Seed Real PNG Samples" to generate realistic raster images for SAM 3 fine-tuning.
          </p>
          <button className="btn-primary" onClick={handleSeedSamples} disabled={isUploading}>
            <Sparkles size={16} /> Auto-Seed Real PNG Samples
          </button>
        </div>
      )}

      {/* New Category Modal */}
      {showCatModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100,
        }}>
          <div className="fintech-card" style={{ width: '420px', maxWidth: '90%' }}>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '16px' }}>Create Fintech Category</h3>
            <form onSubmit={handleCreateCategory} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Category Name:
                </label>
                <input
                  type="text"
                  className="fintech-input"
                  placeholder="e.g. Bank Statement (Extrato)"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Identifier Code:
                </label>
                <input
                  type="text"
                  className="fintech-input"
                  placeholder="e.g. FIN-EXT-06"
                  value={newCatCode}
                  onChange={(e) => setNewCatCode(e.target.value)}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                  Color Accent:
                </label>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <input
                    type="color"
                    value={newCatColor}
                    onChange={(e) => setNewCatColor(e.target.value)}
                    style={{ background: 'none', border: 'none', width: '36px', height: '36px', cursor: 'pointer' }}
                  />
                  <input
                    type="text"
                    className="fintech-input"
                    value={newCatColor}
                    onChange={(e) => setNewCatColor(e.target.value)}
                    style={{ fontFamily: 'var(--font-mono)' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowCatModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={isCreatingCat}>
                  {isCreatingCat ? 'Creating...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
