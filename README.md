# CampusFlow Backend (VIT Vellore)

CampusFlow is a centralized event discovery, bookmarking, and registration management backend built for VIT Vellore student chapters, technical clubs (such as CodeChef-VIT, IEEE-CS, ACM-VIT, GDG), and campus communities. It replaces scattered WhatsApp group posters, Google Forms, and manual Excel spreadsheets with a structured REST API.

## Live Deployment
- **Base URL:** `https://<your-render-service>.onrender.com` *(update after Render deploy)*
- **Interactive API Docs (Swagger UI):** `https://<your-render-service>.onrender.com/api-docs`
- **Health Check:** `https://<your-render-service>.onrender.com/health`

## Tech Stack
- **Runtime & Framework:** Node.js, Express.js
- **Database:** SQLite (`better-sqlite3`) with 15 normalized relational tables and WAL/foreign-key enforcement
- **Authentication & Security:** JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`
- **Validation:** `zod`
- **Documentation:** OpenAPI 3.0 via `swagger-ui-express`
- **Testing:** Jest + Supertest (isolated `:memory:` SQLite per test run)

## Core Features
- **Student Discovery & Bookmarking:** Filter published events by search keyword, category, club, tag, OD availability, team format, and upcoming dates; save/unsave events.
- **Google Forms Replacement:** Organizers attach dynamic custom questions (`TEXT`, `URL`, `SELECT`, `BOOLEAN`) per event and validate required answers on signup.
- **Atomic Capacity & Auto-Waitlist:** Transactional registration prevents seat overbooking; cancellations automatically promote the earliest waitlisted student.
- **Team Events:** Built-in team creation with invite codes and max team size enforcement (e.g., for hackathons like DEVSOC).
- **VIT Venue Clash Prevention:** Blocks overlapping bookings in the same campus room (SJT, TT, PRP, Anna Auditorium, etc.) and enforces venue seat limits.
- **Organizer Operations:** Multi-organizer club permissions (`BOARD`, `CORE`, `ORGANIZER`), event lifecycle (`DRAFT -> PUBLISHED -> COMPLETED/CANCELLED`), announcements, participant check-in, CSV roster export, and audit logging.

## Local Setup

1. Clone the repository:
   ```bash
   git clone [https://github.com/Brucewayne257/campusflow-backend.git](https://github.com/Brucewayne257/campusflow-backend.git)
   cd campusflow-backend