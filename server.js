const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const NEWS_SOURCE_URL = 'https://inshorts.deta.dev/news?category=all';
const FARMER_DATA_FILE = path.join(ROOT_DIR, '.smartfarm-farmers.json');
const ADMIN_USERNAME = process.env.SMARTFARM_ADMIN_USERNAME || '';
const ADMIN_PASSWORD = process.env.SMARTFARM_ADMIN_PASSWORD || '';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;
const sessions = new Map();
const loginFailures = new Map();
const scrypt = promisify(crypto.scrypt);
let farmers = [];
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml'
};

function sendJson(response, statusCode, body) {
    response.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    response.end(JSON.stringify(body));
}

function loadFarmers() {
    try {
        farmers = fs.existsSync(FARMER_DATA_FILE)
            ? JSON.parse(fs.readFileSync(FARMER_DATA_FILE, 'utf8'))
            : [];
        if (!Array.isArray(farmers)) throw new Error('Farmer data store must contain an array.');
    } catch (error) {
        console.error('Unable to load farmer data store:', error.message);
        throw error;
    }
}

function saveFarmers() {
    const temporaryFile = `${FARMER_DATA_FILE}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(farmers, null, 2), { mode: 0o600 });
    fs.renameSync(temporaryFile, FARMER_DATA_FILE);
}

function parseCookies(request) {
    return Object.fromEntries((request.headers.cookie || '')
        .split(';')
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
            const separator = part.indexOf('=');
            return separator < 0
                ? [part, '']
                : [part.slice(0, separator), part.slice(separator + 1)];
        }));
}

function setSessionCookie(request, response, token) {
    const secure = request.socket.encrypted || process.env.NODE_ENV === 'production' ? '; Secure' : '';
    response.setHeader('Set-Cookie', `smartfarm_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`);
}

function clearSessionCookie(request, response) {
    const secure = request.socket.encrypted || process.env.NODE_ENV === 'production' ? '; Secure' : '';
    response.setHeader('Set-Cookie', `smartfarm_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
}

function getSession(request) {
    const token = parseCookies(request).smartfarm_session;
    const session = token && sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
        sessions.delete(token);
        return null;
    }
    session.expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
    return session;
}

function createSession(request, response, role, farmerId = null) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, {
        role,
        farmerId,
        expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000
    });
    setSessionCookie(request, response, token);
}

async function readJsonBody(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > 16 * 1024) {
            const error = new Error('Request body is too large.');
            error.statusCode = 413;
            throw error;
        }
        chunks.push(buffer);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    let parsed;
    try {
        parsed = body ? JSON.parse(body) : {};
    } catch {
        const error = new Error('Request body must be valid JSON.');
        error.statusCode = 400;
        throw error;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const error = new Error('Request body must be a JSON object.');
        error.statusCode = 400;
        throw error;
    }
    return parsed;
}

function sendUnauthorized(response) {
    sendJson(response, 401, { error: 'Please log in to continue.' });
}

function publicFarmer(farmer) {
    const { id, name, mobile, state, district, crop, notifications, createdAt } = farmer;
    return { id, name, mobile, state, district, crop, notifications, createdAt };
}

function safeEqual(left, right) {
    const leftHash = crypto.createHash('sha256').update(String(left)).digest();
    const rightHash = crypto.createHash('sha256').update(String(right)).digest();
    return crypto.timingSafeEqual(leftHash, rightHash);
}

function getLoginFailureKey(request) {
    return request.socket.remoteAddress || 'unknown';
}

function isLoginRateLimited(request) {
    const key = getLoginFailureKey(request);
    const failure = loginFailures.get(key);
    if (!failure || failure.resetAt <= Date.now()) {
        loginFailures.delete(key);
        return false;
    }
    return failure.count >= MAX_LOGIN_ATTEMPTS;
}

function recordLoginFailure(request) {
    const key = getLoginFailureKey(request);
    const failure = loginFailures.get(key);
    if (!failure || failure.resetAt <= Date.now()) {
        loginFailures.set(key, { count: 1, resetAt: Date.now() + LOGIN_ATTEMPT_WINDOW_MS });
        return;
    }
    failure.count += 1;
}

function clearLoginFailures(request) {
    loginFailures.delete(getLoginFailureKey(request));
}

async function handleAccountApi(request, response, requestUrl) {
    const route = requestUrl.pathname;

    if (route === '/api/register' && request.method === 'POST') {
        const data = await readJsonBody(request);
        const name = String(data.name || '').trim();
        const mobile = String(data.mobile || '').trim();
        const state = String(data.state || '').trim();
        const district = String(data.district || '').trim();
        const crop = String(data.crop || '').trim();
        const password = String(data.password || '');

        if (!name || name.length > 80 || !/^\d{10}$/.test(mobile) ||
            !state || state.length > 60 || !district || district.length > 60 ||
            !crop || crop.length > 60 || password.length < 8 || password.length > 256) {
            sendJson(response, 400, { error: 'Enter valid details and a password of at least 8 characters.' });
            return;
        }
        if (farmers.some(farmer => farmer.mobile === mobile)) {
            sendJson(response, 409, { error: 'This mobile number is already registered.' });
            return;
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = await scrypt(password, salt, 64);
        if (farmers.some(item => item.mobile === mobile)) {
            sendJson(response, 409, { error: 'This mobile number is already registered.' });
            return;
        }
        const farmer = {
            id: crypto.randomUUID(),
            name,
            mobile,
            state,
            district,
            crop,
            notifications: Boolean(data.notifications),
            salt,
            passwordHash: passwordHash.toString('hex'),
            createdAt: new Date().toISOString()
        };
        const previousFarmers = farmers;
        farmers = [...farmers, farmer];
        try {
            saveFarmers();
        } catch (error) {
            farmers = previousFarmers;
            throw error;
        }
        sendJson(response, 201, { message: 'Registration successful. You can now log in.' });
        return;
    }

    if (route === '/api/login/farmer' && request.method === 'POST') {
        if (isLoginRateLimited(request)) {
            sendJson(response, 429, { error: 'Too many login attempts. Please wait 15 minutes and try again.' });
            return;
        }
        const data = await readJsonBody(request);
        const mobile = String(data.mobile || '').trim();
        const password = String(data.password || '');
        if (password.length > 256) {
            sendJson(response, 401, { error: 'Invalid mobile number or password.' });
            return;
        }
        const farmer = farmers.find(item => item.mobile === mobile);
        const suppliedHash = await scrypt(password, farmer ? farmer.salt : 'smartfarm-invalid-salt', 64);
        const storedHash = farmer ? Buffer.from(farmer.passwordHash, 'hex') : Buffer.alloc(64);

        if (!farmer || !crypto.timingSafeEqual(suppliedHash, storedHash)) {
            recordLoginFailure(request);
            sendJson(response, 401, { error: 'Invalid mobile number or password.' });
            return;
        }
        clearLoginFailures(request);
        createSession(request, response, 'farmer', farmer.id);
        sendJson(response, 200, { role: 'farmer', farmer: publicFarmer(farmer) });
        return;
    }

    if (route === '/api/login/admin' && request.method === 'POST') {
        if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
            sendJson(response, 503, { error: 'Admin login is not configured. Set SMARTFARM_ADMIN_USERNAME and SMARTFARM_ADMIN_PASSWORD before starting the server.' });
            return;
        }
        if (isLoginRateLimited(request)) {
            sendJson(response, 429, { error: 'Too many login attempts. Please wait 15 minutes and try again.' });
            return;
        }
        const data = await readJsonBody(request);
        if (!safeEqual(data.username || '', ADMIN_USERNAME) || !safeEqual(data.password || '', ADMIN_PASSWORD)) {
            recordLoginFailure(request);
            sendJson(response, 401, { error: 'Invalid admin username or password.' });
            return;
        }
        clearLoginFailures(request);
        createSession(request, response, 'admin');
        sendJson(response, 200, { role: 'admin' });
        return;
    }

    if (route === '/api/session' && request.method === 'GET') {
        const session = getSession(request);
        if (!session) {
            sendUnauthorized(response);
            return;
        }
        if (session.role === 'admin') {
            sendJson(response, 200, { role: 'admin' });
            return;
        }
        const farmer = farmers.find(item => item.id === session.farmerId);
        if (!farmer) {
            sendUnauthorized(response);
            return;
        }
        sendJson(response, 200, { role: 'farmer', farmer: publicFarmer(farmer) });
        return;
    }

    if (route === '/api/logout' && request.method === 'POST') {
        const token = parseCookies(request).smartfarm_session;
        if (token) sessions.delete(token);
        clearSessionCookie(request, response);
        sendJson(response, 200, { message: 'Logged out.' });
        return;
    }

    if (route === '/api/admin/farmers' && request.method === 'GET') {
        const session = getSession(request);
        if (!session) return sendUnauthorized(response);
        if (session.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
        sendJson(response, 200, { farmers: farmers.map(publicFarmer) });
        return;
    }

    const deleteMatch = route.match(/^\/api\/admin\/farmers\/([a-f0-9-]+)$/i);
    if (deleteMatch && request.method === 'DELETE') {
        const session = getSession(request);
        if (!session) return sendUnauthorized(response);
        if (session.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
        const index = farmers.findIndex(farmer => farmer.id === deleteMatch[1]);
        if (index < 0) return sendJson(response, 404, { error: 'Farmer record not found.' });
        const previousFarmers = farmers;
        farmers = farmers.filter((_, farmerIndex) => farmerIndex !== index);
        try {
            saveFarmers();
        } catch (error) {
            farmers = previousFarmers;
            throw error;
        }
        sendJson(response, 200, { message: 'Farmer record deleted.' });
        return;
    }

    sendJson(response, 404, { error: 'Not found.' });
}

async function sendLiveNews(response) {
    try {
        const sourceResponse = await fetch(NEWS_SOURCE_URL, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(8000)
        });

        if (!sourceResponse.ok) {
            throw new Error(`News source returned HTTP ${sourceResponse.status}`);
        }

        const data = await sourceResponse.json();
        sendJson(response, 200, data);
    } catch (error) {
        console.error('Live news proxy failed:', error.message);
        sendJson(response, 502, {
            success: false,
            error: 'Live news is temporarily unavailable.'
        });
    }
}

function serveStaticFile(requestPath, response) {
    const requestedPath = requestPath === '/' ? '/index.html' : requestPath;
    const filePath = path.resolve(ROOT_DIR, `.${requestedPath}`);
    const relativePath = path.relative(ROOT_DIR, filePath);

    if (relativePath.startsWith('..') || path.isAbsolute(relativePath) ||
        filePath === FARMER_DATA_FILE || filePath === `${FARMER_DATA_FILE}.tmp` ||
        !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
    }

    const extension = path.extname(filePath).toLowerCase();
    response.writeHead(200, {
        'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(response);
}

const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url, `http://${request.headers.host}`);

    if (request.method === 'GET' && requestUrl.pathname === '/api/news') {
        sendLiveNews(response);
        return;
    }

    if (requestUrl.pathname.startsWith('/api/')) {
        handleAccountApi(request, response, requestUrl).catch(error => {
            console.error('Account API request failed:', error.message);
            if (!response.headersSent) sendJson(response, error.statusCode || 500, {
                error: error.statusCode ? error.message : 'Unable to complete the request.'
            });
        });
        return;
    }

    if (request.method === 'GET') {
        serveStaticFile(decodeURIComponent(requestUrl.pathname), response);
        return;
    }

    response.writeHead(405, { Allow: 'GET' });
    response.end('Method not allowed');
});

loadFarmers();

server.listen(PORT, () => {
    console.log(`SmartFarm AI running at http://localhost:${PORT}`);
    console.log(`Live news endpoint: http://localhost:${PORT}/api/news`);
    console.log(ADMIN_USERNAME && ADMIN_PASSWORD
        ? `Admin login enabled for username "${ADMIN_USERNAME}".`
        : 'Admin login disabled: configure SMARTFARM_ADMIN_USERNAME and SMARTFARM_ADMIN_PASSWORD.');
});
