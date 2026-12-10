const supportedFormats = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.QR_CODE
];

const scanner = new Html5Qrcode('reader', { formatsToSupport: supportedFormats });
const startButton = document.getElementById('start-scan');
const stopButton = document.getElementById('stop-scan');
const scannerStatus = document.getElementById('scanner-status');
const searchForm = document.getElementById('search-form');
const barcodeInput = document.getElementById('barcode-input');
const imageInput = document.getElementById('image-input');
const uploadButton = document.getElementById('upload-image');
const result = document.getElementById('result');
const recentList = document.getElementById('recent-list');
const recentCount = document.getElementById('recent-count');
const readerPlaceholder = document.getElementById('reader-placeholder');
const offlineBanner = document.getElementById('offline-banner');
const catalogStorageKey = 'local-grocery-scanner-products';

let scannerRunning = false;
let lastDetectedBarcode = '';
let recentScans = [];

function setScannerStatus(message) {
  scannerStatus.textContent = message;
}

function updateOfflineBanner() {
  offlineBanner.hidden = navigator.onLine;
}

async function refreshSavedCatalog() {
  try {
    const response = await fetch('/api/products');
    if (!response.ok) return;
    const products = await response.json();
    if (Array.isArray(products)) {
      localStorage.setItem(catalogStorageKey, JSON.stringify(products));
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
  const product = getSavedCatalog().find((item) => item.barcode === barcode);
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

  try {
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 250, height: 150 }, aspectRatio: 1.7 },
      (decodedText) => {
        if (decodedText === lastDetectedBarcode) return;
        lastDetectedBarcode = decodedText;
        setScannerStatus(`Barcode detected: ${decodedText}`);
        stopScanner().finally(() => lookupProduct(decodedText));
      },
      () => {}
    );
    scannerRunning = true;
    lastDetectedBarcode = '';
    readerPlaceholder.hidden = true;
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

  if (product.isLocal) {
    const badge = document.createElement('span');
    badge.className = 'local-badge';
    badge.innerHTML = '<span aria-hidden="true">✳</span> Local product';
    topline.append(badge);
  }

  const name = document.createElement('h3');
  name.textContent = product.name;
  const brand = document.createElement('p');
  brand.className = 'product-brand';
  brand.textContent = product.brand;
  const price = document.createElement('p');
  price.className = 'product-price';
  price.textContent = `$${Number(product.price).toFixed(2)}`;

  let stockText = `${product.stock} in stock`;
  let stockClass = '';
  if (product.stock === 0) {
    stockText = 'Out of stock';
    stockClass = 'stock-out';
  } else if (product.stock < 5) {
    stockText = `Low stock · ${product.stock} left`;
    stockClass = 'stock-low';
  }

  const facts = document.createElement('div');
  facts.className = 'product-facts';
  facts.append(makeFact('Availability', stockText, stockClass), makeFact('Find it', product.aisle));
  card.append(topline, name, brand, price, facts);
  result.append(card);
}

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
imageInput.addEventListener('change', async () => {
  const image = imageInput.files[0];
  if (!image) return;

  if (scannerRunning) await stopScanner();
  setScannerStatus('Reading barcode from image…');

  try {
    const barcode = await scanner.scanFile(image, true);
    await lookupProduct(barcode);
  } catch (error) {
    setScannerStatus('No readable barcode found in that image. Try a clearer, well-lit photo.');
  } finally {
    imageInput.value = '';
  }
});

renderRecentScans();
updateOfflineBanner();
window.addEventListener('online', updateOfflineBanner);
window.addEventListener('offline', updateOfflineBanner);
refreshSavedCatalog();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch((error) => {
    console.error('Unable to register service worker:', error);
  });
}
