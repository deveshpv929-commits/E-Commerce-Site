const request = require('supertest');
const { execSync } = require('child_process');
const { PrismaClient } = require('@prisma/client');
const path = require('path');
const fs = require('fs');

jest.setTimeout(30000);

let prisma;
let app;

const testDbPath = path.resolve(__dirname, '../prisma/test.db').replace(/\\/g, '/');
const testDbUrl = `file:${testDbPath}`;

beforeAll(async () => {
  // Set test environment database
  process.env.DATABASE_URL = testDbUrl;
  
  // Sync test database schema
  execSync('npx prisma db push --accept-data-loss --force-reset', {
    env: { ...process.env, DATABASE_URL: testDbUrl },
    stdio: 'ignore'
  });

  prisma = new PrismaClient({
    datasources: {
      db: {
        url: testDbUrl
      }
    }
  });

  // Load app (make sure it uses the test database URL)
  // Delete from require cache to force reload with the new env
  delete require.cache[require.resolve('../server')];
  app = require('../server');
  
  // Wait for seeding to complete in the background
  for (let i = 0; i < 20; i++) {
    try {
      const count = await prisma.product.count();
      if (count > 0) break;
    } catch (e) {
      // Ignore schema errors during database init
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}, 30000);

afterAll(async () => {
  if (prisma) {
    await prisma.$disconnect();
  }
  // Delete test database files
  const testDbJournal = testDbPath + '-journal';
  
  try {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testDbJournal)) fs.unlinkSync(testDbJournal);
  } catch (err) {
    // Ignore cleanup error if file locked
  }
});

describe('Store Frontend & Catalog API', () => {
  it('should render the homepage with categories and products', async () => {
    const res = await request(app).get('/');
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('ApexStore');
    expect(res.text).toContain('Electronics');
    expect(res.text).toContain('Apex Mechanical Keyboard');
  });

  it('should render product detail page', async () => {
    const product = await prisma.product.findFirst({
      where: { name: 'Apex Mechanical Keyboard' }
    });
    const res = await request(app).get(`/product/${product.id}`);
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('Apex Mechanical Keyboard');
    expect(res.text).toContain('Custom hot-swappable');
  });

  it('should return 404 for invalid product details', async () => {
    const res = await request(app).get('/product/9999');
    expect(res.statusCode).toBe(404);
  });
});

describe('User Authentication Flow', () => {
  const username = `testuser_${Date.now()}`;
  const password = 'securepassword123';
  const email = `${username}@example.com`;

  it('should register a new user', async () => {
    const res = await request(app)
      .post('/auth/register')
      .type('form')
      .send({ username, email, password, confirmPassword: password });

    expect(res.statusCode).toBe(302); // Redirect to homepage
    expect(res.headers.location).toBe('/');
    
    const user = await prisma.user.findUnique({ where: { username } });
    expect(user).toBeTruthy();
    expect(user.email).toBe(email);
  });

  it('should login an existing user', async () => {
    const res = await request(app)
      .post('/auth/login')
      .type('form')
      .send({ username, password });

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  it('should deny access with incorrect password', async () => {
    const res = await request(app)
      .post('/auth/login')
      .type('form')
      .send({ username, password: 'wrongpassword' });

    expect(res.statusCode).toBe(200); // Renders login with error
    expect(res.text).toContain('Invalid username or password');
  });
});

describe('Cart Management & Checkout Flow', () => {
  let agent;
  let keyboard;
  let outOfStockHub;

  beforeAll(async () => {
    agent = request.agent(app); // Maintains session cookies
    keyboard = await prisma.product.findFirst({ where: { name: 'Apex Mechanical Keyboard' } });
    outOfStockHub = await prisma.product.findFirst({ where: { name: 'USB-C travel hub' } });
    
    // Register agent user
    await agent
      .post('/auth/register')
      .type('form')
      .send({
        username: `cartuser_${Date.now()}`,
        email: `cartuser_${Date.now()}@example.com`,
        password: 'password123',
        confirmPassword: 'password123'
      });
  });

  it('should start with an empty cart', async () => {
    const res = await agent.get('/cart');
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('Your cart is empty');
  });

  it('should add items to the cart', async () => {
    const res = await agent
      .post('/cart/add')
      .send({ productId: keyboard.id, quantity: 2 });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.cartCount).toBe(2);
  });

  it('should deny adding out-of-stock items', async () => {
    const res = await agent
      .post('/cart/add')
      .send({ productId: outOfStockHub.id, quantity: 1 });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toContain('out of stock');
  });

  it('should update quantities in the cart', async () => {
    const res = await agent
      .post('/cart/update')
      .send({ productId: keyboard.id, quantity: 4 });

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('should checkout, process order, and decrement stock', async () => {
    const initialStock = keyboard.stock; // Should be 10

    const res = await agent
      .post('/checkout')
      .type('form')
      .send({
        shippingAddress: '123 Main St, Tech City, 10101',
        contactPhone: '+1 555-987-6543'
      });

    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('Order Placed Successfully!');
    expect(res.text).toContain('Order Details');

    // Confirm stock was decremented by 4 (from update test)
    const updatedKeyboard = await prisma.product.findUnique({ where: { id: keyboard.id } });
    expect(updatedKeyboard.stock).toBe(initialStock - 4);
    
    // Confirm order exists in database
    const order = await prisma.order.findFirst({
      where: { shippingAddress: '123 Main St, Tech City, 10101' },
      include: { items: true }
    });
    expect(order).toBeTruthy();
    expect(order.items.length).toBe(1);
    expect(order.items[0].quantity).toBe(4);
  });
});
