const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');
const bcrypt = require('bcrypt');
const nodemailer = require('nodemailer');

dotenv.config();

const pool = require('./db/db');

const app = express();
const PORT = 5517;

app.use(cors());
app.use(express.json());

// Serve static files from the frontend directory
app.use(express.static(path.join(__dirname, '../frontend')));

// Root route redirects/serves splash.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/splash.html'));
});

console.log("🚀 Starting CampusHub Backend with PostgreSQL...");

// ========== CREATE TABLES ==========
async function initTables() {
    try {
        // Users table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(50) PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password VARCHAR(255),
                roll_number VARCHAR(50),
                degree VARCHAR(50),
                year VARCHAR(20),
                branch VARCHAR(50),
                college VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('✅ Users table ready');

        // Events table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS events (
                id VARCHAR(50) PRIMARY KEY,
                title VARCHAR(200) NOT NULL,
                category VARCHAR(50),
                club VARCHAR(100),
                college VARCHAR(100),
                date DATE,
                time VARCHAR(50),
                venue VARCHAR(200),
                description TEXT,
                capacity INT DEFAULT 100,
                registered_count INT DEFAULT 0,
                image_url TEXT,
                external BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('✅ Events table ready');

        // Registrations table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS registrations (
                id VARCHAR(50) PRIMARY KEY,
                event_id VARCHAR(50) REFERENCES events(id) ON DELETE CASCADE,
                student_email VARCHAR(100) NOT NULL,
                student_name VARCHAR(100) NOT NULL,
                roll_number VARCHAR(50),
                college VARCHAR(100),
                department VARCHAR(100),
                year VARCHAR(20),
                qr_data TEXT,
                qr_code_image TEXT,
                registration_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                attendance BOOLEAN DEFAULT FALSE,
                attendance_time TIMESTAMP
            )
        `);
        console.log('✅ Registrations table ready');

        // Insert sample events if table is empty
        const result = await pool.query('SELECT COUNT(*) FROM events');
        if (parseInt(result.rows[0].count) === 0) {
            await insertSampleEvents();
        }

    } catch (error) {
        console.error('Table creation error:', error);
    }
}

// ========== SAMPLE EVENTS ==========
async function insertSampleEvents() {
    const sampleEvents = [
        ['evt_001', 'AI Stackathon 2.0', 'technical', 'AI Club', '2026-07-15', '9:00 AM - 5:00 PM', 'Main Auditorium', 'Build AI-powered solutions and compete for exciting prizes.', 120],
        ['evt_002', 'Cultural Night - Freshers Fest', 'cultural', 'Cultural Committee', '2026-07-20', '6:00 PM - 10:00 PM', 'Open Air Theatre', 'Dance, music, drama and fun performances.', 300],
        ['evt_003', 'Full Stack Web Development Workshop', 'workshop', 'Technical Club', '2026-07-18', '10:00 AM - 3:00 PM', 'CSE Lab', 'Learn MERN stack from industry experts.', 60],
        ['evt_004', 'Cricket Premier League', 'sports', 'Sports Club', '2026-07-25', '8:00 AM - 4:00 PM', 'College Ground', 'Inter-department cricket tournament.', 120],
        ['evt_005', 'Hackathon 2026', 'technical', 'Innovation Hub', '2026-08-05', '24 Hours', 'Seminar Hall', '24-hour hackathon to solve real-world problems.', 200]
    ];

    for (const event of sampleEvents) {
        await pool.query(
            `INSERT INTO events (id, title, category, club, date, time, venue, description, capacity, college)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'HCET')
             ON CONFLICT (id) DO NOTHING`,
            event
        );
    }
    console.log('✅ Sample events inserted into PostgreSQL');
}

// ========== API ROUTES ==========

// Health check
app.get('/api/health', async (req, res) => {
    try {
        const eventsCount = await pool.query('SELECT COUNT(*) FROM events');
        const regCount = await pool.query('SELECT COUNT(*) FROM registrations');
        const usersCount = await pool.query('SELECT COUNT(*) FROM users');
        
        res.json({
            status: 'ok',
            message: 'PostgreSQL Database is connected!',
            eventsCount: parseInt(eventsCount.rows[0].count),
            registrationsCount: parseInt(regCount.rows[0].count),
            usersCount: parseInt(usersCount.rows[0].count)
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// GET all events
app.get('/api/events', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM events ORDER BY date ASC');
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST create new event (Admin)
app.post('/api/events', async (req, res) => {
    try {
        const { title, category, club, date, time, venue, description, capacity } = req.body;
        const id = 'evt_' + Date.now();
        
        const result = await pool.query(
            `INSERT INTO events (id, title, category, club, date, time, venue, description, capacity, college)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'HCET')
             RETURNING *`,
            [id, title, category, club, date, time, venue, description, capacity || 100]
        );
        
        console.log(`✅ New event added to DB: ${title}`);
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error('Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// POST user registration for event - THIS SAVES TO PostgreSQL DATABASE
app.post('/api/registrations', async (req, res) => {
    try {
        const { event_id, name, email, roll_number, branch, year, college } = req.body;
        const regId = 'reg_' + Date.now();
        
        // Check if already registered
        const existing = await pool.query(
            'SELECT * FROM registrations WHERE event_id = $1 AND student_email = $2',
            [event_id, email]
        );
        
        if (existing.rows.length > 0) {
            return res.status(400).json({ error: 'Already registered for this event' });
        }
        
        // Insert registration into PostgreSQL database
        const result = await pool.query(
            `INSERT INTO registrations (id, event_id, student_email, student_name, roll_number, college, department, year)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [regId, event_id, email, name, roll_number, college || 'HCET', branch, year]
        );
        
        // Update event's registered count
        await pool.query(
            'UPDATE events SET registered_count = registered_count + 1 WHERE id = $1',
            [event_id]
        );
        
        console.log(`✅ Registration saved to PostgreSQL: ${name} -> ${event_id}`);
        res.status(201).json(result.rows[0]);
        
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: error.message });
    }
});

// GET all registrations (to see in database)
app.get('/api/registrations', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT r.id, r.event_id,
                   r.student_name as name, r.student_email as email,
                   r.roll_number, r.department as branch, r.year, r.college,
                   r.registration_date, r.attendance, r.attendance_time,
                   r.qr_data, r.qr_code_image,
                   e.title as event_title 
            FROM registrations r 
            JOIN events e ON r.event_id = e.id 
            ORDER BY r.registration_date DESC
        `);
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST signup
app.post('/api/signup', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        
        const existing = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (existing.rows.length > 0) {
            return res.status(400).json({ error: 'Email already exists' });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        
        const userId = 'usr_' + Date.now();
        const result = await pool.query(
            `INSERT INTO users (id, name, email, password, college)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, name, email, created_at`,
            [userId, name, email, hashedPassword, 'HCET']
        );
        
        console.log(`✅ New user saved to PostgreSQL: ${name}`);
        res.json({ success: true, user: result.rows[0] });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST signin
app.post('/api/signin', async (req, res) => {
    try {
        const { email, password } = req.body;
        
        const result = await pool.query(
            'SELECT id, name, email, password FROM users WHERE email = $1',
            [email]
        );
        
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        const validPassword = await bcrypt.compare(password, result.rows[0].password);
        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        
        res.json({
            success: true,
            user: {
                id: result.rows[0].id,
                name: result.rows[0].name,
                email: result.rows[0].email
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// PUT update user profile
app.put('/api/profile', async (req, res) => {
    try {
        const { email, name, roll_number, branch, year, degree, college } = req.body;
        
        const result = await pool.query(
            `UPDATE users 
             SET name = COALESCE($1, name),
                 roll_number = COALESCE($2, roll_number),
                 branch = COALESCE($3, branch),
                 year = COALESCE($4, year),
                 degree = COALESCE($5, degree),
                 college = COALESCE($6, college)
             WHERE email = $7
             RETURNING id, name, email, roll_number, branch, year, degree, college`,
            [name, roll_number, branch, year, degree, college, email]
        );
        
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        
        console.log(`✅ Profile updated for: ${email}`);
        res.json({ success: true, user: result.rows[0] });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ========== EMAIL TRANSPORTER (Google SMTP) ==========
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.SMTP_EMAIL,
        pass: process.env.SMTP_PASSWORD
    }
});

// Temporary in-memory OTP store (use Redis/DB in production)
const otpStore = {};

// POST forgot password - send OTP
app.post('/api/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;
        
        const user = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
        if (user.rows.length === 0) {
            return res.status(404).json({ error: 'No account found with this email' });
        }
        
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        otpStore[email] = { otp, expiresAt: Date.now() + 5 * 60 * 1000 };
        
        if (process.env.SMTP_EMAIL && process.env.SMTP_PASSWORD) {
            await transporter.sendMail({
                from: `"CampusHub" <${process.env.SMTP_EMAIL}>`,
                to: email,
                subject: 'HCET-CampusHub Password Reset',
                html: `Your OTP code is: ${otp}<br><br>This OTP is valid for 5 minutes.<br><br>If you didn't request this, please ignore this email.`
            });
            console.log(`📧 OTP sent to ${email}`);
            return res.json({ success: true, message: 'OTP sent to your email' });
        }
        
        console.log(`⚠️  SMTP not configured. Demo OTP for ${email}: ${otp}`);
        res.json({ success: true, message: 'OTP sent to your email', devOtp: otp });
    } catch (error) {
        console.error('Email error:', error);
        res.status(500).json({ error: 'Failed to send OTP. Check SMTP settings.' });
    }
});

// POST verify OTP
app.post('/api/verify-otp', (req, res) => {
    const { email, otp } = req.body;
    const stored = otpStore[email];
    
    if (!stored) {
        return res.status(400).json({ error: 'No OTP requested. Please request a new one.' });
    }
    if (Date.now() > stored.expiresAt) {
        delete otpStore[email];
        return res.status(400).json({ error: 'OTP expired. Please request a new one.' });
    }
    if (stored.otp !== otp) {
        return res.status(400).json({ error: 'Invalid OTP' });
    }
    
    res.json({ success: true, message: 'OTP verified' });
});

// POST reset password
app.post('/api/reset-password', async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;
        
        const stored = otpStore[email];
        if (!stored || stored.otp !== otp || Date.now() > stored.expiresAt) {
            return res.status(400).json({ error: 'Invalid or expired OTP' });
        }
        
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await pool.query('UPDATE users SET password = $1 WHERE email = $2', [hashedPassword, email]);
        
        delete otpStore[email];
        console.log(`✅ Password reset for: ${email}`);
        res.json({ success: true, message: 'Password reset successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ========== NEARBY EVENTS SCRAPER ==========
const axios = require('axios');
const cheerio = require('cheerio');
let nearbyEventsCache = { data: [], timestamp: 0, lat: 0, lng: 0 };
const CACHE_TTL = 30 * 60 * 1000;

function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function geocodeAddress(address) {
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`;
        const res = await fetch(url, { headers: { 'User-Agent': 'CampusHub/1.0' } });
        const data = await res.json();
        if (data.length > 0) return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    } catch (e) { /* ignore */ }
    return null;
}

async function reverseGeocode(lat, lng) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=en`;
        const res = await fetch(url, { headers: { 'User-Agent': 'CampusHub/1.0' } });
        const data = await res.json();
        const addr = data.address || {};
        const city = addr.city || addr.town || addr.county || addr.state || 'Unknown';
        const state = addr.state || '';
        return { city, state: state.toLowerCase() };
    } catch (e) { return { city: 'Unknown', state: '' }; }
}

const NEARBY_CITIES_FALLBACK = {
    'andhra pradesh': ['vijayawada', 'visakhapatnam', 'kakinada', 'rajahmundry'],
    'telangana': ['hyderabad', 'warangal', 'nizamabad'],
    'tamil nadu': ['chennai', 'coimbatore', 'madurai', 'salem'],
    'karnataka': ['bengaluru', 'mysuru', 'hubli', 'mangaluru'],
    'kerala': ['kochi', 'thiruvananthapuram', 'kozhikode', 'thrissur'],
    'maharashtra': ['mumbai', 'pune', 'nagpur', 'thane'],
    'delhi': ['delhi', 'gurugram', 'noida', 'faridabad'],
    'west bengal': ['kolkata', 'siliguri', 'howrah'],
    'gujarat': ['ahmedabad', 'surat', 'vadodara', 'rajkot'],
    'rajasthan': ['jaipur', 'jodhpur', 'udaipur', 'kota'],
    'uttar pradesh': ['lucknow', 'kanpur', 'agra', 'varanasi'],
    'madhya pradesh': ['indore', 'bhopal', 'gwalior', 'jabalpur'],
    'punjab': ['chandigarh', 'ludhiana', 'amritsar', 'jalandhar'],
    'haryana': ['chandigarh', 'gurugram', 'faridabad'],
    'bihar': ['patna', 'gaya', 'bhagalpur'],
    'odisha': ['bhubaneswar', 'cuttack', 'rourkela'],
    'assam': ['guwahati', 'dibrugarh', 'silchar'],
};

async function scrapeEventbrite(city, state = '') {
    try {
        const cityLower = city.toLowerCase();
        const stateLower = state.toLowerCase();
        const seenUrls = new Set();
        const allEvents = [];

        const searchCities = [cityLower];
        for (const [key, cities] of Object.entries(NEARBY_CITIES_FALLBACK)) {
            if (cityLower.includes(key) || key.includes(cityLower) || stateLower.includes(key)) {
                searchCities.push(...cities);
                break;
            }
        }
        searchCities.push('');

        const uniqueCities = [...new Set(searchCities)].slice(0, 5);

        for (const searchCity of uniqueCities) {
            try {
                const url = searchCity
                    ? `https://www.eventbrite.com/d/india/${encodeURIComponent(searchCity)}--events/`
                    : `https://www.eventbrite.com/d/india/--events/`;
                const { data: html } = await axios.get(url, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                    timeout: 8000
                });
                const $ = cheerio.load(html);
                $('script[type="application/ld+json"]').each((i, el) => {
                    try {
                        const json = JSON.parse($(el).html());
                        const items = json.itemListElement || (json['@type'] === 'Event' ? [json] : []);
                        for (const item of items) {
                            const ev = item.item || item;
                            if (ev['@type'] !== 'Event') continue;
                            const loc = ev.location;
                            const geo = loc?.geo;
                            const addr = loc?.address || {};
                            if (!geo?.latitude || !geo?.longitude) continue;
                            const country = (addr.addressCountry || '').toLowerCase();
                            if (country && country !== 'in' && country !== 'india') continue;
                            const lat = parseFloat(geo.latitude);
                            const lng = parseFloat(geo.longitude);
                            if (!isFinite(lat) || !isFinite(lng)) continue;
                            if (lat < 6 || lat > 37 || lng < 68 || lng > 98) continue;
                            const eventUrl = ev.url || '';
                            if (seenUrls.has(eventUrl)) continue;
                            seenUrls.add(eventUrl);
                            const venueStr = [loc?.name, addr?.streetAddress, addr?.addressLocality, addr?.addressRegion].filter(Boolean).join(', ');
                            allEvents.push({
                                title: ev.name || 'Unknown Event',
                                date: ev.startDate || '',
                                venue: venueStr || addr?.addressLocality || searchCity || city,
                                description: ev.description || '',
                                image: ev.image || '',
                                url: eventUrl,
                                price: 'Free/Paid',
                                latitude: lat,
                                longitude: lng,
                                source: 'eventbrite.com'
                            });
                        }
                    } catch (e) { /* skip */ }
                });
            } catch { /* skip failed city */ }
        }

        console.log(`  → Scraped ${allEvents.length} unique events from ${uniqueCities.length} city searches`);
        return allEvents;
    } catch (e) {
        console.error('Eventbrite scrape error:', e.message);
        return [];
    }
}

app.post('/api/nearby-events', async (req, res) => {
    try {
        const { lat, lng, radius = 10 } = req.body;
        if (!lat || !lng) return res.status(400).json({ error: 'Location required' });

        let events = [];
        const now = Date.now();

        const locationChanged = Math.abs(nearbyEventsCache.lat - lat) > 0.5 || Math.abs(nearbyEventsCache.lng - lng) > 0.5;

        if (nearbyEventsCache.data.length > 0 && !locationChanged && now - nearbyEventsCache.timestamp < CACHE_TTL) {
            events = nearbyEventsCache.data;
        } else {
            const { city, state } = await reverseGeocode(lat, lng);
            console.log(`📍 Scraping events near: ${city} (${state})`);

            const scraped = await scrapeEventbrite(city, state);

            for (const item of scraped) {
                const dist = haversineKm(lat, lng, item.latitude, item.longitude);
                if (!isFinite(dist)) continue;
                events.push({
                    ...item,
                    distance: Math.round(dist * 10) / 10
                });
            }

            nearbyEventsCache = { data: events, timestamp: now, lat, lng };
            console.log(`✅ Found ${events.length} events near ${city}`);
        }

        const filtered = events.filter(e => isFinite(e.distance) && e.distance <= radius).sort((a, b) => a.distance - b.distance);
        res.json({ events: filtered, total: filtered.length, radius });

    } catch (error) {
        console.error('Nearby events error:', error);
        if (nearbyEventsCache.data.length > 0) {
            const filtered = nearbyEventsCache.data.filter(e => isFinite(e.distance) && e.distance <= (req.body.radius || 10));
            return res.json({ events: filtered, total: filtered.length, cached: true });
        }
        res.status(500).json({ error: error.message });
    }
});

// ========== START SERVER ==========
initTables().then(() => {
    app.listen(PORT, () => {
        console.log(`\n═══════════════════════════════════════════════════════════`);
        console.log(`🚀 CAMPUSHUB BACKEND RUNNING WITH POSTGRESQL!`);
        console.log(`═══════════════════════════════════════════════════════════`);
        console.log(`📡 Server: http://localhost:${PORT}`);
        console.log(`🗄️  Database: PostgreSQL (campushub)`);
        console.log(`\n✅ When users register, data goes DIRECTLY to PostgreSQL!`);
        console.log(`═══════════════════════════════════════════════════════════\n`);
    });
}).catch(err => {
    console.error(`\n❌ Failed to initialize database:`, err.message);
    console.error(`   Make sure PostgreSQL is running on localhost:5432`);
    console.error(`   and database 'campushub' exists.\n`);
    process.exit(1);
});