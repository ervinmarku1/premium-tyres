/* Produktet e provës vetëm për testet: programi vetë nis bosh. Ekzekutohet në faqe. */
module.exports = `if (!products.length) {
  products = [
    { id: crypto.randomUUID(), name: 'iPhone 15 Pro 256GB', sku: '194253940231', category: 'Celularë', quantity: 4, minimum: 1, price: 97000, salePrice: 112000 },
    { id: crypto.randomUUID(), name: 'Karikues USB-C 20W', sku: 'CHG-USB-C-20W', category: 'Karikues', quantity: 18, minimum: 5, price: 900, salePrice: 1500 },
    { id: crypto.randomUUID(), name: 'Këllëf iPhone 15 Pro', sku: 'CASE-IP15P-BLK', category: 'Aksesorë', quantity: 12, minimum: 4, price: 350, salePrice: 800 },
    { id: crypto.randomUUID(), name: 'Xham mbrojtës universal', sku: 'GLASS-001', category: 'Aksesorë', quantity: 25, minimum: 8, price: 120, salePrice: 400 }
  ];
  save(); renderInventory(); renderSaleProducts();
} 'ok'`;
