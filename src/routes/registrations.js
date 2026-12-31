const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { getDb } = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const createTeamSchema = z.object({
  name: z.string().min(2).max(50)
});

const registerBodySchema = z.object({
  team_invite_code: z.string().optional(),
  answers: z.array(
    z.object({
      question_id: z.number().int().positive(),
      answer_text: z.string().min(1)
    })
  ).optional().default([])
});

function isClubOrganizer(db, clubId, userId) {
  return !!db.prepare(
    'SELECT 1 FROM club_members WHERE club_id = ? AND user_id = ?'
  ).get(clubId, userId);
}

// Student: save/bookmark an event
router.post('/events/:id/save', authenticate, requireRole('STUDENT'), (req, res) => {
  const db = getDb();
  const event = db.prepare("SELECT id FROM events WHERE id = ? AND status = 'PUBLISHED'").get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Published event not found' });

  db.prepare('INSERT OR IGNORE INTO saved_events (student_id, event_id) VALUES (?, ?)')
    .run(req.user.id, event.id);

  return res.status(201).json({ message: 'Event saved' });
});

// Student: unsave an event
router.delete('/events/:id/save', authenticate, requireRole('STUDENT'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM saved_events WHERE student_id = ? AND event_id = ?')
    .run(req.user.id, req.params.id);
  return res.json({ message: 'Event removed from saved list' });
});

// Student: list saved events
router.get('/me/saved', authenticate, requireRole('STUDENT'), (req, res) => {
  const db = getDb();
  const events = db.prepare(`
    SELECT e.*, c.name AS club_name, v.name AS venue_name, s.saved_at
    FROM saved_events s
    JOIN events e ON e.id = s.event_id
    JOIN clubs c ON c.id = e.club_id
    JOIN venues v ON v.id = e.venue_id
    WHERE s.student_id = ? AND e.status = 'PUBLISHED'
    ORDER BY s.saved_at DESC
  `).all(req.user.id);
  return res.json({ data: events });
});

// Student: create a team for a team event (e.g., DEVSOC Hackathon)
router.post('/events/:id/teams', authenticate, requireRole('STUDENT'), (req, res) => {
  const parsed = createTeamSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid team name' });
  }

  const db = getDb();
  const event = db.prepare("SELECT * FROM events WHERE id = ? AND status = 'PUBLISHED'").get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Published event not found' });
  if (!event.is_team_event) {
    return res.status(400).json({ error: 'This event does not support teams' });
  }

  const inviteCode = `CF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  try {
    const result = db.prepare(`
      INSERT INTO teams (event_id, name, invite_code, leader_id)
      VALUES (?, ?, ?, ?)
    `).run(event.id, parsed.data.name.trim(), inviteCode, req.user.id);

    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(result.lastInsertRowid);
    return res.status(201).json({ data: team });
  } catch {
    return res.status(409).json({ error: 'Team name already taken for this event' });
  }
});

// Student: register for an event (atomic capacity + waitlist + team + custom form answers)
router.post('/events/:id/register', authenticate, requireRole('STUDENT'), (req, res) => {
  const parsed = registerBodySchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid registration payload', details: parsed.error.flatten() });
  }

  const { team_invite_code, answers } = parsed.data;
  const db = getDb();

  const registerTx = db.transaction((studentId, eventId) => {
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    if (!event || event.status !== 'PUBLISHED') {
      return { code: 404, body: { error: 'Published event not found' } };
    }

    if (new Date(event.registration_deadline) < new Date()) {
      return { code: 400, body: { error: 'Registration deadline has passed' } };
    }

    const existing = db.prepare(
      'SELECT * FROM registrations WHERE student_id = ? AND event_id = ?'
    ).get(studentId, eventId);

    if (existing && existing.status !== 'CANCELLED') {
      return { code: 409, body: { error: `Already registered (${existing.status})` } };
    }

    // Validate required custom form questions
    const requiredQuestions = db.prepare(
      'SELECT id, question_text FROM event_questions WHERE event_id = ? AND is_required = 1'
    ).all(eventId);

    const answerMap = new Map(answers.map((a) => [a.question_id, a.answer_text]));
    for (const rq of requiredQuestions) {
      if (!answerMap.has(rq.id)) {
        return {
          code: 400,
          body: { error: `Missing answer for required question: "${rq.question_text}" (question_id: ${rq.id})` }
        };
      }
    }

    // Resolve team if provided
    let teamId = null;
    if (team_invite_code) {
      if (!event.is_team_event) {
        return { code: 400, body: { error: 'This event does not use teams' } };
      }
      const team = db.prepare(
        'SELECT * FROM teams WHERE event_id = ? AND invite_code = ?'
      ).get(eventId, team_invite_code);
      if (!team) {
        return { code: 404, body: { error: 'Invalid team invite code for this event' } };
      }
      const teamMembers = db.prepare(
        "SELECT COUNT(*) AS c FROM registrations WHERE team_id = ? AND status != 'CANCELLED'"
      ).get(team.id).c;
      if (teamMembers >= event.max_team_size) {
        return { code: 400, body: { error: `Team "${team.name}" is already full (max ${event.max_team_size})` } };
      }
      teamId = team.id;
    }

    const confirmedCount = db.prepare(
      "SELECT COUNT(*) AS c FROM registrations WHERE event_id = ? AND status = 'CONFIRMED'"
    ).get(eventId).c;

    const assignedStatus = confirmedCount < event.capacity ? 'CONFIRMED' : 'WAITLISTED';
    let regId;

    if (existing && existing.status === 'CANCELLED') {
      db.prepare(`
        UPDATE registrations
        SET status = ?, team_id = ?, checked_in = 0, checked_in_at = NULL,
            checked_in_by = NULL, registered_at = datetime('now')
        WHERE id = ?
      `).run(assignedStatus, teamId, existing.id);
      regId = existing.id;
      db.prepare('DELETE FROM registration_answers WHERE registration_id = ?').run(regId);
    } else {
      const result = db.prepare(`
        INSERT INTO registrations (student_id, event_id, team_id, status)
        VALUES (?, ?, ?, ?)
      `).run(studentId, eventId, teamId, assignedStatus);
      regId = result.lastInsertRowid;
    }

    // Save custom form answers
    const insertAnswer = db.prepare(`
      INSERT INTO registration_answers (registration_id, question_id, answer_text)
      VALUES (?, ?, ?)
    `);
    for (const ans of answers) {
      const validQ = db.prepare(
        'SELECT id FROM event_questions WHERE id = ? AND event_id = ?'
      ).get(ans.question_id, eventId);
      if (validQ) {
        insertAnswer.run(regId, ans.question_id, ans.answer_text);
      }
    }

    return {
      code: 201,
      body: { data: db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId) }
    };
  });

  const outcome = registerTx(req.user.id, Number(req.params.id));
  return res.status(outcome.code).json(outcome.body);
});

// Student: cancel registration & auto-promote oldest waitlisted student
router.delete('/events/:id/register', authenticate, requireRole('STUDENT'), (req, res) => {
  const db = getDb();

  const cancelTx = db.transaction((studentId, eventId) => {
    const reg = db.prepare(
      "SELECT * FROM registrations WHERE student_id = ? AND event_id = ? AND status != 'CANCELLED'"
    ).get(studentId, eventId);

    if (!reg) {
      return { code: 404, body: { error: 'Active registration not found' } };
    }

    db.prepare("UPDATE registrations SET status = 'CANCELLED' WHERE id = ?").run(reg.id);

    let promotedRegistrationId = null;
    if (reg.status === 'CONFIRMED') {
      const nextInLine = db.prepare(`
        SELECT id FROM registrations
        WHERE event_id = ? AND status = 'WAITLISTED'
        ORDER BY registered_at ASC, id ASC
        LIMIT 1
      `).get(eventId);

      if (nextInLine) {
        db.prepare("UPDATE registrations SET status = 'CONFIRMED' WHERE id = ?").run(nextInLine.id);
        promotedRegistrationId = nextInLine.id;
      }
    }

    return {
      code: 200,
      body: {
        message: 'Registration cancelled',
        promoted_registration_id: promotedRegistrationId
      }
    };
  });

  const outcome = cancelTx(req.user.id, Number(req.params.id));
  return res.status(outcome.code).json(outcome.body);
});

// Student: list my registrations
router.get('/me/registrations', authenticate, requireRole('STUDENT'), (req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT r.id AS registration_id, r.status AS registration_status, r.checked_in, r.registered_at,
           e.id AS event_id, e.title, e.starts_at, e.ends_at, e.od_provided,
           c.name AS club_name, v.name AS venue_name, t.name AS team_name
    FROM registrations r
    JOIN events e ON e.id = r.event_id
    JOIN clubs c ON c.id = e.club_id
    JOIN venues v ON v.id = e.venue_id
    LEFT JOIN teams t ON t.id = r.team_id
    WHERE r.student_id = ?
    ORDER BY r.registered_at DESC
  `).all(req.user.id);

  return res.json({ data: rows });
});

// Organizer: view participants (supports ?status=CONFIRMED and ?format=csv)
router.get('/events/:id/registrations', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized for this club' });
  }

  const { status, format } = req.query;
  const params = [event.id];
  let statusFilter = '';
  if (status) {
    statusFilter = 'AND r.status = ?';
    params.push(status);
  }

  const participants = db.prepare(`
    SELECT r.id AS registration_id, u.name, u.email, u.reg_no, u.branch, u.codechef_handle,
           t.name AS team_name, r.status, r.checked_in, r.checked_in_at, r.registered_at
    FROM registrations r
    JOIN users u ON u.id = r.student_id
    LEFT JOIN teams t ON t.id = r.team_id
    WHERE r.event_id = ? ${statusFilter}
    ORDER BY r.registered_at ASC
  `).all(...params);

  if (format === 'csv') {
    const header = 'registration_id,name,email,reg_no,branch,codechef_handle,team_name,status,checked_in,registered_at';
    const lines = participants.map((p) =>
      [
        p.registration_id,
        `"${p.name}"`,
        p.email,
        p.reg_no || '',
        `"${p.branch || ''}"`,
        p.codechef_handle || '',
        `"${p.team_name || ''}"`,
        p.status,
        p.checked_in,
        p.registered_at
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="event-${event.id}-participants.csv"`);
    return res.send([header, ...lines].join('\n'));
  }

  return res.json({
    event: { id: event.id, title: event.title, capacity: event.capacity, status: event.status },
    count: participants.length,
    data: participants
  });
});

// Organizer: check in a confirmed participant
router.patch('/events/:id/registrations/:regId/check-in', authenticate, requireRole('ORGANIZER'), (req, res) => {
  const db = getDb();
  const event = db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  if (!isClubOrganizer(db, event.club_id, req.user.id)) {
    return res.status(403).json({ error: 'Not authorized for this club' });
  }

  const reg = db.prepare('SELECT * FROM registrations WHERE id = ? AND event_id = ?')
    .get(req.params.regId, event.id);
  if (!reg) return res.status(404).json({ error: 'Registration not found' });
  if (reg.status !== 'CONFIRMED') {
    return res.status(400).json({ error: 'Only CONFIRMED participants can be checked in' });
  }

  db.prepare(`
    UPDATE registrations
    SET checked_in = 1, checked_in_at = datetime('now'), checked_in_by = ?
    WHERE id = ?
  `).run(req.user.id, reg.id);

  db.prepare(`
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json)
    VALUES (?, 'CHECK_IN', 'REGISTRATION', ?, ?)
  `).run(req.user.id, reg.id, JSON.stringify({ event_id: event.id }));

  return res.json({ message: 'Participant checked in', registration_id: reg.id });
});

module.exports = router;