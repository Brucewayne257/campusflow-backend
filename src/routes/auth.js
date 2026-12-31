const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { getDb } = require('../db/database');
const { authenticate, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['STUDENT', 'ORGANIZER']),
  reg_no: z.string().optional(),
  branch: z.string().optional(),
  year_of_study: z.number().int().min(1).max(5).optional(),
  codechef_handle: z.string().optional(),
  github_url: z.string().url().optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

router.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const {
    name,
    email,
    password,
    role,
    reg_no,
    branch,
    year_of_study,
    codechef_handle,
    github_url
  } = parsed.data;

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, reg_no, branch, year_of_study, codechef_handle, github_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    name,
    email.toLowerCase(),
    passwordHash,
    role,
    reg_no || null,
    branch || null,
    year_of_study || null,
    codechef_handle || null,
    github_url || null
  );

  const user = { id: result.lastInsertRowid, name, email: email.toLowerCase(), role };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });

  return res.status(201).json({ user, token });
});

router.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid credentials format' });
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(parsed.data.email.toLowerCase());
  if (!row || !bcrypt.compareSync(parsed.data.password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const user = { id: row.id, name: row.name, email: row.email, role: row.role };
  const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });

  return res.json({ user, token });
});

router.get('/me', authenticate, (req, res) => {
  const db = getDb();
  const user = db.prepare(`
    SELECT id, name, email, role, reg_no, branch, year_of_study, codechef_handle, github_url, created_at
    FROM users WHERE id = ?
  `).get(req.user.id);
  return res.json({ user });
});

module.exports = router;