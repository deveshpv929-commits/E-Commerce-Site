const express = require('express');
const router = express.Router();

module.exports = (prisma) => {
  // Middleware to redirect anonymous users
  const redirectAnon = (req, res, next) => {
    if (!req.session.userId) {
      return res.redirect('/auth/login');
    }
    next();
  };

  // Helper to recalculate cart totals
  const recalculateCart = (cart) => {
    cart.total = Object.values(cart.items).reduce((sum, item) => sum + (item.price * item.quantity), 0);
  };

  // GET / - Catalog view (with pagination & category filtering)
  router.get('/', async (req, res) => {
    const selectedCategory = req.query.category || '';
    const page = parseInt(req.query.page) || 1;
    const limit = 12; // products per page
    const skip = (page - 1) * limit;

    try {
      const categories = await prisma.category.findMany({
        orderBy: { name: 'asc' }
      });

      let whereClause = {};
      if (selectedCategory) {
        whereClause = {
          category: {
            name: selectedCategory
          }
        };
      }

      const totalProducts = await prisma.product.count({ where: whereClause });
      const products = await prisma.product.findMany({
        where: whereClause,
        include: { category: true },
        orderBy: { id: 'asc' },
        skip,
        take: limit
      });

      const totalPages = Math.ceil(totalProducts / limit);

      res.render('index', {
        title: 'Catalog',
        activePage: 'catalog',
        products,
        categories,
        selectedCategory,
        currentPage: page,
        totalPages
      });
    } catch (err) {
      console.error(err);
      res.status(500).send('Server Error');
    }
  });

  // GET /product/:id - Product details
  router.get('/product/:id', async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res.status(404).send('Product not found');
    }

    try {
      const product = await prisma.product.findUnique({
        where: { id },
        include: { category: true }
      });

      if (!product) {
        return res.status(404).send('Product not found');
      }

      res.render('product', {
        title: product.name,
        activePage: 'catalog',
        product
      });
    } catch (err) {
      console.error(err);
      res.status(500).send('Server Error');
    }
  });

  // GET /cart - View cart
  router.get('/cart', (req, res) => {
    const cart = req.session.cart || { items: {}, total: 0 };
    res.render('cart', {
      title: 'Your Cart',
      activePage: 'cart',
      cart
    });
  });

  // POST /cart/add - Add item to session cart (AJAX response)
  router.post('/cart/add', async (req, res) => {
    const { productId, quantity } = req.body;
    const qty = parseInt(quantity) || 1;

    try {
      const product = await prisma.product.findUnique({
        where: { id: productId },
        include: { category: true }
      });

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      if (product.stock <= 0) {
        return res.status(400).json({ error: 'Product is out of stock' });
      }

      req.session.cart = req.session.cart || { items: {}, total: 0 };
      const cart = req.session.cart;

      if (cart.items[productId]) {
        const potentialQty = cart.items[productId].quantity + qty;
        if (potentialQty > product.stock) {
          return res.status(400).json({ error: `Only ${product.stock} items available in stock.` });
        }
        cart.items[productId].quantity = potentialQty;
      } else {
        if (qty > product.stock) {
          return res.status(400).json({ error: `Only ${product.stock} items available in stock.` });
        }
        cart.items[productId] = {
          id: product.id,
          name: product.name,
          price: product.price,
          imageUrl: product.imageUrl,
          categoryName: product.category.name,
          quantity: qty
        };
      }

      recalculateCart(cart);
      
      const cartCount = Object.values(cart.items).reduce((sum, item) => sum + item.quantity, 0);
      res.json({ success: true, cartCount });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server Error' });
    }
  });

  // POST /cart/update - Update quantity of item in cart (AJAX response)
  router.post('/cart/update', async (req, res) => {
    const { productId, quantity } = req.body;
    const qty = parseInt(quantity);

    if (qty < 1 || isNaN(qty)) {
      return res.status(400).json({ error: 'Invalid quantity' });
    }

    try {
      const product = await prisma.product.findUnique({
        where: { id: productId }
      });

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }

      if (qty > product.stock) {
        return res.status(400).json({ error: `Only ${product.stock} items available in stock.` });
      }

      req.session.cart = req.session.cart || { items: {}, total: 0 };
      const cart = req.session.cart;

      if (cart.items[productId]) {
        cart.items[productId].quantity = qty;
      } else {
        return res.status(400).json({ error: 'Item not in cart' });
      }

      recalculateCart(cart);
      res.json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server Error' });
    }
  });

  // POST /cart/remove/:id - Remove item from cart (form post)
  router.post('/cart/remove/:id', (req, res) => {
    const productId = req.params.id;
    const cart = req.session.cart;

    if (cart && cart.items[productId]) {
      delete cart.items[productId];
      recalculateCart(cart);
    }

    res.redirect('/cart');
  });

  // GET /checkout - Checkout details
  router.get('/checkout', redirectAnon, (req, res) => {
    const cart = req.session.cart;
    if (!cart || Object.keys(cart.items).length === 0) {
      return res.redirect('/cart');
    }
    res.render('checkout', {
      title: 'Checkout',
      cart
    });
  });

  // POST /checkout - Place order (transaction safe, stock decrement)
  router.post('/checkout', redirectAnon, async (req, res) => {
    const { shippingAddress, contactPhone } = req.body;
    const cart = req.session.cart;

    if (!cart || Object.keys(cart.items).length === 0) {
      return res.redirect('/cart');
    }

    try {
      // Execute as atomic transaction to check stock and decrement cleanly
      const order = await prisma.$transaction(async (tx) => {
        // Validate stock for all items first
        for (const item of Object.values(cart.items)) {
          const product = await tx.product.findUnique({
            where: { id: item.id }
          });

          if (!product) {
            throw new Error(`Product ${item.name} not found.`);
          }

          if (product.stock < item.quantity) {
            throw new Error(`Insufficient stock for "${item.name}". Only ${product.stock} left.`);
          }

          // Decrement stock
          await tx.product.update({
            where: { id: item.id },
            data: { stock: product.stock - item.quantity }
          });
        }

        // Create the Order and OrderItems
        const newOrder = await tx.order.create({
          data: {
            userId: req.session.userId,
            shippingAddress,
            contactPhone,
            total: cart.total,
            items: {
              create: Object.values(cart.items).map(item => ({
                productId: item.id,
                quantity: item.quantity,
                priceAtPurchase: item.price
              }))
            }
          },
          include: {
            items: {
              include: {
                product: true
              }
            }
          }
        });

        return newOrder;
      });

      // Clear the session cart on success
      req.session.cart = { items: {}, total: 0 };

      res.render('order-confirmation', {
        title: 'Order Confirmed',
        order
      });
    } catch (err) {
      console.error(err);
      res.render('checkout', {
        title: 'Checkout',
        cart,
        error: err.message || 'An error occurred. Please try again.',
        values: { shippingAddress, contactPhone }
      });
    }
  });

  // GET /orders - User's order history
  router.get('/orders', redirectAnon, async (req, res) => {
    try {
      const orders = await prisma.order.findMany({
        where: { userId: req.session.userId },
        include: {
          items: {
            include: {
              product: true
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      res.render('orders', {
        title: 'My Orders',
        activePage: 'orders',
        orders
      });
    } catch (err) {
      console.error(err);
      res.status(500).send('Server Error');
    }
  });

  return router;
};
