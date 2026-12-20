import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { ensureSchema, pool, runSeed } from './db.js';

const app = express();
const PORT = Number(process.env.PORT) || 4000;

const ALLOWED_COLLECTIONS = new Set([
  'users',
  'departments',
  'tasks',
  'completions',
  'notes',
  'todos',
  'ideas',
  'activityLogs',
  'notifications',
]);

const sseClients = new Set();

app.set('trust proxy', true);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '25mb' }));

// Defense-in-depth HTTPS enforcement when behind the Nginx reverse proxy
app.use((req, res, next) => {
  if (
    process.env.ENFORCE_HTTPS === 'true' &&
    req.headers['x-forwarded-proto'] === 'http'
  ) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    }
    return res.status(403).json({ error: 'HTTPS is required' });
  }
  return next();
});

function validateCollection(req, res, next) {
  if (!ALLOWED_COLLECTIONS.has(req.params.collection)) {
    return res.status(400).json({ error: 'Invalid collection' });
  }
  return next();
}

function broadcastCollectionChange(collection) {
  const payload = `data: ${JSON.stringify({ collection })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(503).json({ ok: false });
  }
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  res.write(': connected\n\n');
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/api/collections/:collection', validateCollection, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, data FROM documents WHERE collection = $1 ORDER BY created_at ASC',
      [req.params.collection]
    );
    res.json({ docs: rows });
  } catch (err) {
    console.error('GET collection error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

app.put('/api/collections/:collection/:id', validateCollection, async (req, res) => {
  const { collection, id } = req.params;
  const data = req.body ?? {};
  try {
    await pool.query(
      `INSERT INTO documents (collection, id, data)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (collection, id)
       DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [collection, id, JSON.stringify(data)]
    );
    broadcastCollectionChange(collection);
    res.json({ id, ok: true });
  } catch (err) {
    console.error('PUT document error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

app.post('/api/collections/:collection', validateCollection, async (req, res) => {
  const { collection } = req.params;
  const id = crypto.randomUUID();
  const data = req.body ?? {};
  try {
    await pool.query(
      'INSERT INTO documents (collection, id, data) VALUES ($1, $2, $3::jsonb)',
      [collection, id, JSON.stringify(data)]
    );
    broadcastCollectionChange(collection);
    res.status(201).json({ id });
  } catch (err) {
    console.error('POST document error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

app.patch('/api/collections/:collection/:id', validateCollection, async (req, res) => {
  const { collection, id } = req.params;
  const patch = req.body ?? {};
  try {
    const { rowCount } = await pool.query(
      `UPDATE documents
       SET data = data || $3::jsonb, updated_at = NOW()
       WHERE collection = $1 AND id = $2
       RETURNING id`,
      [collection, id, JSON.stringify(patch)]
    );
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    broadcastCollectionChange(collection);
    return res.json({ id, ok: true });
  } catch (err) {
    console.error('PATCH document error:', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

app.delete('/api/collections/:collection/:id', validateCollection, async (req, res) => {
  const { collection, id } = req.params;
  try {
    await pool.query(
      'DELETE FROM documents WHERE collection = $1 AND id = $2',
      [collection, id]
    );
    broadcastCollectionChange(collection);
    res.json({ id, ok: true });
  } catch (err) {
    console.error('DELETE document error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

async function startServer() {
  const maxAttempts = 15;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await ensureSchema();
      await runSeed();
      app.listen(PORT, () => {
        console.log(`Backend listening on port ${PORT}`);
      });
      return;
    } catch (err) {
      console.error(`DB connection attempt ${attempt}/${maxAttempts} failed:`, err.message);
      if (attempt === maxAttempts) {
        process.exit(1);
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

startServer();
