require('dotenv').config();
const express = require('express');
const path = require('path');
const { router: authRoutes } = require('./routes/authRoutes');
const rosterRoutes = require('./routes/rosterRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/auth', authRoutes);
app.use('/api', rosterRoutes);

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});