const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { spawn } = require('child_process');
const net = require('net');

const UI_PORT = Number(process.env.UI_PORT || 3000);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');

const DEFAULT_SERVICES = {
  guest: {
    id: 'guest',
    name: 'Guest Service',
    port: 8081,
    baseUrl: 'http://localhost:8081',
    dir: path.join(ROOT_DIR, 'guest-service'),
    healthPath: '/v3/api-docs',
    db: 'guestDb (PostgreSQL)',
    kafka: 'Consumes: ticket-events',
  },
  show: {
    id: 'show',
    name: 'Show Service',
    port: 8082,
    baseUrl: 'http://localhost:8082',
    dir: path.join(ROOT_DIR, 'show-service'),
    healthPath: '/actuator/health',
    db: 'showDb (PostgreSQL)',
    kafka: 'None (REST target for Feign)',
  },
  ticket: {
    id: 'ticket',
    name: 'Ticket Service',
    port: 8083,
    baseUrl: 'http://localhost:8083',
    dir: path.join(ROOT_DIR, 'ticket-service'),
    healthPath: '/actuator/health',
    db: 'ticketDb (PostgreSQL)',
    kafka: 'Produces: ticket-events',
  },
  payment: {
    id: 'payment',
    name: 'Payment Service',
    port: 8084,
    baseUrl: 'http://localhost:8084',
    dir: path.join(ROOT_DIR, 'payment-service'),
    healthPath: '/actuator/health',
    db: 'paymentDb (PostgreSQL)',
    kafka: 'Consumes: ticket-booked | Produces: payment-success, payment-failed',
  },
};

const serviceOverrides = {};
const managedProcesses = new Map();
const sseClients = new Set();
const activityBuffer = [];
const MAX_BUFFER = 200;

let lastCircuitBreakerState = null;

function pushEvent(type, payload) {
  const evt = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    type,
    ...payload,
  };
  activityBuffer.push(evt);
  if (activityBuffer.length > MAX_BUFFER) {
    activityBuffer.shift();
  }
  const data = `event: ${type}\ndata: ${JSON.stringify(evt)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
  return evt;
}

function getServiceBaseUrl(serviceId) {
  const svc = DEFAULT_SERVICES[serviceId];
  if (!svc) return null;
  return serviceOverrides[serviceId] || svc.baseUrl;
}

function checkPortOpen(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (result) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(result);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

async function httpRequestJson(targetUrl, method = 'GET', headers = {}, bodyStr = null, timeoutMs = 6000) {
  const parsed = new URL(targetUrl);
  const start = process.hrtime.bigint();

  return new Promise((resolve) => {
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: { ...headers },
      timeout: timeoutMs,
    };

    if (bodyStr !== null && bodyStr !== undefined && bodyStr.length > 0) {
      if (!reqOptions.headers['Content-Type'] && !reqOptions.headers['content-type']) {
        reqOptions.headers['Content-Type'] = 'application/json';
      }
      reqOptions.headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }

    const req = http.request(reqOptions, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = rawBody ? JSON.parse(rawBody) : null;
        } catch {
          json = null;
        }
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          statusMessage: res.statusMessage || '',
          headers: res.headers,
          rawBody,
          json,
          durationMs: Math.round(durationMs * 10) / 10,
          error: null,
        });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });

    req.on('error', (err) => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const detail = err.message || (Array.isArray(err.errors) ? err.errors.map((e) => e.message || e.code).filter(Boolean).join('; ') : '');
      const errorText = err.code && detail ? `${err.code}: ${detail}` : (err.code || detail || 'Connection error');
      resolve({
        ok: false,
        status: 0,
        statusMessage: 'Connection Error',
        headers: {},
        rawBody: '',
        json: null,
        durationMs: Math.round(durationMs * 10) / 10,
        error: errorText,
      });
    });

    if (bodyStr !== null && bodyStr !== undefined && bodyStr.length > 0) {
      req.write(bodyStr);
    }
    req.end();
  });
}

async function inspectServiceStatus(serviceId) {
  const svc = DEFAULT_SERVICES[serviceId];
  const baseUrl = getServiceBaseUrl(serviceId);
  const parsed = new URL(baseUrl);
  const port = Number(parsed.port || 80);
  const portOpen = await checkPortOpen(parsed.hostname, port, 700);
  const managed = managedProcesses.has(serviceId);

  if (!portOpen) {
    return {
      id: serviceId,
      name: svc.name,
      baseUrl,
      port,
      up: false,
      managed,
      pid: managed ? managedProcesses.get(serviceId).pid : null,
      health: null,
      db: svc.db,
      kafka: svc.kafka,
    };
  }

  let health = null;
  const actuatorRes = await httpRequestJson(`${baseUrl}/actuator/health`, 'GET', {}, null, 1200);
  if (actuatorRes.status > 0 && actuatorRes.json) {
    health = actuatorRes.json;
  } else {
    const fallbackRes = await httpRequestJson(`${baseUrl}${svc.healthPath}`, 'GET', {}, null, 1200);
    health = {
      status: fallbackRes.status > 0 && fallbackRes.status < 500 ? 'UP' : 'UNKNOWN',
      httpStatus: fallbackRes.status,
    };
  }

  return {
    id: serviceId,
    name: svc.name,
    baseUrl,
    port,
    up: true,
    managed,
    pid: managed ? managedProcesses.get(serviceId).pid : null,
    health,
    db: svc.db,
    kafka: svc.kafka,
  };
}

async function getTicketResilienceSnapshot() {
  const baseUrl = getServiceBaseUrl('ticket');
  const [cbRes, eventsRes, tlRes, retryRes] = await Promise.all([
    httpRequestJson(`${baseUrl}/actuator/circuitbreakers`, 'GET', {}, null, 1200),
    httpRequestJson(`${baseUrl}/actuator/circuitbreakerevents`, 'GET', {}, null, 1200),
    httpRequestJson(`${baseUrl}/actuator/timelimiters`, 'GET', {}, null, 1200),
    httpRequestJson(`${baseUrl}/actuator/retries`, 'GET', {}, null, 1200),
  ]);

  const circuitBreakers = cbRes.ok ? cbRes.json?.circuitBreakers || null : null;
  const cbEvents = eventsRes.ok ? (eventsRes.json?.circuitBreakerEvents || []).slice(-12).reverse() : null;
  const timeLimiters = tlRes.ok ? tlRes.json?.timeLimiters || null : null;
  const retries = retryRes.ok ? retryRes.json?.retries || null : null;

  const showCb = circuitBreakers?.['show-service'];
  if (showCb && showCb.state && showCb.state !== lastCircuitBreakerState) {
    const prev = lastCircuitBreakerState;
    lastCircuitBreakerState = showCb.state;
    if (prev !== null) {
      pushEvent('circuit-breaker', {
        service: 'ticket',
        breaker: 'show-service',
        from: prev,
        to: showCb.state,
        failureRate: showCb.failureRate,
        summary: `Circuit Breaker "show-service" transitioned ${prev} → ${showCb.state}`,
      });
    }
  }

  return {
    available: Boolean(circuitBreakers),
    circuitBreakers,
    cbEvents,
    timeLimiters,
    retries,
  };
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function startManagedService(serviceId) {
  const svc = DEFAULT_SERVICES[serviceId];
  if (!svc) {
    return { ok: false, message: `Unknown service: ${serviceId}` };
  }
  if (managedProcesses.has(serviceId)) {
    return { ok: false, message: `${svc.name} is already managed and running.` };
  }

  const wrapper = path.join(svc.dir, 'mvnw.cmd');
  if (!fs.existsSync(wrapper)) {
    return { ok: false, message: `mvnw.cmd not found in ${svc.dir}` };
  }

  const child = spawn('cmd.exe', ['/c', 'mvnw.cmd', 'spring-boot:run'], {
    cwd: svc.dir,
    env: process.env,
    windowsHide: true,
  });

  managedProcesses.set(serviceId, child);
  pushEvent('service-log', {
    service: serviceId,
    level: 'INFO',
    line: `Starting ${svc.name} via mvnw.cmd spring-boot:run (PID ${child.pid})...`,
  });

  const handleChunk = (level, data) => {
    const lines = data.toString('utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trimEnd();
      if (!trimmed) continue;
      pushEvent('service-log', {
        service: serviceId,
        level,
        line: trimmed,
      });
    }
  };

  child.stdout.on('data', (d) => handleChunk('INFO', d));
  child.stderr.on('data', (d) => handleChunk('WARN', d));

  child.on('exit', (code, signal) => {
    managedProcesses.delete(serviceId);
    pushEvent('service-log', {
      service: serviceId,
      level: code === 0 ? 'INFO' : 'ERROR',
      line: `${svc.name} exited (code=${code}, signal=${signal || 'none'})`,
    });
  });

  return { ok: true, pid: child.pid, message: `Started ${svc.name}` };
}

function stopManagedService(serviceId) {
  const child = managedProcesses.get(serviceId);
  if (!child) {
    return { ok: false, message: `${serviceId} is not managed by UI server.` };
  }
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { windowsHide: true });
  } else {
    child.kill('SIGTERM');
  }
  managedProcesses.delete(serviceId);
  pushEvent('service-log', {
    service: serviceId,
    level: 'WARN',
    line: `Stopped ${DEFAULT_SERVICES[serviceId].name} (PID ${child.pid})`,
  });
  return { ok: true, message: `Stopped ${DEFAULT_SERVICES[serviceId].name}` };
}

async function handleProxy(req, res, parsedUrl) {
  // Expected path: /proxy/<serviceId>/api/... or /proxy/<serviceId>/actuator/...
  const parts = parsedUrl.pathname.split('/').filter(Boolean);
  // parts[0] === 'proxy', parts[1] === serviceId
  const serviceId = parts[1];
  const baseUrl = getServiceBaseUrl(serviceId);
  if (!baseUrl) {
    return sendJson(res, 404, { error: `Unknown service "${serviceId}"` });
  }

  const targetPath = '/' + parts.slice(2).join('/') + parsedUrl.search;
  const targetUrl = baseUrl.replace(/\/+$/, '') + targetPath;
  const rawReqBody = await readRequestBody(req);

  const forwardHeaders = {};
  if (req.headers['content-type']) {
    forwardHeaders['Content-Type'] = req.headers['content-type'];
  }
  if (req.headers['accept']) {
    forwardHeaders['Accept'] = req.headers['accept'];
  }

  pushEvent('http-start', {
    service: serviceId,
    method: req.method,
    path: targetPath,
    targetUrl,
  });

  const result = await httpRequestJson(targetUrl, req.method, forwardHeaders, rawReqBody, 12000);

  // Capture live post-operation backend probes for richer side-panel insight
  const probes = {};
  if (serviceId === 'ticket') {
    probes.resilience = await getTicketResilienceSnapshot();
  }
  if (serviceId === 'show' || (serviceId === 'ticket' && targetPath.startsWith('/api/tickets/book'))) {
    // Also fetch show service reachability / seat availability if scheduleId was sent
    try {
      const reqJson = rawReqBody ? JSON.parse(rawReqBody) : null;
      const scheduleId = reqJson?.scheduleId;
      if (scheduleId) {
        const availRes = await httpRequestJson(
          `${getServiceBaseUrl('show')}/api/schedules/${encodeURIComponent(scheduleId)}/availability`,
          'GET',
          {},
          null,
          1200
        );
        if (availRes.status > 0 && availRes.json) {
          probes.seatAvailability = availRes.json;
        }
      }
    } catch {
      // Ignore probe parsing errors
    }
  }

  pushEvent('http-complete', {
    service: serviceId,
    method: req.method,
    path: targetPath,
    targetUrl,
    status: result.status,
    ok: result.ok,
    durationMs: result.durationMs,
    error: result.error,
    resilience: probes.resilience || null,
  });

  sendJson(res, 200, {
    proxiedTo: targetUrl,
    method: req.method,
    requestBody: rawReqBody || null,
    status: result.status,
    statusMessage: result.statusMessage,
    ok: result.ok,
    durationMs: result.durationMs,
    headers: result.headers,
    body: result.json !== null ? result.json : result.rawBody,
    rawBody: result.rawBody,
    error: result.error,
    probes,
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serveStatic(req, res, parsedUrl) {
  let reqPath = parsedUrl.pathname === '/' ? '/index.html' : parsedUrl.pathname;
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  try {
    if (parsedUrl.pathname === '/api/ui/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: init\ndata: ${JSON.stringify(activityBuffer.slice(-50))}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    if (parsedUrl.pathname === '/api/ui/status' && req.method === 'GET') {
      const [guest, show, ticket, payment, resilience, kafkaOpen, pgOpen] = await Promise.all([
        inspectServiceStatus('guest'),
        inspectServiceStatus('show'),
        inspectServiceStatus('ticket'),
        inspectServiceStatus('payment'),
        getTicketResilienceSnapshot(),
        checkPortOpen('localhost', 9092, 500),
        checkPortOpen('localhost', 5000, 500),
      ]);
      return sendJson(res, 200, {
        services: { guest, show, ticket, payment },
        infrastructure: {
          kafka: { host: 'localhost:9092', up: kafkaOpen },
          postgres: { host: 'localhost:5000', up: pgOpen },
        },
        resilience,
      });
    }

    if (parsedUrl.pathname === '/api/ui/config' && req.method === 'POST') {
      const raw = await readRequestBody(req);
      const body = raw ? JSON.parse(raw) : {};
      for (const [id, url] of Object.entries(body.services || {})) {
        if (DEFAULT_SERVICES[id] && typeof url === 'string' && url.trim()) {
          serviceOverrides[id] = url.trim().replace(/\/+$/, '');
        }
      }
      return sendJson(res, 200, {
        ok: true,
        services: Object.fromEntries(
          Object.keys(DEFAULT_SERVICES).map((id) => [id, getServiceBaseUrl(id)])
        ),
      });
    }

    if (parsedUrl.pathname.startsWith('/api/ui/services/') && req.method === 'POST') {
      const [, , , , serviceId, action] = parsedUrl.pathname.split('/');
      if (action === 'start') {
        const result = startManagedService(serviceId);
        return sendJson(res, result.ok ? 200 : 400, result);
      }
      if (action === 'stop') {
        const result = stopManagedService(serviceId);
        return sendJson(res, result.ok ? 200 : 400, result);
      }
      return sendJson(res, 404, { ok: false, message: 'Unknown action' });
    }

    if (parsedUrl.pathname.startsWith('/proxy/')) {
      return await handleProxy(req, res, parsedUrl);
    }

    return serveStatic(req, res, parsedUrl);
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

// Background heartbeat to detect circuit breaker changes even between manual calls
setInterval(async () => {
  if (sseClients.size === 0) return;
  try {
    const ticketUrl = new URL(getServiceBaseUrl('ticket'));
    const ticketOpen = await checkPortOpen(ticketUrl.hostname, Number(ticketUrl.port || 80), 400);
    if (ticketOpen) {
      await getTicketResilienceSnapshot();
    }
  } catch {
    // ignore background polling error
  }
}, 4000);

process.on('SIGINT', () => {
  for (const id of managedProcesses.keys()) {
    stopManagedService(id);
  }
  process.exit(0);
});

server.listen(UI_PORT, () => {
  console.log(`Imagica API Studio running at http://localhost:${UI_PORT}`);
});
