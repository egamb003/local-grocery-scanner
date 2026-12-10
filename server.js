const express = require('express');
const path = require('path');
const products = require('./data/products.json');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/products', (req, res) => {
  res.json(products);
});

app.get('/api/products/:barcode', (req, res) => {
  const product = products.find((item) => item.barcode === req.params.barcode);

  if (!product) {
    return res.status(404).json({ error: 'Product not found' });
  }

  return res.json(product);
});

app.listen(port, () => {
  console.log(`Local Grocery Scanner running at http://localhost:${port}`);
});
