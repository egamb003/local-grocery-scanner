const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const products = require('./data/products.json');

const app = express();
const port = process.env.PORT || 3000;
const reportsPath = path.join(__dirname, 'data', 'reports.json');

app.use(express.json());

function readReports() {
  return JSON.parse(fs.readFileSync(reportsPath, 'utf8'));
}

function writeReports(reports) {
  fs.writeFileSync(reportsPath, `${JSON.stringify(reports, null, 2)}\n`);
}

function normalizeBarcode(barcode) {
  return String(barcode).replace(/^0+/, '') || '0';
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/products', (req, res) => {
  res.json(products);
});

app.get('/api/products/:barcode', (req, res) => {
  const product = products.find((item) => normalizeBarcode(item.barcode) === normalizeBarcode(req.params.barcode));

  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }

  return res.json(product);
});

app.get('/api/reports', (req, res) => {
  const reports = readReports().sort((first, second) => new Date(second.time) - new Date(first.time));
  res.json(reports);
});

app.post('/api/reports', (req, res) => {
  const { barcode, productName, status, note = '', time } = req.body;
  if (![barcode, productName, status, time].every((value) => typeof value === 'string' && value.trim())) {
    return res.status(400).json({ error: 'Barcode, product name, status, and time are required.' });
  }

  const reports = readReports();
  const report = {
    id: crypto.randomUUID(),
    barcode: barcode.trim(),
    productName: productName.trim(),
    status: status.trim(),
    note: typeof note === 'string' ? note.trim() : '',
    time: time.trim(),
    done: false
  };
  reports.push(report);
  writeReports(reports);
  return res.status(201).json(report);
});

app.patch('/api/reports/:id', (req, res) => {
  const reports = readReports();
  const report = reports.find((item) => item.id === req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found.' });

  report.done = true;
  writeReports(reports);
  return res.json(report);
});

app.listen(port, () => {
  console.log(`Shelf Check running at http://localhost:${port}`);
});
