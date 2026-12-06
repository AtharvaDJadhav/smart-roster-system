const pool = require('./config/db');
const { generateMonthlyRoster } = require('./services/rosterEngine');

async function runTest() {
  try {
    const result = await generateMonthlyRoster(pool, '2026-12');
    console.log('Roster generated:', result.rosterMonth);
    console.log('Total entries saved:', result.totalEntries);
    console.log('Total conflicts found:', result.totalConflicts);
    console.log('First 5 conflicts:', result.conflicts.slice(0, 5));
  } catch (err) {
    console.error('Error generating roster:', err);
  } finally {
    await pool.end();
  }
}

runTest();