# AI Usage Disclosure

I used AI assistance (Google Gemini) during the development of CampusFlow as a collaborative engineering tool.

## Where AI Was Used
- **Initial Boilerplate & Scaffolding:** Generating Express router templates, OpenAPI/Swagger configuration, and PowerShell directory setup commands.
- **Database Normalization Brainstorming:** Expanding the initial 4-table event schema into a 15-table VIT-specific relational model (venues, club memberships, dynamic form questions, teams, announcements, and audit logs).
- **Test Case Structuring:** Drafting Supertest integration test cases covering edge cases like venue clashes, RBAC enforcement, and waitlist auto-promotion.
- **Documentation Drafting:** Structuring `README.md` and `DESIGN.md` for clarity.

## Human Verification & Ownership
- Set up the local Node.js/VS Code environment, resolved folder nesting and module resolution issues, and configured environment variables.
- Seeded and verified the SQLite database locally, tested endpoints via Swagger UI, and ran the automated Jest test suite to confirm all functionality and edge cases pass.
- Managed Git version control, GitHub repository publishing, and Render cloud deployment.