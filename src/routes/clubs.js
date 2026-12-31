const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const addMemberSchema = z.object({
  user_id: z.number().int().positive(),
  club_role: z.enum(['BOARD', 'CORE', 'ORGANIZER']).default('ORGANIZER')
});

// Public: list all clubs & chapters
router.get('/', (req, res) => {
  const db = getDb();
  const clubs = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM club_members cm WHERE cm.club_id = c.id) AS organizer_count,
      (SELECT COUNT(*) FROM events e WHERE e.club_id = c.id AND e.status = 'PUBLISHED') AS published_events_count
    FROM clubs c
    ORDER BY c.name ASC
  `).all();
  return res.json({ data: clubs });
});

// Public: club details + its published events
router.get('/:slug', (req, res) => {
  const db = getDb();
  const club = db.prepare('SELECT * FROM clubs WHERE slug = ?').get(req.params.slug);
  if (!club) return res.status(404).json({ error: 'Club not found' });

  const events = db.prepare(`
    SELECT e.id, e.title, e.category, e.starts_at, e.ends_at, e.capacity, e.od_provided, v.name AS venue_name
    FROM events e
    JOIN venues v ON v.id = e.venue_id
    WHERE e.club_id = ? AND e.status = 'PUBLISHED'
    ORDER BY e.starts_at ASC
  `).all(club.id);

  return res.json({ data: { ...club, events } });
});

// Board Organizer: add another organizer/core member to their club
router.post('/:id/members', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const db = getDb();
  const callerRole = db.prepare(
    'SELECT club_role FROM club_members WHERE club_id = ? AND user_id = ?'
  ).get(req.params.id, req.user.id);

  if (!callerRole || callerRole.club_role !== 'BOARD') {
    return res.status(403).json({ error: 'Only BOARD members can add organizers to this club' });
  }

  const targetUser = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'ORGANIZER'")
    .get(parsed.data.user_id);
  if (!targetUser) {
    return res.status(404).json({ error: 'Target organizer account not found' });
  }

  db.prepare(`
    INSERT OR REPLACE INTO club_members (club_id, user_id, club_role)
    VALUES (?, ?, ?)
  `).run(req.params.id, parsed.data.user_id, parsed.data.club_role);

  return res.status(201).json({ message: 'Club organizer added successfully' });
});

module.exports = router;