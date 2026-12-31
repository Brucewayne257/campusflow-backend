# CampusFlow System Design & Architecture

## 1. Problem Analysis & User Personas
Campus events at VIT Vellore currently suffer from fragmentation:
- **Students (e.g., Harshil):** Miss workshops buried in WhatsApp groups, lose track of bookmarked events, and repeatedly fill out redundant Google Forms.
- **Organizers (e.g., Aiden):** Manually sync Google Form responses with Excel sheets, struggle with seat limits/waitlists, risk venue double-bookings, and cannot easily share event management across club board/core members.

## 2. High-Level Architecture
CampusFlow uses a layered monolithic REST architecture:
- **Routing & Validation Layer (`src/routes/`):** Express routers validate every request payload using `zod` schemas before touching the database.
- **Auth & RBAC Middleware (`src/middleware/auth.js`):** Stateless JWT authentication paired with role checks (`STUDENT`, `ORGANIZER`) and club-level membership checks (`club_members`).
- **Persistence Layer (`src/db/`):** `better-sqlite3` executes parameterized SQL queries and synchronous ACID transactions, eliminating race conditions during high-traffic seat bookings.

## 3. Database Schema (15 Normalized Tables)
Designed in Third Normal Form (3NF) with strict `FOREIGN KEY`, `CHECK`, and `UNIQUE` constraints:

1. `users`: Student/organizer profiles including VIT `reg_no`, `branch`, `year_of_study`, `codechef_handle`, and `github_url`.
2. `clubs`: Campus chapters and technical clubs (`CodeChef-VIT`, `IEEE-CS`, `ACM-VIT`, `GDG`, etc.).
3. `club_members`: Many-to-many join table enabling multiple `BOARD`/`CORE`/`ORGANIZER` members to co-manage a club's events.
4. `venues`: Physical VIT venues (`Anna Auditorium`, `SJT 304`, `TT Gallery 1`, `PRP 209`, etc.) with `max_capacity`.
5. `events`: Core event entity linked to `clubs` and `venues`, supporting `DRAFT`/`PUBLISHED`/`CANCELLED`/`COMPLETED` lifecycle, `od_provided`, and team size rules.
6. `tags` & 7. `event_tags`: Many-to-many discovery tagging (`DSA`, `Hackathon`, `Backend`, `OD Provided`).
8. `event_questions` & 11. `registration_answers`: Dynamic form builder replacing Google Forms without schema migrations.
9. `teams`: Hackathon/contest teams with unique invite codes (`CF-XXXXXX`).
10. `registrations`: Links students, events, and optional teams with `UNIQUE (student_id, event_id)`, waitlist status, and check-in timestamps.
12. `saved_events`: Student bookmarks with composite primary key `(student_id, event_id)`.
13. `event_announcements`: Official organizer updates per event (replacing WhatsApp spam).
14. `event_feedback`: Post-event ratings (1–5) restricted to confirmed attendees of `COMPLETED` events.
15. `audit_logs`: Immutable log of organizer actions (event creation, status changes, announcements, participant check-ins).

## 4. Key Engineering Decisions & Trade-offs
- **Synchronous SQLite Transactions for Seat Safety:** Wrapping seat-count checks, waitlist assignment, and cancellation auto-promotion inside `db.transaction()` guarantees two students cannot claim the final seat simultaneously.
- **Venue Clash Detection:** Before creating or editing an event, the API checks `starts_at < new_ends_at AND ends_at > new_starts_at` for active events in the same `venue_id`, returning `409 Conflict` on overlap.
- **SQLite vs. PostgreSQL:** SQLite was chosen for zero-config local execution and instant `:memory:` Jest testing. Because Render's free tier uses ephemeral disk storage, the database re-seeds on cold start; migrating the data layer to managed PostgreSQL (e.g., Neon or Supabase) is the immediate production next step.

## 5. Key Assumptions
- Draft events are strictly invisible to students and unauthenticated users until an authorized club organizer transitions status to `PUBLISHED`.
- Only `CONFIRMED` participants can be checked in at the venue or submit post-event feedback.
- Waitlist promotion is strictly FIFO ordered by `(registered_at ASC, id ASC)`.