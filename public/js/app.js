const supportedFormats = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.QR_CODE
];

const scanner = new Html5Qrcode('reader', {
  formatsToSupport: supportedFormats,
  experimentalFeatures: { useBarCodeDetectorIfSupported: true }
});
const startButton = document.getElementById('start-scan');
const stopButton = document.getElementById('stop-scan');
const scannerStatus = document.getElementById('scanner-status');
const searchForm = document.getElementById('search-form');
const barcodeInput = document.getElementById('barcode-input');
const imageInput = document.getElementById('image-input');
const cameraImageInput = document.getElementById('camera-image-input');
const takePhotoButton = document.getElementById('take-photo');
const uploadButton = document.getElementById('upload-image');
const result = document.getElementById('result');
const recentList = document.getElementById('recent-list');
const recentCount = document.getElementById('recent-count');
const readerPlaceholder = document.getElementById('reader-placeholder');
const scanGuide = document.getElementById('scan-guide');
const offlineBanner = document.getElementById('offline-banner');
const workspace = document.querySelector('.workspace');
const managerView = document.getElementById('manager-view');
const managerLink = document.getElementById('manager-link');
const backToCheckLink = document.getElementById('back-to-check');
const reportList = document.getElementById('report-list');
const catalogStorageKey = 'shelf-check-products-v2';
const legacyCatalogStorageKey = 'local-grocery-scanner-products';
const reportStorageKey = 'shelf-check-pending-reports';

let scannerRunning = false;
let lastDetectedBarcode = '';
let barcodeConfirmed = false;
let recentScans = [];
let flushingReports = false;

function setScannerStatus(message) {
  scannerStatus.textContent = message;
}

function updateOfflineBanner() {
  offlineBanner.hidden = navigator.onLine;
}

function normalizeBarcode(barcode) {
  return String(barcode).replace(/^0+/, '') || '0';
}

async function refreshSavedCatalog() {
  try {
    const response = await fetch('/api/products');
    if (!response.ok) return;
    const products = await response.json();
    if (Array.isArray(products)) {
      localStorage.setItem(catalogStorageKey, JSON.stringify(products));
      localStorage.removeItem(legacyCatalogStorageKey);
    }
  } catch (error) {
    // Keep the last saved catalog when offline.
  }
}

function getSavedCatalog() {
  try {
    const products = JSON.parse(localStorage.getItem(catalogStorageKey) || '[]');
    return Array.isArray(products) ? products : [];
  } catch (error) {
    return [];
  }
}

function showSavedProduct(barcode) {
  const product = getSavedCatalog().find((item) => normalizeBarcode(item.barcode) === normalizeBarcode(barcode));
  if (product) {
    renderProduct(product);
    addRecentScan(barcode, product.name);
    setScannerStatus(`Showing ${product.name} from saved product data.`);
    return;
  }

  renderNotFound(barcode);
  addRecentScan(barcode, 'Product not found');
  setScannerStatus('No saved product matches this barcode.');
}

function updateScannerButtons() {
  startButton.disabled = scannerRunning;
  stopButton.disabled = !scannerRunning;
}

async function startScanner() {
  if (scannerRunning) return;

  lastDetectedBarcode = '';
  barcodeConfirmed = false;

  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 15,
        qrbox: (viewfinderWidth, viewfinderHeight) => ({
          width: Math.floor(viewfinderWidth * 0.85),
          height: Math.floor(viewfinderHeight * 0.4)
        }),
        videoConstraints: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          advanced: [{ focusMode: 'continuous' }]
        }
      },
      (decodedText) => {
        if (barcodeConfirmed) return;
        if (decodedText !== lastDetectedBarcode) {
          lastDetectedBarcode = decodedText;
          setScannerStatus('Barcode read once. Hold it steady to confirm.');
          return;
        }

        barcodeConfirmed = true;
        lastDetectedBarcode = decodedText;
        setScannerStatus(`Barcode confirmed: ${decodedText}`);
        stopScanner().finally(() => lookupProduct(decodedText));
      },
      () => {}
    );
    scannerRunning = true;
    readerPlaceholder.hidden = true;
    scanGuide.hidden = false;
    updateScannerButtons();
    setScannerStatus('Camera is on. Hold a barcode inside the frame.');
  } catch (error) {
    setScannerStatus('Could not start the camera. Check browser permissions or use barcode search.');
    console.error('Unable to start barcode scanner:', error);
  }
}

async function stopScanner() {
  if (!scannerRunning) return;

  try {
    await scanner.stop();
  } catch (error) {
    console.error('Unable to stop barcode scanner:', error);
  } finally {
    scannerRunning = false;
    updateScannerButtons();
    readerPlaceholder.hidden = false;
    scanGuide.hidden = true;
  }
}

function makeFact(label, value, extraClass = '') {
  const fact = document.createElement('div');
  fact.className = 'product-fact';

  const title = document.createElement('span');
  title.textContent = label;
  const detail = document.createElement('strong');
  detail.className = extraClass;
  detail.textContent = value;
  fact.append(title, detail);
  return fact;
}

function getStockStatus(product) {
  const shelfStock = Number(product.shelfStock) || 0;
  const backroomStock = Number(product.backroomStock) || 0;
  const reorderPoint = Number(product.reorderPoint) || 0;

  if (shelfStock === 0 && backroomStock === 0) {
    return { text: 'Out of stock: reorder', className: 'stock-status-out' };
  }
  if (shelfStock > reorderPoint) {
    return { text: 'In stock', className: 'stock-status-in' };
  }
  if (backroomStock > 0) {
    return { text: `Restock shelf: ${backroomStock} in backroom`, className: 'stock-status-restock' };
  }
  return { text: 'Low: reorder soon', className: 'stock-status-low' };
}

function readQueuedReports() {
  try {
    const queued = JSON.parse(localStorage.getItem(reportStorageKey) || '[]');
    return Array.isArray(queued) ? queued : [];
  } catch (error) {
    return [];
  }
}

function saveQueuedReport(report) {
  const queued = readQueuedReports();
  queued.push({ queueId: `${Date.now()}-${Math.random()}`, report });
  localStorage.setItem(reportStorageKey, JSON.stringify(queued));
}

function updateReportFeedback(barcode, message) {
  const feedback = [...document.querySelectorAll('.report-feedback')]
    .find((item) => item.dataset.barcode === barcode);
  if (feedback) feedback.textContent = message;
}

async function postReport(report) {
  const response = await fetch('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report)
  });
  if (!response.ok) throw new Error('The report could not be sent.');
  return response.json();
}

async function flushQueuedReports() {
  if (!navigator.onLine || flushingReports) return;
  flushingReports = true;
  let queued = readQueuedReports();

  try {
    while (queued.length && navigator.onLine) {
      const current = queued[0];
      try {
        await postReport(current.report);
      } catch (error) {
        break;
      }
      updateReportFeedback(current.report.barcode, 'Reported');
      queued = queued.filter((item) => item.queueId !== current.queueId);
      localStorage.setItem(reportStorageKey, JSON.stringify(queued));
    }
  } finally {
    flushingReports = false;
  }
}

function renderProduct(product) {
  result.replaceChildren();

  const card = document.createElement('article');
  card.className = 'product-card';

  const topline = document.createElement('div');
  topline.className = 'product-topline';
  const category = document.createElement('span');
  category.className = 'category-label';
  category.textContent = product.category;
  topline.append(category);

  const name = document.createElement('h3');
  name.textContent = product.name;
  const brand = document.createElement('p');
  brand.className = 'product-brand';
  brand.textContent = product.brand;
  const price = document.createElement('p');
  price.className = 'product-price';
  price.textContent = `$${Number(product.price).toFixed(2)}`;

  const status = getStockStatus(product);
  const statusBanner = document.createElement('div');
  statusBanner.className = `stock-status ${status.className}`;
  statusBanner.textContent = status.text;

  const facts = document.createElement('div');
  facts.className = 'product-facts';
  facts.append(
    makeFact('On shelf', String(product.shelfStock)),
    makeFact('In backroom', String(product.backroomStock)),
    makeFact('Location', `${product.aisle}, ${product.shelf}`)
  );

  const reportForm = document.createElement('form');
  reportForm.className = 'report-form';
  const note = document.createElement('textarea');
  note.className = 'report-note';
  note.name = 'note';
  note.rows = 2;
  note.maxLength = 500;
  note.placeholder = 'Optional note for the manager';
  note.setAttribute('aria-label', 'Optional note for the manager');
  const reportActions = document.createElement('div');
  reportActions.className = 'report-actions';
  const reportButton = document.createElement('button');
  reportButton.className = 'button button-primary report-button';
  reportButton.type = 'submit';
  reportButton.textContent = 'Report to manager';
  const reportFeedback = document.createElement('p');
  reportFeedback.className = 'report-feedback';
  reportFeedback.dataset.barcode = product.barcode;
  reportFeedback.setAttribute('role', 'status');
  reportActions.append(reportButton, reportFeedback);
  reportForm.append(note, reportActions);
  reportForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    reportButton.disabled = true;
    const report = {
      barcode: product.barcode,
      productName: product.name,
      status: status.text,
      note: note.value.trim(),
      time: new Date().toISOString()
    };

    if (!navigator.onLine) {
      try {
        saveQueuedReport(report);
        reportFeedback.textContent = 'Saved, will send when online.';
      } catch (error) {
        reportFeedback.textContent = 'Could not save this report on this device.';
      } finally {
        reportButton.disabled = false;
      }
      return;
    }

    try {
      await postReport(report);
      reportFeedback.textContent = 'Reported';
    } catch (error) {
      try {
        saveQueuedReport(report);
        reportFeedback.textContent = 'Saved, will send when online.';
      } catch (storageError) {
        reportFeedback.textContent = 'Could not save this report on this device.';
      }
    } finally {
      reportButton.disabled = false;
    }
  });

  card.append(topline, name, brand, price, statusBanner, facts, reportForm);
  result.append(card);
}

function appendReportText(parent, tagName, className, text) {
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

async function loadManagerReports() {
  reportList.replaceChildren();
  const loading = appendReportText(reportList, 'p', 'manager-message', 'Loading reports…');

  try {
    const response = await fetch('/api/reports');
    if (!response.ok) throw new Error('Could not load reports.');
    const reports = await response.json();
    reportList.replaceChildren();

    if (reports.length === 0) {
      appendReportText(reportList, 'p', 'manager-message', 'No reports yet.');
      return;
    }

    for (const report of reports) {
      const row = document.createElement('article');
      row.className = `report-row${report.done ? ' report-row-done' : ''}`;
      const details = document.createElement('div');
      details.className = 'report-details';
      appendReportText(details, 'h3', 'report-product-name', report.productName);
      appendReportText(details, 'p', 'report-meta', `${report.status} · ${report.barcode}`);
      if (report.note) appendReportText(details, 'p', 'report-note-text', report.note);
      const date = new Date(report.time);
      appendReportText(details, 'time', 'report-time', Number.isNaN(date.getTime()) ? report.time : date.toLocaleString());

      const doneButton = document.createElement('button');
      doneButton.className = 'button button-secondary done-button';
      doneButton.type = 'button';
      doneButton.textContent = report.done ? 'Done' : 'Mark done';
      doneButton.disabled = report.done;
      doneButton.addEventListener('click', async () => {
        doneButton.disabled = true;
        try {
          const update = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, { method: 'PATCH' });
          if (!update.ok) throw new Error('Could not update report.');
          await loadManagerReports();
        } catch (error) {
          doneButton.disabled = false;
          doneButton.textContent = 'Try again';
        }
      });
      row.append(details, doneButton);
      reportList.append(row);
    }
  } catch (error) {
    loading.textContent = 'Could not load reports. Check your connection and try again.';
  }
}

managerLink.addEventListener('click', (event) => {
  event.preventDefault();
  workspace.hidden = true;
  managerView.hidden = false;
  loadManagerReports();
});

backToCheckLink.addEventListener('click', (event) => {
  event.preventDefault();
  managerView.hidden = true;
  workspace.hidden = false;
});

function renderNotFound(barcode) {
  result.replaceChildren();
  const message = document.createElement('div');
  message.className = 'not-found';
  const mark = document.createElement('div');
  mark.className = 'not-found-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '!';
  const heading = document.createElement('h3');
  heading.textContent = 'Product not found';
  const explanation = document.createElement('p');
  explanation.textContent = 'No product matches barcode';
  const code = document.createElement('code');
  code.className = 'barcode-value';
  code.textContent = barcode;
  message.append(mark, heading, explanation, code);
  result.append(message);
}

function renderError(messageText) {
  result.replaceChildren();
  const message = document.createElement('p');
  message.className = 'error-message';
  message.textContent = messageText;
  result.append(message);
}

function renderRecentScans() {
  recentCount.textContent = String(recentScans.length);
  recentList.replaceChildren();

  if (recentScans.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'recent-empty';
    empty.textContent = 'Scanned items will appear here.';
    recentList.append(empty);
    return;
  }

  for (const scan of recentScans) {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'recent-name';
    name.textContent = scan.name;
    const code = document.createElement('span');
    code.className = 'recent-code';
    code.textContent = scan.barcode;
    row.append(name, code);
    recentList.append(row);
  }
}

function addRecentScan(barcode, name) {
  recentScans = [{ barcode, name }, ...recentScans.filter((scan) => scan.barcode !== barcode)].slice(0, 5);
  renderRecentScans();
}

async function lookupProduct(rawBarcode) {
  const barcode = rawBarcode.trim();
  if (!barcode) {
    setScannerStatus('Enter a barcode number to search.');
    barcodeInput.focus();
    return;
  }

  barcodeInput.value = barcode;
  result.setAttribute('aria-busy', 'true');

  try {
    if (!navigator.onLine) {
      showSavedProduct(barcode);
      return;
    }

    const response = await fetch(`/api/products/${encodeURIComponent(barcode)}`);
    if (!response.ok && (!navigator.onLine || response.status >= 500)) {
      showSavedProduct(barcode);
      return;
    }
    if (response.status === 404) {
      renderNotFound(barcode);
      addRecentScan(barcode, 'Product not found');
      return;
    }
    if (!response.ok) throw new Error('The product lookup failed. Please try again.');

    const product = await response.json();
    renderProduct(product);
    addRecentScan(barcode, product.name);
    setScannerStatus(`Showing ${product.name}.`);
  } catch (error) {
    if (!navigator.onLine || error instanceof TypeError) {
      showSavedProduct(barcode);
      return;
    }
    renderError(error.message || 'The product lookup failed. Please try again.');
    setScannerStatus('Could not reach the product catalog.');
  } finally {
    result.removeAttribute('aria-busy');
  }
}

startButton.addEventListener('click', startScanner);
stopButton.addEventListener('click', () => {
  stopScanner();
  setScannerStatus('Camera scan stopped.');
});
searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  lookupProduct(barcodeInput.value);
});
uploadButton.addEventListener('click', () => imageInput.click());
takePhotoButton.addEventListener('click', () => cameraImageInput.click());

async function scanImageFile(input) {
  const image = input.files[0];
  if (!image) return;

  if (scannerRunning) await stopScanner();
  setScannerStatus('Reading barcode from image…');

  try {
    const barcode = await scanner.scanFile(image, true);
    await lookupProduct(barcode);
  } catch (error) {
    setScannerStatus('No readable barcode found in that image. Try a clearer, well-lit photo.');
  } finally {
    input.value = '';
  }
}

imageInput.addEventListener('change', () => scanImageFile(imageInput));
cameraImageInput.addEventListener('change', () => scanImageFile(cameraImageInput));

renderRecentScans();
updateOfflineBanner();
window.addEventListener('online', () => {
  updateOfflineBanner();
  flushQueuedReports();
});
window.addEventListener('offline', updateOfflineBanner);
refreshSavedCatalog();
flushQueuedReports();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch((error) => {
    console.error('Unable to register service worker:', error);
  });
}
