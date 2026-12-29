import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  getImgbbApiKey,
  uploadReceiptToImgBB,
  scanQrFromFile,
  decodeQrFromCanvas,
  parseQrReceiptInfo,
  buildQrImageUrl,
  formatMoney,
} from './receiptUtils';

const ITEMS_COL = 'shopping_items_v2';
const FOLDERS_COL = 'shopping_folders_v2';
const RECEIPTS_COL = 'shopping_receipts_v2';

const DEFAULT_FOLDER_NAME = 'Жаңы жылдык соода';
const DEFAULT_FOLDER_ICON = '🛒';

const EMOJI_OPTIONS = ['🛒', '🎉', '📦', '🏠', '🛍️', '📝', '🍎', '🥩', '🥤', '🧹', '🎁', '⭐'];

const INITIAL_ITEMS = [
  'Колбаса',
  'Горох',
  'Кукуруза',
  'Жумуртка',
  'Майонез',
  'Фунчоза',
  'Болгар калемпири (болгарский перец)',
  'Сабиз',
  'Кызылча',
  'Шекер — 4 кг',
  'Помидор',
  'Бадыраң',
  'Көк чөп (зелень)',
  'Мандарин',
  'Алма',
  'Сыр',
  'Сметана — 1 литр',
  'Пияз',
  'Суусундуктар (напитки)',
  'Киви',
  'Ананас',
  'Туздалган бадыраң (банкадагы)',
  'Ашкабак (тыква)',
  'Окорачка',
  'Чеснок',
  'Самсынын камыры (тесто)',
];

export default function App() {
  const [folders, setFolders] = useState([]);
  const [items, setItems] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [activeFolder, setActiveFolder] = useState(null);
  const [activeTab, setActiveTab] = useState('folders'); // folders | receipts | stats | settings
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIcon, setNewFolderIcon] = useState('🛒');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');

  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState('');
  const [qrData, setQrData] = useState('');
  const [qrInfo, setQrInfo] = useState({ url: '', raw: '', suggestedTotal: null, suggestedStore: '' });
  const [storeName, setStoreName] = useState('');
  const [useManualTotal, setUseManualTotal] = useState(false);
  const [manualTotal, setManualTotal] = useState('');
  const [lineRows, setLineRows] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [receiptError, setReceiptError] = useState('');

  const [liveScannerOpen, setLiveScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [viewingReceipt, setViewingReceipt] = useState(null);
  const [imgbbKeyInput, setImgbbKeyInput] = useState(() => getImgbbApiKey());
  const fileInputRef = useRef(null);

  const showToast = (msg) => {
    setToastMsg(msg);
    window.clearTimeout(window.__toastTimer);
    window.__toastTimer = window.setTimeout(() => setToastMsg(''), 2400);
  };

  useEffect(() => {
    const foldersRef = collection(db, FOLDERS_COL);
    const itemsRef = collection(db, ITEMS_COL);
    const receiptsRef = collection(db, RECEIPTS_COL);

    let foldersLoaded = false;
    let itemsLoaded = false;
    let seeding = false;
    let latestFolders = [];
    let latestItems = [];

    const maybeSeed = async (curFolders, curItems) => {
      if (seeding || !foldersLoaded || !itemsLoaded) return;
      if (curFolders.length === 0 && curItems.length === 0) {
        seeding = true;
        try {
          const batch = writeBatch(db);
          const folderDoc = doc(foldersRef);
          batch.set(folderDoc, {
            name: DEFAULT_FOLDER_NAME,
            icon: DEFAULT_FOLDER_ICON,
            createdAt: serverTimestamp(),
          });

          INITIAL_ITEMS.forEach((label) => {
            const itemDoc = doc(itemsRef);
            batch.set(itemDoc, {
              label,
              folderId: folderDoc.id,
              folderName: DEFAULT_FOLDER_NAME,
              checked: false,
              createdAt: serverTimestamp(),
            });
          });
          await batch.commit();
        } catch (err) {
          console.error(err);
          setErrorMsg('Баштапкы папканы жүктөөдө ката. Firestore Rules текшер.');
        } finally {
          seeding = false;
        }
      }
    };

    const unsubFolders = onSnapshot(
      foldersRef,
      (snap) => {
        foldersLoaded = true;
        latestFolders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        latestFolders.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
        setFolders(latestFolders);
        maybeSeed(latestFolders, latestItems);
      },
      (err) => {
        console.error(err);
        setErrorMsg('Папкаларды окууда ката. Firestore Rules текшер.');
        setLoading(false);
      }
    );

    const unsubItems = onSnapshot(
      itemsRef,
      (snap) => {
        itemsLoaded = true;
        latestItems = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        latestItems.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
        setItems(latestItems);
        setLoading(false);
        maybeSeed(latestFolders, latestItems);
      },
      (err) => {
        console.error(err);
        setErrorMsg('Товарларды окууда ката. Firestore Rules текшер.');
        setLoading(false);
      }
    );

    const unsubReceipts = onSnapshot(
      receiptsRef,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setReceipts(list);
      },
      (err) => {
        console.error(err);
      }
    );

    return () => {
      unsubFolders();
      unsubItems();
      unsubReceipts();
    };
  }, []);

  useEffect(() => {
    if (!liveScannerOpen) return;

    let cancelled = false;
    let rafId = null;

    const stopStream = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      setScannerError('');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const canvas = document.createElement('canvas');
        const tick = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const found = decodeQrFromCanvas(canvas);
              if (found) {
                applyQrResult(found);
                stopStream();
                setLiveScannerOpen(false);
                showToast('QR-код табылды ✓');
                return;
              }
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        console.error(err);
        setScannerError('Камерага уруксат берилген жок же жеткиликсиз. Сүрөт аркылуу жүктө.');
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [liveScannerOpen]);

  const applyQrResult = (rawQr) => {
    const info = parseQrReceiptInfo(rawQr);
    setQrData(info.raw);
    setQrInfo(info);
    if (info.suggestedStore && !storeName.trim()) {
      setStoreName(info.suggestedStore);
    }
    if (info.suggestedTotal !== null) {
      setUseManualTotal(true);
      setManualTotal(String(info.suggestedTotal));
    }
  };

  const getFolderItems = (folder) => items.filter((i) => i.folderId === folder.id);
  const getFolderReceipts = (folder) => receipts.filter((r) => r.folderId === folder.id);

  const totalReceiptsSum = useMemo(() => {
    return receipts.reduce((acc, r) => acc + (Number(r.total) || 0), 0);
  }, [receipts]);

  const handleAddFolder = async (e) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    try {
      await addDoc(collection(db, FOLDERS_COL), {
        name: trimmed,
        icon: newFolderIcon,
        createdAt: serverTimestamp(),
      });
      setNewFolderName('');
      setNewFolderIcon('🛒');
      setFolderModalOpen(false);
      showToast('Папка түзүлдү');
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteFolder = async (e, folder) => {
    e.stopPropagation();
    const ok = window.confirm(`"${folder.name}" папкасын ичиндеги товарлары менен өчүрөсүңбү?`);
    if (!ok) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, FOLDERS_COL, folder.id));
      getFolderItems(folder).forEach((i) => batch.delete(doc(db, ITEMS_COL, i.id)));
      getFolderReceipts(folder).forEach((r) => batch.delete(doc(db, RECEIPTS_COL, r.id)));
      await batch.commit();
      if (activeFolder?.id === folder.id) setActiveFolder(null);
      showToast('Папка өчүрүлдү');
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    const trimmed = newItemName.trim();
    if (!trimmed || !activeFolder) return;
    try {
      await addDoc(collection(db, ITEMS_COL), {
        label: trimmed,
        folderId: activeFolder.id,
        folderName: activeFolder.name,
        checked: false,
        createdAt: serverTimestamp(),
      });
      setNewItemName('');
      setItemModalOpen(false);
      showToast('Товар кошулду');
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggle = async (item) => {
    try {
      await updateDoc(doc(db, ITEMS_COL, item.id), { checked: !item.checked });
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteItem = async (e, id) => {
    e.stopPropagation();
    try {
      await deleteDoc(doc(db, ITEMS_COL, id));
    } catch (err) {
      console.error(err);
    }
  };

  const openReceiptModal = (folderItems = []) => {
    const initialRows = folderItems.map((it, idx) => ({
      id: `${it.id || idx}-${Math.random().toString(36).slice(2, 6)}`,
      label: it.label,
      price: '',
    }));
    setLineRows(initialRows.length ? initialRows : [{ id: 'row-1', label: '', price: '' }]);
    setStoreName('');
    setQrData('');
    setQrInfo({ url: '', raw: '', suggestedTotal: null, suggestedStore: '' });
    setUseManualTotal(false);
    setManualTotal('');
    setReceiptFile(null);
    setReceiptPreview('');
    setReceiptError('');
    setReceiptModalOpen(true);
  };

  const handleReceiptFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReceiptError('');
    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));

    const foundQr = await scanQrFromFile(file);
    if (foundQr) {
      applyQrResult(foundQr);
      showToast('Сүрөттөн QR табылды ✓');
    } else {
      setQrData('');
      setQrInfo({ url: '', raw: '', suggestedTotal: null, suggestedStore: '' });
    }
  };

  const updateRow = (id, field, value) => {
    setLineRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const addRow = () => {
    setLineRows((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, label: '', price: '' },
    ]);
  };

  const removeRow = (id) => {
    setLineRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const rowsTotal = useMemo(() => {
    return lineRows.reduce((sum, r) => sum + (parseFloat(r.price) || 0), 0);
  }, [lineRows]);

  const computedTotal = useManualTotal ? parseFloat(manualTotal) || 0 : rowsTotal;

  const handleSaveReceipt = async (e) => {
    e.preventDefault();
    const targetFolder = activeFolder || folders[0];
    if (!targetFolder) {
      setReceiptError('Алгач жок дегенде 1 папка түз.');
      return;
    }
    setReceiptError('');
    setUploading(true);

    try {
      let uploaded = null;
      if (receiptFile) {
        uploaded = await uploadReceiptToImgBB(receiptFile);
      }

      const cleanLines = lineRows
        .map((r) => ({
          label: r.label.trim(),
          price: parseFloat(r.price) || 0,
        }))
        .filter((r) => r.label.length > 0);

      const finalTotal = useManualTotal ? parseFloat(manualTotal) || 0 : rowsTotal;

      const docData = {
        folderId: targetFolder.id,
        folderName: targetFolder.name,
        storeName: storeName.trim() || 'Дүкөн',
        imageUrl: uploaded?.displayUrl || uploaded?.url || '',
        deleteUrl: uploaded?.deleteUrl || '',
        qrData: qrData.trim(),
        qrUrl: qrInfo.url || '',
        lines: cleanLines,
        total: finalTotal,
        createdAt: serverTimestamp(),
      };

      const savedRef = await addDoc(collection(db, RECEIPTS_COL), docData);
      setReceiptModalOpen(false);
      setViewingReceipt({ id: savedRef.id, ...docData });
      showToast('Чек сакталды');
    } catch (err) {
      console.error(err);
      setReceiptError(err?.message || 'Чекти сактоодо ката чыкты.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteReceipt = async (rec) => {
    const ok = window.confirm(`"${rec.storeName || 'Чек'}" чегин өчүрөсүңбү?`);
    if (!ok) return;
    try {
      await deleteDoc(doc(db, RECEIPTS_COL, rec.id));
      if (viewingReceipt?.id === rec.id) setViewingReceipt(null);
      showToast('Чек өчүрүлдү');
    } catch (err) {
      console.error(err);
    }
  };

  const handleCopyQr = async (text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('QR текст көчүрүлдү');
    } catch {
      showToast('Көчүрүү мүмкүн болгон жок');
    }
  };

  const handleSaveImgbbKey = (e) => {
    e.preventDefault();
    localStorage.setItem('imgbb_api_key', imgbbKeyInput.trim());
    showToast('ImgBB ачкычы сакталды');
  };

  const totalItems = items.length;
  const totalDone = items.filter((i) => i.checked).length;
  const totalPercent = totalItems > 0 ? Math.round((totalDone / totalItems) * 100) : 0;

  const activeFolderItems = useMemo(() => {
    if (!activeFolder) return [];
    return getFolderItems(activeFolder);
  }, [items, activeFolder]);

  const activeFolderReceipts = useMemo(() => {
    if (!activeFolder) return [];
    return getFolderReceipts(activeFolder);
  }, [receipts, activeFolder]);

  const filteredItems = useMemo(() => {
    return activeFolderItems.filter((item) => {
      if (filter === 'pending') return !item.checked;
      if (filter === 'done') return item.checked;
      return true;
    });
  }, [activeFolderItems, filter]);

  const folderDone = activeFolderItems.filter((i) => i.checked).length;
  const folderTotal = activeFolderItems.length;
  const folderPercent = folderTotal > 0 ? Math.round((folderDone / folderTotal) * 100) : 0;
  const allDoneInFolder = folderTotal > 0 && folderDone === folderTotal;

  const folderStats = useMemo(() => {
    return folders.map((f) => {
      const fItems = getFolderItems(f);
      const fReceipts = getFolderReceipts(f);
      const sum = fReceipts.reduce((s, r) => s + (Number(r.total) || 0), 0);
      const done = fItems.filter((i) => i.checked).length;
      return {
        id: f.id,
        name: f.name,
        icon: f.icon || '📁',
        done,
        total: fItems.length,
        receiptsCount: fReceipts.length,
        sum,
      };
    });
  }, [folders, items, receipts]);

  const switchNav = (tab) => {
    setActiveTab(tab);
    if (tab !== 'folders') {
      setActiveFolder(null);
    }
  };

  return (
    <div className="app-layout">
      {/* Desktop Sidebar Navigation */}
      <aside className="desktop-sidebar">
        <div className="brand-box">
          <div className="brand-mark">🛒</div>
          <div>
            <strong>Соода v4.1</strong>
            <span>QR Чек & Эсеп</span>
          </div>
        </div>

        <nav className="side-nav">
          <button
            className={`side-item ${activeTab === 'folders' ? 'active' : ''}`}
            onClick={() => switchNav('folders')}
          >
            <span>📁</span> Папкалар
          </button>
          <button
            className={`side-item ${activeTab === 'receipts' ? 'active' : ''}`}
            onClick={() => switchNav('receipts')}
          >
            <span>🧾</span> Чектер <small>{receipts.length}</small>
          </button>
          <button
            className={`side-item ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => switchNav('stats')}
          >
            <span>📊</span> Эсеп-кысап
          </button>
          <button
            className={`side-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => switchNav('settings')}
          >
            <span>⚙️</span> Жөндөөлөр
          </button>
        </nav>

        <div className="side-summary">
          <span>Жалпы чыгым</span>
          <strong>{formatMoney(totalReceiptsSum)}</strong>
          <small>{totalDone} / {totalItems} товар алынды</small>
        </div>

        <button
          className="side-cta"
          onClick={() => (activeFolder ? setItemModalOpen(true) : setFolderModalOpen(true))}
        >
          + {activeFolder ? 'Жаңы товар' : 'Жаңы папка'}
        </button>
        <button
          className="side-cta secondary"
          onClick={() => openReceiptModal(activeFolder ? activeFolderItems : [])}
        >
          📷 QR Скан / Чек
        </button>
      </aside>

      {/* Main Content Shell */}
      <div className="app-shell">
        <header className="top-bar">
          {activeFolder ? (
            <>
              <div className="bar-row">
                <button
                  className="back-btn"
                  onClick={() => {
                    setActiveFolder(null);
                    setFilter('all');
                  }}
                >
                  <span className="back-arrow">‹</span> Папкалар
                </button>
                <div className="header-actions">
                  <button className="mini-action" onClick={() => openReceiptModal(activeFolderItems)}>
                    🧾 Чек
                  </button>
                  <div className="pill-counter">
                    {folderDone} / {folderTotal}
                  </div>
                </div>
              </div>

              <div className="folder-hero">
                <div className="hero-icon">{activeFolder.icon || '📁'}</div>
                <div className="hero-text">
                  <h1>{activeFolder.name}</h1>
                  <p>{folderPercent}% алынды</p>
                </div>
              </div>

              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${folderPercent}%` }} />
              </div>

              <div className="segmented">
                {[
                  { key: 'all', label: 'Баары' },
                  { key: 'pending', label: 'Алына элек' },
                  { key: 'done', label: 'Алынды' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    className={`seg-btn ${filter === tab.key ? 'active' : ''}`}
                    onClick={() => setFilter(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="bar-row">
                <div>
                  <h1 className="main-title">
                    {activeTab === 'folders' && 'Соода тизмеси'}
                    {activeTab === 'receipts' && 'Чектер архиви'}
                    {activeTab === 'stats' && 'Эсеп-кысап'}
                    {activeTab === 'settings' && 'Жөндөөлөр'}
                  </h1>
                  <p className="main-subtitle">
                    {activeTab === 'folders' && 'Папкалар & QR Чектер'}
                    {activeTab === 'receipts' && `${receipts.length} сакталган чек`}
                    {activeTab === 'stats' && `Жалпы: ${formatMoney(totalReceiptsSum)}`}
                    {activeTab === 'settings' && 'ImgBB булут сактагычы'}
                  </p>
                </div>
                <div className="pill-counter">
                  {activeTab === 'folders' ? `${folders.length} папка` : formatMoney(totalReceiptsSum)}
                </div>
              </div>

              {activeTab === 'folders' && (
                <div className="summary-card">
                  <div className="summary-info">
                    <span>Жалпы алынды</span>
                    <strong>
                      {totalDone} / {totalItems} товар
                    </strong>
                  </div>
                  <div className="progress-track dark">
                    <div className="progress-fill light" style={{ width: `${totalPercent}%` }} />
                  </div>
                </div>
              )}
            </>
          )}
        </header>

        <main className="content">
          {toastMsg && <div className="toast-box">{toastMsg}</div>}
          {errorMsg && <div className="alert-box">{errorMsg}</div>}

          {loading ? (
            <div className="state-box">
              <div className="spinner" />
              <p>Жүктөлүүдө...</p>
            </div>
          ) : activeFolder ? (
            <>
              {allDoneInFolder && (
                <div className="finish-banner">
                  <div>
                    <strong>Алып бүттүңүз! Чекти тиркеңиз 🎉</strong>
                    <p>QR скан кыл же сүрөт сал — баарын чогултуп жаңы чек чыгаралы.</p>
                  </div>
                  <button className="banner-btn" onClick={() => openReceiptModal(activeFolderItems)}>
                    Чек тиркөө
                  </button>
                </div>
              )}

              {filteredItems.length === 0 ? (
                <div className="state-box">
                  <div className="empty-emoji">🛍️</div>
                  <p>Бул бөлүмдө товар жок. Төмөндөгү «+ Товар» баскычын бас.</p>
                </div>
              ) : (
                <div className="items-list">
                  {filteredItems.map((item) => (
                    <div
                      key={item.id}
                      className={`item-card ${item.checked ? 'checked' : ''}`}
                      onClick={() => handleToggle(item)}
                    >
                      <div className="check-box">
                        {item.checked && <span className="check-mark">✓</span>}
                      </div>
                      <span className="item-label">{item.label}</span>
                      {item.checked && <span className="done-badge">Алдым</span>}
                      <button
                        className="icon-del-btn"
                        title="Өчүрүү"
                        onClick={(e) => handleDeleteItem(e, item.id)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {activeFolderReceipts.length > 0 && (
                <section className="receipts-section">
                  <h2 className="section-heading">Ушул папканын чектери</h2>
                  <div className="receipts-list">
                    {activeFolderReceipts.map((rec) => (
                      <div
                        key={rec.id}
                        className="receipt-card"
                        onClick={() => setViewingReceipt(rec)}
                      >
                        {rec.imageUrl ? (
                          <img src={rec.imageUrl} alt="Чек" className="receipt-thumb" />
                        ) : (
                          <div className="receipt-thumb-placeholder">🧾</div>
                        )}
                        <div className="receipt-card-info">
                          <strong>{rec.storeName || 'Дүкөн'}</strong>
                          <span>{formatMoney(rec.total)}</span>
                          {rec.qrData && <small className="qr-tag">QR бар</small>}
                        </div>
                        <span className="chev">›</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : activeTab === 'folders' ? (
            folders.length === 0 ? (
              <div className="state-box">
                <div className="empty-emoji">📁</div>
                <p>Папка жок. Төмөндөгү «+ Папка» баскычын бас.</p>
              </div>
            ) : (
              <div className="folders-grid">
                {folders.map((folder) => {
                  const fItems = getFolderItems(folder);
                  const fReceipts = getFolderReceipts(folder);
                  const fDone = fItems.filter((i) => i.checked).length;
                  const fTotal = fItems.length;
                  const fPct = fTotal > 0 ? Math.round((fDone / fTotal) * 100) : 0;
                  const allDone = fTotal > 0 && fDone === fTotal;

                  return (
                    <div
                      key={folder.id}
                      className={`folder-card ${allDone ? 'completed' : ''}`}
                      onClick={() => setActiveFolder(folder)}
                    >
                      <div className="folder-card-top">
                        <div className="folder-icon">{folder.icon || '📁'}</div>
                        <button
                          className="icon-del-btn"
                          title="Папканы өчүрүү"
                          onClick={(e) => handleDeleteFolder(e, folder)}
                        >
                          ✕
                        </button>
                      </div>

                      <h3 className="folder-name">{folder.name}</h3>

                      <div className="folder-meta">
                        <span>
                          {fDone} / {fTotal} товар
                        </span>
                        <span className="folder-pct">{fPct}%</span>
                      </div>

                      <div className="mini-track">
                        <div className="mini-fill" style={{ width: `${fPct}%` }} />
                      </div>

                      {fReceipts.length > 0 && (
                        <div className="receipt-pill">🧾 {fReceipts.length} чек</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : activeTab === 'receipts' ? (
            receipts.length === 0 ? (
              <div className="state-box">
                <div className="empty-emoji">🧾</div>
                <p>Азырынча чек сактала элек.</p>
              </div>
            ) : (
              <div className="receipts-list">
                {receipts.map((rec) => (
                  <div
                    key={rec.id}
                    className="receipt-card"
                    onClick={() => setViewingReceipt(rec)}
                  >
                    {rec.imageUrl ? (
                      <img src={rec.imageUrl} alt="Чек" className="receipt-thumb" />
                    ) : (
                      <div className="receipt-thumb-placeholder">🧾</div>
                    )}
                    <div className="receipt-card-info">
                      <strong>{rec.storeName || 'Дүкөн'}</strong>
                      <span>{formatMoney(rec.total)}</span>
                      <small className="muted-small">{rec.folderName || 'Папка'}</small>
                    </div>
                    <span className="chev">›</span>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === 'stats' ? (
            <div className="stats-list">
              <div className="stat-hero">
                <span>Бардык чектердин суммасы</span>
                <strong>{formatMoney(totalReceiptsSum)}</strong>
              </div>
              {folderStats.map((st) => (
                <div key={st.id} className="stat-card">
                  <div className="stat-left">
                    <span className="stat-icon">{st.icon}</span>
                    <div>
                      <strong>{st.name}</strong>
                      <small>
                        {st.done}/{st.total} товар • {st.receiptsCount} чек
                      </small>
                    </div>
                  </div>
                  <strong className="stat-sum">{formatMoney(st.sum)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <form className="settings-card" onSubmit={handleSaveImgbbKey}>
              <label className="input-label">ImgBB API ачкычы</label>
              <input
                type="text"
                className="custom-input"
                value={imgbbKeyInput}
                onChange={(e) => setImgbbKeyInput(e.target.value)}
              />
              <button type="submit" className="action-btn primary">
                Сактоо
              </button>
            </form>
          )}
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="mobile-bottom-nav">
          <button
            className={`nav-tab ${activeTab === 'folders' ? 'active' : ''}`}
            onClick={() => switchNav('folders')}
          >
            <span className="nav-ico">📁</span>
            <span>Папкалар</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'receipts' ? 'active' : ''}`}
            onClick={() => switchNav('receipts')}
          >
            <span className="nav-ico">🧾</span>
            <span>Чектер</span>
          </button>
          <button
            className="nav-tab nav-plus-btn"
            onClick={() => (activeFolder ? setItemModalOpen(true) : setFolderModalOpen(true))}
          >
            <span className="nav-plus-circle">+</span>
            <span>{activeFolder ? 'Товар' : 'Папка'}</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => switchNav('stats')}
          >
            <span className="nav-ico">📊</span>
            <span>Эсеп</span>
          </button>
          <button
            className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => switchNav('settings')}
          >
            <span className="nav-ico">⚙️</span>
            <span>Ачкыч</span>
          </button>
        </nav>
      </div>

      {/* New folder modal */}
      {folderModalOpen && (
        <div className="sheet-backdrop" onClick={() => setFolderModalOpen(false)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleAddFolder}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">Жаңы папка</h3>
            <label className="input-label">Папканын аты</label>
            <input
              type="text"
              className="custom-input"
              placeholder="Мисалы: Айлык соода"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              autoFocus
            />
            <label className="input-label">Иконка</label>
            <div className="emoji-picker">
              {EMOJI_OPTIONS.map((em) => (
                <button
                  type="button"
                  key={em}
                  className={`emoji-btn ${newFolderIcon === em ? 'selected' : ''}`}
                  onClick={() => setNewFolderIcon(em)}
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="sheet-actions">
              <button type="button" className="action-btn ghost" onClick={() => setFolderModalOpen(false)}>
                Жабуу
              </button>
              <button type="submit" className="action-btn primary">
                Түзүү
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New item modal */}
      {itemModalOpen && activeFolder && (
        <div className="sheet-backdrop" onClick={() => setItemModalOpen(false)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleAddItem}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">
              {activeFolder.icon} {activeFolder.name}
            </h3>
            <p className="sheet-sub">Жаңы товар кошуу</p>
            <input
              type="text"
              className="custom-input"
              placeholder="Мисалы: Сүт — 2 литр"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              autoFocus
            />
            <div className="sheet-actions">
              <button type="button" className="action-btn ghost" onClick={() => setItemModalOpen(false)}>
                Жабуу
              </button>
              <button type="submit" className="action-btn primary">
                Кошуу
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Receipt attach & QR scanner modal */}
      {receiptModalOpen && (
        <div className="sheet-backdrop" onClick={() => !uploading && setReceiptModalOpen(false)}>
          <form className="sheet sheet-tall" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveReceipt}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">Чекти тиркөө & QR Чек</h3>
            <p className="sheet-sub">Камера менен QR скан кыл же чектин сүрөтүн сал.</p>

            {receiptError && <div className="alert-box">{receiptError}</div>}

            <div className="qr-actions-row">
              <button
                type="button"
                className="scan-qr-btn"
                onClick={() => setLiveScannerOpen(true)}
              >
                📷 QR Скан (Камера)
              </button>
              <button
                type="button"
                className="upload-mini-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                🖼️ Сүрөт тандоо
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden-file"
              onChange={handleReceiptFileChange}
            />

            {receiptPreview && (
              <div className="preview-wrap">
                <img src={receiptPreview} alt="Чек алдын ала көрүү" className="upload-preview" />
              </div>
            )}

            {qrData && (
              <div className="qr-detected-box">
                <img src={buildQrImageUrl(qrData)} alt="QR код" className="qr-img-small" />
                <div className="qr-meta">
                  <strong>QR-код табылды ✓</strong>
                  <p className="qr-raw">{qrData}</p>
                  <div className="qr-btn-row">
                    {qrInfo.url && (
                      <a
                        href={qrInfo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="qr-link-btn"
                      >
                        🔗 Ачуу
                      </a>
                    )}
                    <button
                      type="button"
                      className="qr-copy-btn"
                      onClick={() => handleCopyQr(qrData)}
                    >
                      Көчүрүү
                    </button>
                  </div>
                </div>
              </div>
            )}

            <label className="input-label">Дүкөндүн аты</label>
            <input
              type="text"
              className="custom-input"
              placeholder="Мисалы: Globus / Народный"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
            />

            <div className="mode-toggle-row">
              <button
                type="button"
                className={`mode-chip ${!useManualTotal ? 'active' : ''}`}
                onClick={() => setUseManualTotal(false)}
              >
                Саптар менен эсептөө
              </button>
              <button
                type="button"
                className={`mode-chip ${useManualTotal ? 'active' : ''}`}
                onClick={() => setUseManualTotal(true)}
              >
                Жалпы сумманы кол менен
              </button>
            </div>

            {useManualTotal ? (
              <div className="manual-total-box">
                <label className="input-label">Жалпы сумма (сом)</label>
                <input
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  className="custom-input"
                  placeholder="Мисалы: 2450.50"
                  value={manualTotal}
                  onChange={(e) => setManualTotal(e.target.value)}
                />
              </div>
            ) : (
              <>
                <div className="rows-head">
                  <span className="input-label">Товарлар жана баалары</span>
                  <button type="button" className="link-btn" onClick={addRow}>
                    + Сап кошуу
                  </button>
                </div>

                <div className="rows-list">
                  {lineRows.map((row) => (
                    <div key={row.id} className="line-row">
                      <input
                        type="text"
                        className="custom-input line-label"
                        placeholder="Товар"
                        value={row.label}
                        onChange={(e) => updateRow(row.id, 'label', e.target.value)}
                      />
                      <input
                        type="number"
                        step="0.01"
                        inputMode="decimal"
                        className="custom-input line-price"
                        placeholder="Баа"
                        value={row.price}
                        onChange={(e) => updateRow(row.id, 'price', e.target.value)}
                      />
                      <button type="button" className="icon-del-btn" onClick={() => removeRow(row.id)}>
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="total-bar">
              <span>Жалпы сумма</span>
              <strong>{formatMoney(computedTotal)}</strong>
            </div>

            <div className="sheet-actions">
              <button
                type="button"
                className="action-btn ghost"
                disabled={uploading}
                onClick={() => setReceiptModalOpen(false)}
              >
                Жабуу
              </button>
              <button type="submit" className="action-btn primary" disabled={uploading}>
                {uploading ? 'Жүктөлүүдө...' : 'Чек чыгаруу'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live camera QR scanner modal */}
      {liveScannerOpen && (
        <div className="sheet-backdrop" onClick={() => setLiveScannerOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">QR-кодду сканерлөө</h3>
            <p className="sheet-sub">Камераны чектеги QR-кодго багыттаңыз.</p>
            {scannerError ? (
              <div className="alert-box">{scannerError}</div>
            ) : (
              <div className="camera-box">
                <video ref={videoRef} playsInline muted className="camera-video" />
                <div className="camera-frame" />
              </div>
            )}
            <div className="sheet-actions">
              <button type="button" className="action-btn ghost" onClick={() => setLiveScannerOpen(false)}>
                Жабуу
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generated receipt view modal */}
      {viewingReceipt && (
        <div className="sheet-backdrop" onClick={() => setViewingReceipt(null)}>
          <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="paper-receipt">
              <div className="paper-head">
                <h3>{viewingReceipt.storeName || 'Дүкөн'}</h3>
                <span>{viewingReceipt.folderName}</span>
              </div>

              {viewingReceipt.imageUrl && (
                <img src={viewingReceipt.imageUrl} alt="Түп нуска чек" className="paper-photo" />
              )}

              {viewingReceipt.lines?.length > 0 && (
                <div className="paper-lines">
                  {viewingReceipt.lines.map((ln, idx) => (
                    <div key={idx} className="paper-line">
                      <span>{ln.label}</span>
                      <strong>{formatMoney(ln.price)}</strong>
                    </div>
                  ))}
                </div>
              )}

              <div className="paper-total">
                <span>Жалпы</span>
                <strong>{formatMoney(viewingReceipt.total)}</strong>
              </div>

              {viewingReceipt.qrData && (
                <div className="paper-qr">
                  <img src={buildQrImageUrl(viewingReceipt.qrData)} alt="Чек QR" />
                  <p>{viewingReceipt.qrData}</p>
                  <div className="qr-btn-row">
                    {viewingReceipt.qrUrl && (
                      <a
                        href={viewingReceipt.qrUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="qr-link-btn"
                      >
                        🔗 Шилтемени ачуу
                      </a>
                    )}
                    <button
                      type="button"
                      className="qr-copy-btn"
                      onClick={() => handleCopyQr(viewingReceipt.qrData)}
                    >
                      Көчүрүү
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="sheet-actions">
              <button
                type="button"
                className="action-btn danger"
                onClick={() => handleDeleteReceipt(viewingReceipt)}
              >
                Өчүрүү
              </button>
              <button type="button" className="action-btn primary" onClick={() => setViewingReceipt(null)}>
                Жабуу
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
