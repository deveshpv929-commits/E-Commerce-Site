const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3000;

// Setup View Engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Session Setup
app.use(session({
  secret: 'apex-store-super-secret-key-1234',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 24 // 24 hours
  }
}));

// Global variables for templates
app.use((req, res, next) => {
  if (req.session.userId) {
    res.locals.user = {
      id: req.session.userId,
      username: req.session.username
    };
  } else {
    res.locals.user = null;
  }
  
  if (req.session.cart && req.session.cart.items) {
    res.locals.cartCount = Object.values(req.session.cart.items).reduce((sum, item) => sum + item.quantity, 0);
  } else {
    res.locals.cartCount = 0;
  }
  next();
});

// Import Routes
const authRoutes = require('./routes/auth')(prisma);
const storeRoutes = require('./routes/store')(prisma);

app.use('/auth', authRoutes);
app.use('/', storeRoutes);

// Function to copy generated images into public images folder if they exist
const setupStaticImages = () => {
  const publicImagesDir = path.join(__dirname, 'public', 'images');
  if (!fs.existsSync(publicImagesDir)) {
    fs.mkdirSync(publicImagesDir, { recursive: true });
  }

  // Look for generated files in parent brain folder
  // (We'll copy them using command line or script dynamically, but let's have a fallback logic here)
  const filesToCopy = [
    { srcName: 'keyboard', dest: 'keyboard.png' },
    { srcName: 'mouse', dest: 'mouse.png' },
    { srcName: 'deskpad', dest: 'deskpad.png' },
    { srcName: 'headphones', dest: 'headphones.png' }
  ];

  const artifactDir = path.join('C:', 'Users', 'DELL', '.gemini', 'antigravity-ide', 'brain', 'b5bd27d4-da1c-4598-830f-a98a26361fb0');
  
  try {
    if (fs.existsSync(artifactDir)) {
      const artifactFiles = fs.readdirSync(artifactDir);
      filesToCopy.forEach(item => {
        const destPath = path.join(publicImagesDir, item.dest);
        if (!fs.existsSync(destPath)) {
          const match = artifactFiles.find(file => file.startsWith(item.srcName) && file.endsWith('.png'));
          if (match) {
            fs.copyFileSync(path.join(artifactDir, match), destPath);
            console.log(`Copied ${match} to public/images/${item.dest}`);
          }
        }
      });
    }
  } catch (err) {
    console.error('Error setting up static images:', err);
  }
};

// Seeding logic
const seedDatabase = async () => {
  try {
    const categoryCount = await prisma.category.count();
    if (categoryCount === 0) {
      console.log('Seeding categories...');
      const electronics = await prisma.category.create({ data: { name: 'Electronics' } });
      const accessories = await prisma.category.create({ data: { name: 'Accessories' } });
      const office = await prisma.category.create({ data: { name: 'Office' } });

      console.log('Seeding products...');
      await prisma.product.createMany({
        data: [
          {
            name: 'Apex Mechanical Keyboard',
            description: 'Custom hot-swappable tactile keyboard with premium PBT keycaps and vibrant RGB backlighting.',
            price: 129.99,
            stock: 10,
            imageUrl: '/images/keyboard.png',
            categoryId: electronics.id
          },
          {
            name: 'Ergonomic Vertical Mouse',
            description: 'Wireless ergonomic mouse designed to reduce wrist strain and improve long-term productivity.',
            price: 89.50,
            stock: 15,
            imageUrl: '/images/mouse.png',
            categoryId: accessories.id
          },
          {
            name: 'Premium Felt Desk Pad',
            description: 'Anti-slip wool felt desk blotter providing a cozy and clean surface for your keyboard and mouse.',
            price: 29.99,
            stock: 20,
            imageUrl: '/images/deskpad.png',
            categoryId: office.id
          },
          {
            name: 'Apex Noise Cancelling Headphones',
            description: 'High-fidelity audio with active hybrid noise cancellation and comfortable plush memory foam cushions.',
            price: 249.99,
            stock: 5,
            imageUrl: '/images/headphones.png',
            categoryId: electronics.id
          },
          {
            name: 'USB-C travel hub',
            description: 'Compact 8-in-1 USB-C hub with 4K HDMI, SD reader, and pass-through Power Delivery support.',
            price: 49.99,
            stock: 0, // Out of stock for testing
            imageUrl: '/images/mouse.png',
            categoryId: electronics.id
          }
        ]
      });
      console.log('Database seeded successfully.');
    }
  } catch (err) {
    console.error('Error during database seeding:', err);
  }
};

// Start Server after initializing resources
const init = async () => {
  setupStaticImages();
  await seedDatabase();
  if (require.main === module) {
    app.listen(PORT, () => {
      console.log(`Server is running at http://localhost:${PORT}`);
    });
  }
};

init().catch(err => {
  console.error('Failed to initialize server:', err);
});

module.exports = app; // For testing
