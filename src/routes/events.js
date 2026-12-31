const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const eventSchema = z.object({
  club_id: z.number().int().positive(),
  venue_id: z.number().int().positive(),
  title: z.string().min(3),
  description: z.string().min(10),
  category: z.string().min(2),
  starts_at: z.string().datetime(),
  ends_at: z.string().datetime(),
  registration_deadline: z.string().datetime(),
  capacity: z.number().int().positive(),
  is_team_event: z.boolean().optional().default(false),
  min_team_size: z.number().int().min(1).optional().default(1),
  max_team_size: z.number().int().min(1).optional().default(1),
  od_provided: z.boolean().optional().default(false),
  tags: z.array(z.string().min(1)).optional().default([])
}).refine((d) => new Date(d.ends_at) > new Date(d.starts_at), {
  message: 'ends_at must be after starts_at'
}).refine((d) => new Date(d.registration_deadline) <= new Date(d.starts_at), {
  message: 'registration_deadline must be on or before starts_at'
}).refine((d) => d.max_team_size >= d.min_team_size, {
  message: 'max_team_size must be greater than or equal to min_team_size'
});

const statusSchema = z.object({
  status: z.enum(['PUBLISHED', 'CANCELLED', 'COMPLETED'])
});

const questionSchema = z.object({
  question_text: z.string().min(3),
  field_type: z.enum(['TEXT', 'URL', 'SELECT', 'BOOLEAN']).default('TEXT'),
  is_required: z.boolean().optional().default(true),
  options: z.array(z.string()).nullable().optional().default(null)
});

const announcementSchema = z.object({
  title: z.string().min(3),
  body: z.string().min(5)
});

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional().default('')
});

function isClubOrganizer(db, clubId, userId) {
  return !!db.prepare(
    'SELECT 1 FROM club_members WHERE club_id = ? AND user_id = ?'
  ).get(clubId, userId);
}

function logAudit(db, actorId, action, entityType, entityId, details = {}) {
  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(actorId, action, entityType, entityId, JSON.stringify(details));
}

function syncEventTags(db, eventId, tagNames) {
  db.prepare('DELETE FROM event_tags WHERE event_id = ?').run(eventId);
  const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
  const getTag = db.prepare('SELECT id FROM tags WHERE name = ?');
  const linkTag = db.prepare('INSERT OR IGNORE INTO event_tags (event_id, tag_id) VALUES (?, ?)');

  for (const rawName of tagNames) {
    const clean = rawName.trim();
    if (!clean) continue;
    insertTag.run(clean);
    const tag = getTag.get(clean);
    if (tag) linkTag.run(eventId, tag.id);
  }
}

// Public: list all VIT venues (helps organizers pick valid venue_id)
router.get('/meta/venues', (req, res) => {
  const db = getDb();
  const venues = db.prepare('SELECT * FROM venues ORDER BY building ASC, name ASC').all();
  return res.json({ data: venues });
});

// Public: list all discovery tags
router.get('/meta/tags', (req, res) => {
  const db = getDb();
  const tags = db.prepare('SELECT * FROM tags ORDER BY name ASC').all();
  return res.json({ data: tags });
});

// Public discovery: only PUBLISHED events are visible
router.get('/', (req, res) => {
  const db = getDb();
  const {
    search,
    category,
    club,
    tag,
    od_provided,
    is_team_event,
    upcoming,
    page = '1',
    limit = '10'
  } = req.query;

  const conditions = ["e.status = 'PUBLISHED'"];
  const params = [];

  if (search) {
    conditions.push('(e.title LIKE ? OR e.description LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category) {
    conditions.push('LOWER(e.category) = LOWER(?)');
    params.push(category);
  }
  if (club) {
    conditions.push('(LOWER(c.slug) = LOWER(?) OR LOWER(c.name) LIKE LOWER(?))');
    params.push(club, `%${club}%`);
  }
  if (tag) {
    conditions.push(`
      EXISTS (
        SELECT 1 FROM event_tags et
        JOIN tags t ON t.id = et.tag_id
        WHERE et.event_id = e.id AND LOWER(t.name) = LOWER(?)
      )
    `);
    params.push(tag);
  }
  if (od_provided === 'true') {
    conditions.push('e.od_provided = 1');
  }
  if (is_team_event === 'true') {
    conditions.push('e.is_team_event = 1');
  }
  if (upcoming === 'true') {
    conditions.push("e.starts_at >= datetime('now')");
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
  const offset = (pageNum - 1) * limitNum;

  const whereClause = conditions.join(' AND ');

  const rows = db.prepare(`
    SELECT e.*,
      c.name AS club_name,
      c.slug AS club_slug,
      v.name AS venue_name,
      v.building AS venue_building,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'CONFIRMED') AS confirmed_count,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'WAITLISTED') AS waitlist_count,
      (SELECT GROUP_CONCAT(t.name, ',') FROM event_tags et JOIN tags t ON t.id = et.tag_id WHERE et.event_id = e.id) AS tag_list
    FROM events e
    JOIN clubs c ON c.id = e.club_id
    JOIN venues v ON v.id = e.venue_id
    WHERE ${whereClause}
    ORDER BY e.starts_at ASC
    LIMIT ? OFFSET ?
  `).all(...params, limitNum, offset);

  const events = rows.map((row) => ({
    ...row,
    tags: row.tag_list ? row.tag_list.split(',') : [],
    tag_list: undefined
  }));

  const total = db.prepare(`
    SELECT COUNT(*) AS count
    FROM events e
    JOIN clubs c ON c.id = e.club_id
    WHERE ${whereClause}
  `).get(...params).count;

  return res.json({
    data: events,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum)
    }
  });
});

// Organizer: list all events for clubs they belong to (includes DRAFTs)
router.get('/mine', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const db = getDb();
  const events = db.prepare(`
    SELECT e.*,
      c.name AS club_name,
      v.name AS venue_name,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'CONFIRMED') AS confirmed_count,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'WAITLISTED') AS waitlist_count,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.checked_in = 1) AS checked_in_count
    FROM events e
    JOIN clubs c ON c.id = e.club_id
    JOIN venues v ON v.id = e.venue_id
    JOIN club_members cm ON cm.club_id = e.club_id
    WHERE cm.user_id = ?
    ORDER BY e.created_at DESC
  `).all(req.user.id);

  return res.json({ data: events });
});

// Public: full event details (hides DRAFTs)
router.get('/:id', (req, res) => {
  const db = getDb();
  const event = db.prepare(`
    SELECT e.*,
      c.name AS club_name,
      c.slug AS club_slug,
      v.name AS venue_name,
      v.building AS venue_building,
      v.max_capacity AS venue_max_capacity,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'CONFIRMED') AS confirmed_count,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'WAITLISTED') AS waitlist_count
    FROM events e
    JOIN clubs c ON c.id = e.club_id
    JOIN venues v ON v.id = e.venue_id
    WHERE e.id = ?
  `).get(req.params.id);

  if (!event || event.status === 'DRAFT') {
    return res.status(404).json({ error: 'Event not found' });
  }

  const tags = db.prepare(`
    SELECT t.name FROM event_tags et
    JOIN tags t ON t.id = et.tag_id
    WHERE et.event_id = ?
  `).all(event.id).map((t) => t.name);

  const questions = db.prepare(
    'SELECT id, question_text, field_type, is_required, options_json FROM event_questions WHERE event_id = ?'
  ).all(event.id).map((q) => ({
    ...q,
    options: q.options_json ? JSON.parse(q.options_json) : null,
    options_json: undefined
  }));

  const announcements = db.prepare(`
    SELECT a.id, a.title, a.body, a.created_at, u.name AS author_name
    FROM event_announcements a
    JOIN users u ON u.id = a.author_id
    WHERE a.event_id = ?
    ORDER BY a.created_at DESC
  `).all(event.id);

  const feedbackSummary = db.prepare(
    'SELECT COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg_rating FROM event_feedback WHERE event_id = ?'
  ).get(event.id);

  return res.json({
    data: {
      ...event,
      tags,
      questions,
      announcements,
      feedback_summary: feedbackSummary
    }
  });
});

// Organizer: create DRAFT event with club RBAC + venue clash check
router.post('/', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const d = parsed.data;
  const db = getDb();

  if (!isClubOrganizer(db, d.club_id, req.user.id)) {
    return res.status(403).json({ error: 'You are not an authorized organizer for this club' });
  }

  const venue = db.prepare('SELECT * FROM venues WHERE id = ?').get(d.venue_id);
  if (!venue) {
    return res.status(404).json({ error: 'Venue not found' });
  }
  if (d.capacity > venue.max_capacity) {
    return res.status(400).json({
      error: `Event capacity (${d.capacity}) exceeds ${venue.name} limit (${venue.max_capacity})`
    });
  }

  const clash = db.prepare(`
    SELECT id, title FROM events
    WHERE venue_id = ? AND status IN ('DRAFT', 'PUBLISHED')
      AND starts_at < ? AND ends_at > ?
  `).get(d.venue_id, d.ends_at, d.starts_at);

  if (clash) {
    return res.status(409).json({
      error: `Venue clash: "${clash.title}" is already scheduled in ${venue.name} during this time slot`
    });
  }

  const createTx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO events (
        club_id, venue_id, created_by, title, description, category,
        starts_at, ends_at, registration_deadline, capacity,
        is_team_event, min_team_size, max_team_size, od_provided, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT')
    `).run(
      d.club_id, d.venue_id, req.user.id, d.title, d.description, d.category,
      d.starts_at, d.ends_at, d.registration_deadline, d.capacity,
      d.is_team_event ? 1 : 0, d.min_team_size, d.max_team_size, d.od_provided ? 1 : 0
    );

    const newId = result.lastInsertRowid;
    syncEventTags(db, newId, d.tags);
    logAudit(db, req.user.id, 'CREATE_EVENT', 'EVENT', newId, { title: d.title });
    return db.prepare('SELECT * FROM events WHERE id = ?').get(newId);
  });

  const created = createTx();
  return res.status(201).json({ data: created });
});

// Organizer: update an event belonging to their club
router.put('/:id', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized to edit events for this club' });
  }

  const d = parsed.data;
  const venue = db.prepare('SELECT * FROM venues WHERE id = ?').get(d.venue_id);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  if (d.capacity > venue.max_capacity) {
    return res.status(400).json({
      error: `Event capacity (${d.capacity}) exceeds ${venue.name} limit (${venue.max_capacity})`
    });
  }

  const clash = db.prepare(`
    SELECT id, title FROM events
    WHERE venue_id = ? AND id != ? AND status IN ('DRAFT', 'PUBLISHED')
      AND starts_at < ? AND ends_at > ?
  `).get(d.venue_id, event.id, d.ends_at, d.starts_at);

  if (clash) {
    return res.status(409).json({
      error: `Venue clash with "${clash.title}" in ${venue.name}`
    });
  }

  const updateTx = db.transaction(() => {
    db.prepare(`
      UPDATE events
      SET venue_id = ?, title = ?, description = ?, category = ?,
          starts_at = ?, ends_at = ?, registration_deadline = ?, capacity = ?,
          is_team_event = ?, min_team_size = ?, max_team_size = ?, od_provided = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      d.venue_id, d.title, d.description, d.category,
      d.starts_at, d.ends_at, d.registration_deadline, d.capacity,
      d.is_team_event ? 1 : 0, d.min_team_size, d.max_team_size, d.od_provided ? 1 : 0,
      event.id
    );
    syncEventTags(db, event.id, d.tags);
    logAudit(db, req.user.id, 'UPDATE_EVENT', 'EVENT', event.id, { title: d.title });
    return db.prepare('SELECT * FROM events WHERE id = ?').get(event.id);
  });

  return res.json({ data: updateTx() });
});

// Organizer: publish, cancel, or complete event
router.patch('/:id/status', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized for this club' });
  }

  if (event.status === 'CANCELLED' || event.status === 'COMPLETED') {
    return res.status(400).json({ error: `Cannot transition event from ${event.status}` });
  }

  const nextStatus = parsed.data.status;
  db.prepare("UPDATE events SET status = ?, updated_at = datetime('now') WHERE id = ?")
    .run(nextStatus, event.id);

  logAudit(db, req.user.id, 'STATUS_CHANGE', 'EVENT', event.id, {
    from: event.status,
    to: nextStatus
  });

  const updated = db.prepare('SELECT * FROM events WHERE id = ?').get(event.id);
  return res.json({ data: updated });
});

// Organizer: add custom registration form question (replaces Google Forms)
router.post('/:id/questions', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized for this club' });
  }

  const q = parsed.data;
  const result = db.prepare(`
    INSERT INTO event_questions (event_id, question_text, field_type, is_required, options_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    event.id,
    q.question_text,
    q.field_type,
    q.is_required ? 1 : 0,
    q.options ? JSON.stringify(q.options) : null
  );

  return res.status(201).json({
    data: {
      id: result.lastInsertRowid,
      event_id: event.id,
      question_text: q.question_text,
      field_type: q.field_type,
      is_required: q.is_required,
      options: q.options
    }
  });
});

// Public: get custom questions for an event
router.get('/:id/questions', (req, res) => {
  const db = getDb();
  const questions = db.prepare(
    'SELECT id, question_text, field_type, is_required, options_json FROM event_questions WHERE event_id = ?'
  ).all(req.params.id).map((q) => ({
    ...q,
    options: q.options_json ? JSON.parse(q.options_json) : null,
    options_json: undefined
  }));
  return res.json({ data: questions });
});

// Organizer: post an announcement (replaces WhatsApp spam)
router.post('/:id/announcements', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized for this club' });
  }

  const { title, body } = parsed.data;
  const result = db.prepare(`
    INSERT INTO event_announcements (event_id, author_id, title, body)
    VALUES (?, ?, ?, ?)
  `).run(event.id, req.user.id, title, body);

  logAudit(db, req.user.id, 'POST_ANNOUNCEMENT', 'EVENT', event.id, { title });

  return res.status(201).json({
    data: { id: result.lastInsertRowid, event_id: event.id, title, body }
  });
});

// Public: list announcements for an event
router.get('/:id/announcements', (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT a.id, a.title, a.body, a.created_at, u.name AS author_name
    FROM event_announcements a
    JOIN users u ON u.id = a.author_id
    WHERE a.event_id = ?
    ORDER BY a.created_at DESC
  `).all(req.params.id);
  return res.json({ data: rows });
});

// Student: submit feedback for a COMPLETED event they registered for
router.post('/:id/feedback', authenticate, requireRole('STUDENT'), (req, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
  }

  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event || event.status !== 'COMPLETED') {
    return res.status(400).json({ error: 'Feedback can only be submitted for COMPLETED events' });
  }

  const reg = db.prepare(
    "SELECT id FROM registrations WHERE event_id = ? AND student_id = ? AND status = 'CONFIRMED'"
  ).get(event.id, req.user.id);
  if (!reg) {
    return res.status(403).json({ error: 'Only confirmed participants can submit feedback' });
  }

  try {
    const result = db.prepare(`
      INSERT INTO event_feedback (event_id, student_id, rating, comment)
      VALUES (?, ?, ?, ?)
    `).run(event.id, req.user.id, parsed.data.rating, parsed.data.comment);
    return res.status(201).json({ data: { id: result.lastInsertRowid, ...parsed.data } });
  } catch {
    return res.status(409).json({ error: 'You have already submitted feedback for this event' });
  }
});

// Public: list event feedback
router.get('/:id/feedback', (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT f.id, f.rating, f.comment, f.created_at, u.name AS student_name
    FROM event_feedback f
    JOIN users u ON u.id = f.student_id
    WHERE f.event_id = ?
    ORDER BY f.created_at DESC
  `).all(req.params.id);

  const summary = db.prepare(
    'SELECT COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg_rating FROM event_feedback WHERE event_id = ?'
  ).get(req.params.id);

  return res.json({ summary, data: rows });
});

module.exports = router;