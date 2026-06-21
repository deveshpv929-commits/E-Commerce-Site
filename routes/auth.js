const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');

module.exports = (prisma) => {
  // GET Register Page
  router.get('/register', (req, res) => {
    if (req.session.userId) {
      return res.redirect('/');
    }
    res.render('register', { title: 'Register', activePage: 'register' });
  });

  // POST Register Handle
  router.post('/register', async (req, res) => {
    const { username, email, password, confirmPassword } = req.body;
    
    if (password !== confirmPassword) {
      return res.render('register', {
        title: 'Register',
        activePage: 'register',
        error: 'Passwords do not match',
        values: { username, email }
      });
    }

    try {
      // Check if user exists
      const existingUser = await prisma.user.findFirst({
        where: {
          OR: [
            { username: username },
            { email: email }
          ]
        }
      });

      if (existingUser) {
        return res.render('register', {
          title: 'Register',
          activePage: 'register',
          error: 'Username or email already taken',
          values: { username, email }
        });
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Create user
      const user = await prisma.user.create({
        data: {
          username,
          email,
          password: hashedPassword
        }
      });

      // Log the user in
      req.session.userId = user.id;
      req.session.username = user.username;
      
      res.redirect('/');
    } catch (err) {
      console.error(err);
      res.render('register', {
        title: 'Register',
        activePage: 'register',
        error: 'An error occurred during registration. Please try again.',
        values: { username, email }
      });
    }
  });

  // GET Login Page
  router.get('/login', (req, res) => {
    if (req.session.userId) {
      return res.redirect('/');
    }
    res.render('login', { title: 'Login', activePage: 'login' });
  });

  // POST Login Handle
  router.post('/login', async (req, res) => {
    const { username, password } = req.body;

    try {
      const user = await prisma.user.findUnique({
        where: { username }
      });

      if (!user) {
        return res.render('login', {
          title: 'Login',
          activePage: 'login',
          error: 'Invalid username or password',
          values: { username }
        });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.render('login', {
          title: 'Login',
          activePage: 'login',
          error: 'Invalid username or password',
          values: { username }
        });
      }

      req.session.userId = user.id;
      req.session.username = user.username;

      res.redirect('/');
    } catch (err) {
      console.error(err);
      res.render('login', {
        title: 'Login',
        activePage: 'login',
        error: 'An error occurred during login. Please try again.',
        values: { username }
      });
    }
  });

  // GET Logout Handle
  router.get('/logout', (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        console.error('Error during logout session destruction:', err);
      }
      res.redirect('/');
    });
  });

  return router;
};
