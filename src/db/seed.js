require('dotenv').config();
const bcrypt = require('bcryptjs');
const { getDb } = require('./database');

const db = getDb();
const hash = bcrypt.hashSync('Password123!', 10);

const seedAll = db.transaction(() => {
  // 1. Seed Clubs (CodeChef-VIT as flagship)
  const insertClub = db.prepare(`
    INSERT OR IGNORE INTO clubs (name, slug, category, description, instagram_handle)
    VALUES (?, ?, ?, ?, ?)
  `);
  const clubs = [
    ['CodeChef-VIT', 'codechef-vit', 'CHAPTER', 'Premier competitive programming and software development chapter at VIT Vellore.', '@codechefvit'],
    ['IEEE-CS VIT', 'ieee-cs-vit', 'CHAPTER', 'IEEE Computer Society student chapter focused on systems and research.', '@ieeecsvit'],
    ['ACM-VIT', 'acm-vit', 'CHAPTER', 'Association for Computing Machinery student chapter.', '@acmvit'],
    ['GDG on Campus VIT', 'gdg-vit', 'COMMUNITY', 'Google Developer Group building cloud, Android, and web solutions.', '@gdgvit'],
    ['CSI-VIT', 'csi-vit', 'CHAPTER', 'Computer Society of India VIT chapter.', '@csivit'],
    ['Mozilla Firefox Club VIT', 'mfc-vit', 'TECHNICAL', 'Open-source community building web and privacy-first tools.', '@mfcvit']
  ];
  clubs.forEach((c) => insertClub.run(...c));

  // 2. Seed Real VIT Vellore Venues
  const insertVenue = db.prepare(`
    INSERT OR IGNORE INTO venues (name, building, max_capacity, has_projector)
    VALUES (?, ?, ?, ?)
  `);
  const venues = [
    ['Anna Auditorium', 'Main Campus', 1200, 1],
    ['Channa Reddy Auditorium', 'Main Building', 500, 1],
    ['SJT 304', 'Silver Jubilee Tower', 80, 1],
    ['SJT 422', 'Silver Jubilee Tower', 70, 1],
    ['TT Gallery 1', 'Technology Tower', 180, 1],
    ['PRP 209', 'Pearl Research Park', 90, 1],
    ['MB 214', 'Main Building', 65, 1],
    ['CDMM 103', 'CDMM', 60, 1]
  ];
  venues.forEach((v) => insertVenue.run(...v));

  // 3. Seed 12 Users (Organizers + Students)
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (name, email, password_hash, role, reg_no, branch, year_of_study, codechef_handle, github_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const users = [
    ['Aiden', 'aiden@vitstudent.ac.in', hash, 'ORGANIZER', '24BCE0042', 'CSE Core', 3, 'aiden_ccvit', 'https://github.com/aiden-ccvit'],
    ['Meera Nair', 'meera.nair@vitstudent.ac.in', hash, 'ORGANIZER', '24BIT0088', 'IT', 3, 'meera_codes', 'https://github.com/meeranair'],
    ['Rohan Kulkarni', 'rohan.k@vitstudent.ac.in', hash, 'ORGANIZER', '24BCE0310', 'CSE AI/ML', 3, 'rohan_acm', 'https://github.com/rohank'],
    ['Ananya Iyer', 'ananya.i@vitstudent.ac.in', hash, 'ORGANIZER', '24BDS0112', 'CSE Data Science', 3, 'ananya_gdg', 'https://github.com/ananyai'],
    ['Harshil', 'harshil@vitstudent.ac.in', hash, 'STUDENT', '26BIT0101', 'IT', 1, 'harshil_dev', 'https://github.com/harshil26'],
    ['Riya Sharma', 'riya.sharma@vitstudent.ac.in', hash, 'STUDENT', '26BCE0214', 'CSE Core', 1, 'riya_cp', 'https://github.com/riyasharma'],
    ['Kabir Verma', 'kabir.v@vitstudent.ac.in', hash, 'STUDENT', '25BCE0419', 'CSE Core', 2, 'kabir_4star', 'https://github.com/kabirv'],
    ['Sneha Patel', 'sneha.p@vitstudent.ac.in', hash, 'STUDENT', '25BIT0092', 'IT', 2, 'sneha_web', 'https://github.com/snehap'],
    ['Arjun Menon', 'arjun.m@vitstudent.ac.in', hash, 'STUDENT', '26BCE0811', 'CSE IoT', 1, 'arjun_m', 'https://github.com/arjunm'],
    ['Diya Roy', 'diya.roy@vitstudent.ac.in', hash, 'STUDENT', '25BDS0054', 'CSE Data Science', 2, 'diya_ml', 'https://github.com/diyaroy'],
    ['Vikram Rao', 'vikram.r@vitstudent.ac.in', hash, 'STUDENT', '24BCE0901', 'CSE Core', 3, 'vikram_sys', 'https://github.com/vikramr'],
    ['Tanvi Joshi', 'tanvi.j@vitstudent.ac.in', hash, 'STUDENT', '26BIT0305', 'IT', 1, 'tanvi_j', 'https://github.com/tanvij']
  ];
  users.forEach((u) => insertUser.run(...u));

  // Helper lookups
  const getClub = (slug) => db.prepare('SELECT id FROM clubs WHERE slug = ?').get(slug).id;
  const getVenue = (name) => db.prepare('SELECT id FROM venues WHERE name = ?').get(name).id;
  const getUser = (email) => db.prepare('SELECT id FROM users WHERE email = ?').get(email).id;

  const ccClub = getClub('codechef-vit');
  const ieeeClub = getClub('ieee-cs-vit');
  const acmClub = getClub('acm-vit');
  const gdgClub = getClub('gdg-vit');

  const aidenId = getUser('aiden@vitstudent.ac.in');
  const meeraId = getUser('meera.nair@vitstudent.ac.in');
  const rohanId = getUser('rohan.k@vitstudent.ac.in');
  const ananyaId = getUser('ananya.i@vitstudent.ac.in');
  const harshilId = getUser('harshil@vitstudent.ac.in');
  const riyaId = getUser('riya.sharma@vitstudent.ac.in');
  const kabirId = getUser('kabir.v@vitstudent.ac.in');
  const snehaId = getUser('sneha.p@vitstudent.ac.in');

  // 4. Link Organizers to Clubs
  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO club_members (club_id, user_id, club_role) VALUES (?, ?, ?)
  `);
  insertMember.run(ccClub, aidenId, 'BOARD');
  insertMember.run(ccClub, meeraId, 'CORE');
  insertMember.run(acmClub, rohanId, 'BOARD');
  insertMember.run(gdgClub, ananyaId, 'BOARD');
  insertMember.run(ieeeClub, meeraId, 'ORGANIZER');

  // 5. Seed Tags
  const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
  ['Competitive Programming', 'Backend', 'Hackathon', 'DSA', 'Web Dev', 'AI/ML', 'Cloud', 'Beginner Friendly', 'OD Provided', 'System Design']
    .forEach((t) => insertTag.run(t));

  // 6. Seed 10 Events (skip if already seeded)
  const existingEvents = db.prepare('SELECT COUNT(*) AS c FROM events').get().c;
  if (existingEvents === 0) {
    const insertEvent = db.prepare(`
      INSERT INTO events (
        club_id, venue_id, created_by, title, description, category,
        starts_at, ends_at, registration_deadline, capacity,
        is_team_event, min_team_size, max_team_size, od_provided, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const e1 = insertEvent.run(
      ccClub, getVenue('Anna Auditorium'), aidenId,
      'DEVSOC 27: CodeChef-VIT Flagship Hackathon',
      '48-hour flagship hackathon by CodeChef-VIT with tracks in FinTech, AI, DevTools, and Campus Tech.',
      'Hackathon', '2027-02-14T09:00:00Z', '2027-02-16T11:00:00Z', '2027-02-12T23:59:00Z',
      400, 1, 2, 4, 1, 'PUBLISHED'
    ).lastInsertRowid;

    const e2 = insertEvent.run(
      ccClub, getVenue('TT Gallery 1'), aidenId,
      'CodeChef-VIT Cook-Off: Graph Theory & DP Sprint',
      'Hands-on competitive programming workshop and live rated mock contest for 1st and 2nd years.',
      'Workshop', '2027-01-20T14:00:00Z', '2027-01-20T17:30:00Z', '2027-01-19T23:59:00Z',
      150, 0, 1, 1, 1, 'PUBLISHED'
    ).lastInsertRowid;

    const e3 = insertEvent.run(
      ccClub, getVenue('SJT 304'), meeraId,
      'Backend Engineering & Scalable APIs',
      'Design production REST APIs, relational schemas, transactions, and caching.',
      'Workshop', '2027-01-22T15:00:00Z', '2027-01-22T18:00:00Z', '2027-01-21T23:59:00Z',
      2, 0, 1, 1, 0, 'PUBLISHED'
    ).lastInsertRowid;

    const e4 = insertEvent.run(
      ccClub, getVenue('PRP 209'), aidenId,
      'CodeChef-VIT Recruitment Prep & Git Internals',
      'Internal draft session for upcoming technical recruitments.',
      'Session', '2027-01-28T16:00:00Z', '2027-01-28T18:00:00Z', '2027-01-27T23:59:00Z',
      80, 0, 1, 1, 0, 'DRAFT'
    ).lastInsertRowid;

    insertEvent.run(
      acmClub, getVenue('Channa Reddy Auditorium'), rohanId,
      'Reverse Coding X',
      'Decode hidden algorithms purely from input-output test cases.',
      'Contest', '2027-01-25T10:00:00Z', '2027-01-25T13:00:00Z', '2027-01-24T23:59:00Z',
      300, 1, 1, 2, 1, 'PUBLISHED'
    );

    insertEvent.run(
      gdgClub, getVenue('SJT 422'), ananyaId,
      'Cloud Run & Kubernetes Hands-On Lab',
      'Deploy containerized microservices on Google Cloud with CI/CD pipelines.',
      'Bootcamp', '2027-01-27T14:00:00Z', '2027-01-27T17:00:00Z', '2027-01-26T23:59:00Z',
      65, 0, 1, 1, 0, 'PUBLISHED'
    );

    const e7 = insertEvent.run(
      ccClub, getVenue('MB 214'), aidenId,
      'Intro to C++ STL & CP Kickstart',
      'Completed orientation workshop for freshers starting Competitive Programming.',
      'Workshop', '2026-10-12T15:00:00Z', '2026-10-12T17:30:00Z', '2026-10-11T23:59:00Z',
      60, 0, 1, 1, 0, 'COMPLETED'
    ).lastInsertRowid;

    // 7. Attach Tags
    const getTag = (name) => db.prepare('SELECT id FROM tags WHERE name = ?').get(name).id;
    const tagEvent = db.prepare('INSERT OR IGNORE INTO event_tags (event_id, tag_id) VALUES (?, ?)');
    tagEvent.run(e1, getTag('Hackathon'));
    tagEvent.run(e1, getTag('OD Provided'));
    tagEvent.run(e2, getTag('Competitive Programming'));
    tagEvent.run(e2, getTag('DSA'));
    tagEvent.run(e2, getTag('Beginner Friendly'));
    tagEvent.run(e3, getTag('Backend'));
    tagEvent.run(e3, getTag('System Design'));

    // 8. Custom Registration Questions (Replaces Google Forms)
    const addQ = db.prepare(`
      INSERT INTO event_questions (event_id, question_text, field_type, is_required, options_json)
      VALUES (?, ?, ?, ?, ?)
    `);
    const q1 = addQ.run(e2, 'What is your CodeChef handle?', 'TEXT', 1, null).lastInsertRowid;
    const q2 = addQ.run(e2, 'Current CP experience level?', 'SELECT', 1, JSON.stringify(['Beginner', '2-Star', '3-Star+'])).lastInsertRowid;
    addQ.run(e1, 'GitHub Profile URL', 'URL', 1, null);
    addQ.run(e1, 'Preferred Hackathon Track', 'SELECT', 1, JSON.stringify(['AI/ML', 'FinTech', 'DevTools', 'Campus Tech']));

    // 9. Seed Team for DEVSOC
    const teamId = db.prepare(`
      INSERT INTO teams (event_id, name, invite_code, leader_id)
      VALUES (?, 'NullPointers', 'DEVSOC-NP27', ?)
    `).run(e1, harshilId).lastInsertRowid;

    // 10. Seed Registrations (Including Waitlist on e3 since capacity = 2)
    const addReg = db.prepare(`
      INSERT INTO registrations (student_id, event_id, team_id, status, checked_in)
      VALUES (?, ?, ?, ?, ?)
    `);
    addReg.run(harshilId, e1, teamId, 'CONFIRMED', 0);
    addReg.run(riyaId, e1, teamId, 'CONFIRMED', 0);

    const regHarshilE2 = addReg.run(harshilId, e2, null, 'CONFIRMED', 0).lastInsertRowid;
    db.prepare('INSERT INTO registration_answers (registration_id, question_id, answer_text) VALUES (?, ?, ?)').run(regHarshilE2, q1, 'harshil_dev');
    db.prepare('INSERT INTO registration_answers (registration_id, question_id, answer_text) VALUES (?, ?, ?)').run(regHarshilE2, q2, 'Beginner');

    // Fill e3 (capacity = 2) + 1 Waitlisted
    addReg.run(kabirId, e3, null, 'CONFIRMED', 1);
    addReg.run(snehaId, e3, null, 'CONFIRMED', 0);
    addReg.run(harshilId, e3, null, 'WAITLISTED', 0);

    // Completed event registration + feedback
    addReg.run(harshilId, e7, null, 'CONFIRMED', 1);
    db.prepare(`
      INSERT INTO event_feedback (event_id, student_id, rating, comment)
      VALUES (?, ?, 5, 'Super clear explanation of STL vectors, maps, and priority queues!')
    `).run(e7, harshilId);

    // 11. Saved Events & Announcements
    db.prepare('INSERT OR IGNORE INTO saved_events (student_id, event_id) VALUES (?, ?)').run(harshilId, e2);
    db.prepare('INSERT OR IGNORE INTO saved_events (student_id, event_id) VALUES (?, ?)').run(harshilId, e3);

    db.prepare(`
      INSERT INTO event_announcements (event_id, author_id, title, body)
      VALUES (?, ?, ?, ?)
    `).run(e2, aidenId, 'Bring Fully Charged Laptops', 'TT Gallery 1 has limited power sockets. Please charge your laptops before 2 PM.');
  }
});

seedAll();
console.log('Expanded CodeChef-VIT CampusFlow database seeded successfully!');