const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '55172163',
    database: process.env.DB_NAME || 'campushub',
});

// Test the connection
pool.connect((err, client, release) => {
    if (err) {
        console.error('❌ Error connecting to PostgreSQL:', err.stack);
    } else {
        console.log('✅ Connected to PostgreSQL database');
        release();
    }
});

module.exports = pool;

async function testConnection() {
    try {
        const result = await pool.query('SELECT NOW() as current_time');
        console.log('✅ Database connected! Current time:', result.rows[0].current_time);
    } catch (error) {
        console.error('❌ Database connection failed:', error);
    }
}

testConnection();
