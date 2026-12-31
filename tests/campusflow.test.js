process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test_secret';

const request = require('supertest');
const app = require('../src/app');
const { getDb, resetDb } = require('../src/db/database');

let aidenToken;
let harshilToken;
let riyaToken;
let clubId;
let venueId;
let eventId;
let questionId;

beforeAll(async () => {
  resetDb();
  const db = getDb();

  clubId = db.prepare(`
    INSERT INTO clubs (name, slug, category, description, instagram_handle)
    VALUES ('CodeChef-VIT', 'codechef-vit', 'CHAPTER', 'Competitive programming and dev chapter.', '@codechefvit')
  `).run().lastInsertRowid;

  venueId = db.prepare(`
    INSERT INTO venues (name, building, max_capacity, has_projector)
    VALUES ('SJT 304', 'Silver Jubilee Tower', 80, 1)
  `).run().lastInsertRowid;

  const aidenRes = await request(app).post('/api/auth/register').send({
    name: 'Aiden',
    email: 'aiden@vitstudent.ac.in',
    password: 'Password123!',
    role: 'ORGANIZER',
    reg_no: '24BCE0042'
  });
  aidenToken = aidenRes.body.token;

  db.prepare(`
    INSERT INTO club_members (club_id, user_id, club_role)
    VALUES (?, ?, 'BOARD')
  `).run(clubId, aidenRes.body.user.id);

  const harshilRes = await request(app).post('/api/auth/register').send({
    name: 'Harshil',
    email: 'harshil@vitstudent.ac.in',
    password: 'Password123!',
    role: 'STUDENT',
    reg_no: '26BIT0101',
    codechef_handle: 'harshil_dev'
  });
  harshilToken = harshilRes.body.token;

  const riyaRes = await request(app).post('/api/auth/register').send({
    name: 'Riya',
    email: 'riya@vitstudent.ac.in',
    password: 'Password123!',
    role: 'STUDENT',
    reg_no: '26BCE0214'
  });
  riyaToken = riyaRes.body.token;
});

afterAll(() => resetDb());

describe('CampusFlow 15-Table Backend Suite', () => {
  test('Aiden creates a DRAFT workshop and it stays hidden from students', async () => {
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${aidenToken}`)
      .send({
        club_id: clubId,
        venue_id: venueId,
        title: 'Graph Theory & DP Workshop',
        description: 'Hands-on CodeChef-VIT workshop on graphs and dynamic programming.',
        category: 'Workshop',
        starts_at: '2027-02-10T14:00:00Z',
        ends_at: '2027-02-10T17:00:00Z',
        registration_deadline: '2027-02-09T23:59:00Z',
        capacity: 1,
        od_provided: true,
        tags: ['Competitive Programming', 'DSA']
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.data.status).toBe('DRAFT');
    eventId = res.body.data.id;

    const publicList = await request(app).get('/api/events');
    expect(publicList.body.data.length).toBe(0);
  });

  test('Blocks overlapping venue booking (clash detection)', async () => {
    const clashRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${aidenToken}`)
      .send({
        club_id: clubId,
        venue_id: venueId,
        title: 'Clashing Session',
        description: 'Attempt to book the same room during an overlapping slot.',
        category: 'Workshop',
        starts_at: '2027-02-10T15:00:00Z',
        ends_at: '2027-02-10T18:00:00Z',
        registration_deadline: '2027-02-09T23:59:00Z',
        capacity: 20
      });

    expect(clashRes.statusCode).toBe(409);
  });

  test('Student cannot publish an event (RBAC)', async () => {
    const res = await request(app)
      .patch(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${harshilToken}`)
      .send({ status: 'PUBLISHED' });

    expect(res.statusCode).toBe(403);
  });

  test('Aiden adds a custom form question, publishes event, and Harshil saves it', async () => {
    const qRes = await request(app)
      .post(`/api/events/${eventId}/questions`)
      .set('Authorization', `Bearer ${aidenToken}`)
      .send({
        question_text: 'What is your CodeChef handle?',
        field_type: 'TEXT',
        is_required: true
      });
    expect(qRes.statusCode).toBe(201);
    questionId = qRes.body.data.id;

    const pubRes = await request(app)
      .patch(`/api/events/${eventId}/status`)
      .set('Authorization', `Bearer ${aidenToken}`)
      .send({ status: 'PUBLISHED' });
    expect(pubRes.statusCode).toBe(200);

    const discoverRes = await request(app).get('/api/events?tag=DSA');
    expect(discoverRes.body.data.length).toBe(1);

    const saveRes = await request(app)
      .post(`/api/events/${eventId}/save`)
      .set('Authorization', `Bearer ${harshilToken}`);
    expect(saveRes.statusCode).toBe(201);
  });

  test('Enforces custom form answers, waitlist overflow, auto-promotion, and CSV export', async () => {
    const missingAns = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${harshilToken}`)
      .send({ answers: [] });
    expect(missingAns.statusCode).toBe(400);

    const r1 = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${harshilToken}`)
      .send({ answers: [{ question_id: questionId, answer_text: 'harshil_dev' }] });
    expect(r1.statusCode).toBe(201);
    expect(r1.body.data.status).toBe('CONFIRMED');

    const dup = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${harshilToken}`)
      .send({ answers: [{ question_id: questionId, answer_text: 'harshil_dev' }] });
    expect(dup.statusCode).toBe(409);

    const r2 = await request(app)
      .post(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${riyaToken}`)
      .send({ answers: [{ question_id: questionId, answer_text: 'riya_cp' }] });
    expect(r2.statusCode).toBe(201);
    expect(r2.body.data.status).toBe('WAITLISTED');

    const cancel = await request(app)
      .delete(`/api/events/${eventId}/register`)
      .set('Authorization', `Bearer ${harshilToken}`);
    expect(cancel.statusCode).toBe(200);
    expect(cancel.body.promoted_registration_id).toBe(r2.body.data.id);

    const csvRes = await request(app)
      .get(`/api/events/${eventId}/registrations?format=csv`)
      .set('Authorization', `Bearer ${aidenToken}`);
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('riya@vitstudent.ac.in');
  });
});