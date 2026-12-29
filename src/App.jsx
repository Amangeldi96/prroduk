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
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [errorMsg, setErrorMsg] = useState('');

  // Modals
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIcon, setNewFolderIcon] = useState('🛒');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');

  // Receipt attach & generator modal
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptFile, setReceiptFile] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState('');
  const [qrData, setQrData] = useState('');
  const [storeName, setStoreName] = useState('');
  const [lineRows, setLineRows] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [receiptError, setReceiptError] = useState('');

  // Saved receipt viewer
  const [viewingReceipt, setViewingReceipt] = useState(null);

  // ImgBB key settings modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [imgbbKeyInput, setImgbbKeyInput] = useState(() => getImgbbApiKey());

  const fileInputRef = useRef(null);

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

  const getFolderItems = (folder) => items.filter((i) => i.folderId === folder.id);
  const getFolderReceipts = (folder) => receipts.filter((r) => r.folderId === folder.id);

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

  const openReceiptModal = (folderItems) => {
    const initialRows = folderItems.map((it, idx) => ({
      id: `${it.id || idx}-${Math.random().toString(36).slice(2, 6)}`,
      label: it.label,
      price: '',
    }));
    setLineRows(initialRows.length ? initialRows : [{ id: 'row-1', label: '', price: '' }]);
    setStoreName('');
    setQrData('');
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
    setQrData(foundQr || '');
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

  const computedTotal = useMemo(() => {
    return lineRows.reduce((sum, r) => sum + (parseFloat(r.price) || 0), 0);
  }, [lineRows]);

  const handleSaveReceipt = async (e) => {
    e.preventDefault();
    if (!activeFolder) return;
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

      const total = cleanLines.reduce((sum, r) => sum + r.price, 0);

      const docData = {
        folderId: activeFolder.id,
        folderName: activeFolder.name,
        storeName: storeName.trim() || 'Дүкөн',
        imageUrl: uploaded?.displayUrl || uploaded?.url || '',
        deleteUrl: uploaded?.deleteUrl || '',
        qrData: qrData.trim(),
        lines: cleanLines,
        total,
        createdAt: serverTimestamp(),
      };

      const savedRef = await addDoc(collection(db, RECEIPTS_COL), docData);
      setReceiptModalOpen(false);
      setViewingReceipt({ id: savedRef.id, ...docData, createdAtLabel: 'Азыр' });
    } catch (err) {
      console.error(err);
      setReceiptError(err?.message || 'Чекти сактоодо ката чыкты.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveImgbbKey = (e) => {
    e.preventDefault();
    localStorage.setItem('imgbb_api_key', imgbbKeyInput.trim());
    setSettingsOpen(false);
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

  return (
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
                <h1 className="main-title">Соода тизмеси</h1>
                <p className="main-subtitle">Папкалар & Чектер</p>
              </div>
              <div className="header-actions">
                <button className="gear-btn" title="ImgBB ачкычы" onClick={() => setSettingsOpen(true)}>
                  ⚙️
                </button>
                <div className="pill-counter">{folders.length} папка</div>
              </div>
            </div>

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
          </>
        )}
      </header>

      <main className="content">
        {errorMsg && <div className="alert-box">{errorMsg}</div>}

        {loading ? (
          <div className="state-box">
            <div className="spinner" />
            <p>Жүктөлүүдө...</p>
          </div>
        ) : !activeFolder ? (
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
        ) : (
          <>
            {allDoneInFolder && (
              <div className="finish-banner">
                <div>
                  <strong>Алып бүттүңүз! Чекти тиркеңиз 🎉</strong>
                  <p>Сүрөтүн салып, суммасын эсептеп, QR болсо кошо чыгаралы.</p>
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
                <h2 className="section-heading">Сакталган чектер</h2>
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
        )}
      </main>

      <button
        className="fab-btn"
        onClick={() => (activeFolder ? setItemModalOpen(true) : setFolderModalOpen(true))}
      >
        <span className="fab-plus">+</span>
        <span className="fab-text">{activeFolder ? 'Товар' : 'Папка'}</span>
      </button>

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

      {/* Receipt attach & auto-calculate modal */}
      {receiptModalOpen && activeFolder && (
        <div className="sheet-backdrop" onClick={() => !uploading && setReceiptModalOpen(false)}>
          <form className="sheet sheet-tall" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveReceipt}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">Чекти тиркөө & Жаңы чек</h3>
            <p className="sheet-sub">Сүрөттү жүктө — QR болсо табылат, бааларды жазсаң сумма эсептелет.</p>

            {receiptError && <div className="alert-box">{receiptError}</div>}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden-file"
              onChange={handleReceiptFileChange}
            />

            <button
              type="button"
              className="upload-box"
              onClick={() => fileInputRef.current?.click()}
            >
              {receiptPreview ? (
                <img src={receiptPreview} alt="Чек алдын ала көрүү" className="upload-preview" />
              ) : (
                <>
                  <span className="upload-icon">📸</span>
                  <span>Чекти сүрөткө тартуу же тандоо</span>
                  <small>ImgBB аркылуу жүктөлөт</small>
                </>
              )}
            </button>

            {qrData && (
              <div className="qr-detected-box">
                <img src={buildQrImageUrl(qrData)} alt="QR код" className="qr-img-small" />
                <div>
                  <strong>QR-код табылды</strong>
                  <p className="qr-raw">{qrData}</p>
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

              <div className="paper-lines">
                {(viewingReceipt.lines || []).map((ln, idx) => (
                  <div key={idx} className="paper-line">
                    <span>{ln.label}</span>
                    <strong>{formatMoney(ln.price)}</strong>
                  </div>
                ))}
              </div>

              <div className="paper-total">
                <span>Жалпы</span>
                <strong>{formatMoney(viewingReceipt.total)}</strong>
              </div>

              {viewingReceipt.qrData && (
                <div className="paper-qr">
                  <img src={buildQrImageUrl(viewingReceipt.qrData)} alt="Чек QR" />
                  <p>{viewingReceipt.qrData}</p>
                </div>
              )}
            </div>

            <div className="sheet-actions">
              <button type="button" className="action-btn primary" onClick={() => setViewingReceipt(null)}>
                Жабуу
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ImgBB API Key modal */}
      {settingsOpen && (
        <div className="sheet-backdrop" onClick={() => setSettingsOpen(false)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveImgbbKey}>
            <div className="sheet-handle" />
            <h3 className="sheet-title">ImgBB API ачкычы</h3>
            <p className="sheet-sub">Чектин сүрөттөрүн жүктөө үчүн колдонулат.</p>
            <input
              type="text"
              className="custom-input"
              value={imgbbKeyInput}
              onChange={(e) => setImgbbKeyInput(e.target.value)}
            />
            <div className="sheet-actions">
              <button type="button" className="action-btn ghost" onClick={() => setSettingsOpen(false)}>
                Жабуу
              </button>
              <button type="submit" className="action-btn primary">
                Сактоо
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
