require('dotenv').config();
const app = require('./app');
const { getDb } = require('./db/database');

getDb();

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`CampusFlow API running on http://localhost:${PORT}`);
  console.log(`Swagger docs available at http://localhost:${PORT}/api-docs`);
});