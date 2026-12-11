(() => {
  const endpoints = window.IMAGICA_ENDPOINTS || [];
  let activeEndpoint = endpoints[0];
  let bodyMode = 'form';
  let feedFilter = 'all';
  let lastResponseRaw = '';
  let lastStatusSnapshot = null;

  // Remembered IDs across requests for effortless chained testing
  const memory = {};

  // Per-endpoint stored user values
  const draftState = {};

  const els = {
    servicePills: document.getElementById('service-pills'),
    infraBadges: document.getElementById('infra-badges'),
    endpointFilter: document.getElementById('endpoint-filter'),
    endpointList: document.getElementById('endpoint-list'),
    activeMethod: document.getElementById('active-method'),
    activeUrl: document.getElementById('active-url'),
    activeServiceTag: document.getElementById('active-service-tag'),
    activeDesc: document.getElementById('active-desc'),
    contextBar: document.getElementById('context-bar'),
    contextChips: document.getElementById('context-chips'),
    bodyModeToggle: document.getElementById('body-mode-toggle'),
    btnResetSample: document.getElementById('btn-reset-sample'),
    btnSend: document.getElementById('btn-send'),
    paramsSection: document.getElementById('params-section'),
    formBodySection: document.getElementById('form-body-section'),
    jsonBodySection: document.getElementById('json-body-section'),
    rawJsonInput: document.getElementById('raw-json-input'),
    jsonError: document.getElementById('json-error'),
    noInputsNote: document.getElementById('no-inputs-note'),
    resStatus: document.getElementById('res-status'),
    resTime: document.getElementById('res-time'),
    resSize: document.getElementById('res-size'),
    btnCopyRes: document.getElementById('btn-copy-res'),
    responseBody: document.getElementById('response-body'),
    traceStatusBadge: document.getElementById('trace-status-badge'),
    flowSummary: document.getElementById('flow-summary'),
    traceSteps: document.getElementById('trace-steps'),
    probeBox: document.getElementById('probe-box'),
    cbStatePill: document.getElementById('cb-state-pill'),
    cbMetrics: document.getElementById('cb-metrics'),
    feedList: document.getElementById('feed-list'),
    feedFilter: document.getElementById('feed-filter'),
    btnClearFeed: document.getElementById('btn-clear-feed'),
    btnServices: document.getElementById('btn-services'),
    btnSettings: document.getElementById('btn-settings'),
    servicesModal: document.getElementById('services-modal'),
    servicesManagerList: document.getElementById('services-manager-list'),
    settingsModal: document.getElementById('settings-modal'),
    settingsForm: document.getElementById('settings-form'),
  };

  function getServiceBaseUrl(serviceId) {
    return lastStatusSnapshot?.services?.[serviceId]?.baseUrl || {
      guest: 'http://localhost:8081',
      show: 'http://localhost:8082',
      ticket: 'http://localhost:8083',
      payment: 'http://localhost:8084',
    }[serviceId];
  }

  function ensureDraft(ep) {
    if (!draftState[ep.id]) {
      const params = {};
      for (const p of ep.params) {
        params[p.key] = (p.rememberKey && memory[p.rememberKey]) || p.default;
      }
      const body = {};
      for (const f of ep.fields) {
        body[f.key] = (f.rememberKey && memory[f.rememberKey] !== undefined)
          ? memory[f.rememberKey]
          : f.default;
      }
      draftState[ep.id] = { params, body };
    }
    return draftState[ep.id];
  }

  function buildTargetUrl(ep, draft) {
    let resolvedPath = ep.path;
    const queryParts = [];

    for (const p of ep.params) {
      const val = String(draft.params[p.key] ?? p.default ?? '').trim();
      if (p.location === 'path') {
        resolvedPath = resolvedPath.replace(`{${p.key}}`, encodeURIComponent(val));
      } else if (p.location === 'query' && val !== '') {
        queryParts.push(`${encodeURIComponent(p.key)}=${encodeURIComponent(val)}`);
      }
    }

    const qs = queryParts.length ? `?${queryParts.join('&')}` : '';
    return {
      fullUrl: `${getServiceBaseUrl(ep.service)}${resolvedPath}${qs}`,
      proxyUrl: `/proxy/${ep.service}${resolvedPath}${qs}`,
      resolvedPath: `${resolvedPath}${qs}`,
    };
  }

  function renderSidebar() {
    const query = els.endpointFilter.value.trim().toLowerCase();
    const groups = [
      { id: 'guest', label: 'Guest Service', port: '8081' },
      { id: 'show', label: 'Show Service', port: '8082' },
      { id: 'ticket', label: 'Ticket Service', port: '8083' },
      { id: 'payment', label: 'Payment Service', port: '8084' },
    ];

    els.endpointList.innerHTML = '';

    for (const grp of groups) {
      const items = endpoints.filter((ep) => {
        if (ep.service !== grp.id) return false;
        if (!query) return true;
        return (
          ep.name.toLowerCase().includes(query) ||
          ep.path.toLowerCase().includes(query) ||
          ep.method.toLowerCase().includes(query)
        );
      });

      if (!items.length) continue;

      const section = document.createElement('div');
      section.className = 'service-group';
      section.innerHTML = `
        <div class="service-group-title">
          <span>${grp.label}</span>
          <span>:${grp.port}</span>
        </div>
      `;

      for (const ep of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `endpoint-item ${ep.id === activeEndpoint.id ? 'active' : ''}`;
        btn.innerHTML = `
          <span class="method-badge m-${ep.method}">${ep.method}</span>
          <span class="endpoint-item-name" title="${ep.path}">${ep.name}</span>
        `;
        btn.addEventListener('click', () => selectEndpoint(ep.id));
        section.appendChild(btn);
      }

      els.endpointList.appendChild(section);
    }
  }

  function renderContextBar() {
    const entries = Object.entries(memory).filter(([, v]) => v !== undefined && v !== null && v !== '');
    if (!entries.length) {
      els.contextBar.classList.add('hidden');
      return;
    }

    const ep = activeEndpoint;
    const relevantKeys = new Set([
      ...ep.params.map((p) => p.rememberKey).filter(Boolean),
      ...ep.fields.map((f) => f.rememberKey).filter(Boolean),
    ]);

    els.contextBar.classList.remove('hidden');
    els.contextChips.innerHTML = '';

    for (const [k, v] of entries) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'context-chip';
      const canApply = relevantKeys.has(k);
      chip.textContent = canApply ? `Use ${k}: ${v}` : `${k}: ${v}`;
      chip.title = canApply ? `Fill ${k} into this request` : 'Captured from recent response';
      if (canApply) {
        chip.addEventListener('click', () => applyMemoryToActive(k, v));
      }
      els.contextChips.appendChild(chip);
    }
  }

  function applyMemoryToActive(key, value) {
    const draft = ensureDraft(activeEndpoint);
    for (const p of activeEndpoint.params) {
      if (p.rememberKey === key) draft.params[p.key] = String(value);
    }
    for (const f of activeEndpoint.fields) {
      if (f.rememberKey === key) draft.body[f.key] = f.type === 'number' ? Number(value) : value;
    }
    renderRequestEditor();
  }

  function renderRequestEditor() {
    const ep = activeEndpoint;
    const draft = ensureDraft(ep);
    const { fullUrl } = buildTargetUrl(ep, draft);

    els.activeMethod.textContent = ep.method;
    els.activeMethod.className = `method-badge m-${ep.method}`;
    els.activeUrl.textContent = fullUrl;
    els.activeServiceTag.textContent = ep.serviceName;
    els.activeDesc.textContent = ep.description;

    // Params
    els.paramsSection.innerHTML = '';
    if (ep.params.length > 0) {
      els.paramsSection.classList.remove('hidden');
      for (const p of ep.params) {
        const group = document.createElement('div');
        group.className = 'field-group';
        group.innerHTML = `
          <label>${p.label} <span class="field-hint">${p.location}</span></label>
          <input type="${p.type === 'number' ? 'number' : 'text'}" value="${escapeAttr(draft.params[p.key])}" />
        `;
        const input = group.querySelector('input');
        input.addEventListener('input', (e) => {
          draft.params[p.key] = e.target.value;
          els.activeUrl.textContent = buildTargetUrl(ep, draft).fullUrl;
        });
        els.paramsSection.appendChild(group);
      }
    } else {
      els.paramsSection.classList.add('hidden');
    }

    // Body
    const hasBody = ep.fields.length > 0;
    els.bodyModeToggle.classList.toggle('hidden', !hasBody);
    els.btnResetSample.classList.toggle('hidden', !hasBody && ep.params.length === 0);
    els.noInputsNote.classList.toggle('hidden', hasBody || ep.params.length > 0);

    if (!hasBody) {
      els.formBodySection.classList.add('hidden');
      els.jsonBodySection.classList.add('hidden');
    } else if (bodyMode === 'form') {
      els.jsonBodySection.classList.add('hidden');
      els.formBodySection.classList.remove('hidden');
      els.formBodySection.innerHTML = '';

      for (const f of ep.fields) {
        const group = document.createElement('div');
        group.className = 'field-group';
        const hintHtml = f.hint ? `<span class="field-hint">${f.hint}</span>` : '';
        if (f.type === 'select') {
          const opts = f.options
            .map((opt) => `<option value="${opt}" ${draft.body[f.key] === opt ? 'selected' : ''}>${opt}</option>`)
            .join('');
          group.innerHTML = `<label>${f.label} ${hintHtml}</label><select>${opts}</select>`;
          group.querySelector('select').addEventListener('change', (e) => {
            draft.body[f.key] = e.target.value;
          });
        } else {
          const stepAttr = f.step ? `step="${f.step}"` : '';
          group.innerHTML = `
            <label>${f.label} ${hintHtml}</label>
            <input type="${f.type === 'number' ? 'number' : 'text'}" ${stepAttr} value="${escapeAttr(draft.body[f.key])}" />
          `;
          group.querySelector('input').addEventListener('input', (e) => {
            draft.body[f.key] = f.type === 'number'
              ? (e.target.value === '' ? '' : Number(e.target.value))
              : e.target.value;
          });
        }
        els.formBodySection.appendChild(group);
      }
    } else {
      els.formBodySection.classList.add('hidden');
      els.jsonBodySection.classList.remove('hidden');
      els.rawJsonInput.value = JSON.stringify(draft.body, null, 2);
      els.jsonError.classList.add('hidden');
    }

    renderContextBar();
  }

  function renderBackendPreview(ep) {
    const flow = ep.backendFlow;
    els.traceStatusBadge.textContent = 'Preview';
    els.traceStatusBadge.className = 'trace-badge';
    els.flowSummary.textContent = flow.summary;
    els.probeBox.classList.add('hidden');
    els.probeBox.innerHTML = '';

    els.traceSteps.innerHTML = flow.steps
      .map((s, idx) => `
        <li class="trace-step">
          <div class="step-num">${idx + 1}</div>
          <div>
            <div class="step-title">
              <span>${escapeHtml(s.title)}</span>
              <span class="step-tag ${s.tagClass || ''}">${escapeHtml(s.tag)}</span>
            </div>
            <div class="step-detail">${escapeHtml(s.detail)}</div>
          </div>
        </li>
      `)
      .join('');
  }

  function renderBackendExecutionResult(ep, result) {
    const flow = ep.backendFlow;
    const isNetworkErr = result.status === 0;
    const isOk = result.ok;

    els.traceStatusBadge.textContent = isNetworkErr
      ? 'Unreachable'
      : isOk
        ? `Executed · ${result.durationMs}ms`
        : `HTTP ${result.status} · ${result.durationMs}ms`;
    els.traceStatusBadge.className = `trace-badge ${isOk ? 'ok' : 'err'}`;
    els.flowSummary.textContent = flow.summary;

    // Determine per-step status intelligently based on the HTTP status & errorCode
    const errorCode = result.body?.errorCode;
    const stepStatuses = flow.steps.map(() => (isOk ? 'ok' : 'pending'));

    if (!isOk) {
      if (isNetworkErr) {
        stepStatuses[0] = 'err';
        for (let i = 1; i < stepStatuses.length; i++) stepStatuses[i] = 'skipped';
      } else if (ep.id === 'ticket-book' && (result.status === 503 || errorCode === 'SERVICE_UNAVAILABLE')) {
        stepStatuses[0] = 'ok';
        stepStatuses[1] = 'err';
        for (let i = 2; i < stepStatuses.length; i++) stepStatuses[i] = 'skipped';
      } else if (result.status === 400 || result.status === 404 || result.status === 409) {
        // Controller or validation or state check rejected
        stepStatuses[0] = result.status === 400 && ep.id === 'guest-create' ? 'err' : 'ok';
        const failIdx = Math.min(1, stepStatuses.length - 1);
        if (stepStatuses[0] !== 'err') stepStatuses[failIdx] = 'err';
        for (let i = failIdx + 1; i < stepStatuses.length; i++) stepStatuses[i] = 'skipped';
      } else {
        const failIdx = Math.min(1, stepStatuses.length - 1);
        stepStatuses[0] = 'ok';
        stepStatuses[failIdx] = 'err';
        for (let i = failIdx + 1; i < stepStatuses.length; i++) stepStatuses[i] = 'skipped';
      }
    }

    els.traceSteps.innerHTML = flow.steps
      .map((s, idx) => {
        const st = stepStatuses[idx];
        const icon = st === 'ok' ? '✓' : st === 'err' ? '!' : idx + 1;
        return `
          <li class="trace-step ${st}">
            <div class="step-num">${icon}</div>
            <div>
              <div class="step-title">
                <span>${escapeHtml(s.title)}</span>
                <span class="step-tag ${s.tagClass || ''}">${escapeHtml(s.tag)}</span>
              </div>
              <div class="step-detail">${escapeHtml(s.detail)}</div>
            </div>
          </li>
        `;
      })
      .join('');

    // Live observed probes returned by proxy
    const notes = [];
    if (isNetworkErr) {
      notes.push(`<strong>Connection failed:</strong> ${escapeHtml(result.error || 'Target port refused connection')}. Make sure ${escapeHtml(ep.serviceName)} is running.`);
    }
    if (ep.id === 'ticket-book' && (result.status === 503 || errorCode === 'SERVICE_UNAVAILABLE')) {
      notes.push(`<strong>Resilience4j Fallback Triggered:</strong> Ticket Service could not complete <code>ShowServiceClient.bookSeats()</code> and returned <code>SERVICE_UNAVAILABLE</code> (HTTP 503) without creating orphan tickets or emitting a Kafka event.`);
    }
    if (ep.id === 'ticket-book' && isOk && result.body?.bookingId) {
      notes.push(`<strong>DB &amp; Kafka Outcome:</strong> Created booking <code>#${result.body.bookingId}</code> (seats: <code>${escapeHtml((result.body.seatNumbers || []).join(', '))}</code>, total: <code>${result.body.totalPrice}</code>) and published <code>TicketBookedEvent</code> to Kafka topic <code>ticket-events</code>.`);
    }
    if (ep.id === 'payment-create' && isOk && result.body?.data) {
      const p = result.body.data;
      notes.push(`<strong>Payment Outcome:</strong> Status <code>${escapeHtml(p.paymentStatus)}</code> · Transaction <code>${escapeHtml(p.transactionId || 'N/A')}</code> · Published event to Kafka.`);
    }
    if (result.probes?.seatAvailability?.data) {
      const inv = result.probes.seatAvailability.data;
      notes.push(`<strong>Live Seat Inventory (showDb):</strong> Schedule #${inv.scheduleId} now has <strong>${inv.availableSeats}</strong> available / <strong>${inv.reservedSeats}</strong> reserved seats.`);
    }
    if (result.probes?.resilience?.circuitBreakers?.['show-service']) {
      renderCircuitBreaker(result.probes.resilience);
      const cb = result.probes.resilience.circuitBreakers['show-service'];
      notes.push(`<strong>Circuit Breaker (show-service):</strong> State is <code>${escapeHtml(cb.state)}</code> (${cb.bufferedCalls} buffered, ${cb.failedCalls} failed, failure rate ${cb.failureRate}).`);
    }

    if (notes.length > 0) {
      els.probeBox.innerHTML = notes.join('<br/>');
      els.probeBox.classList.remove('hidden');
    } else {
      els.probeBox.classList.add('hidden');
    }
  }

  function captureIdsFromResponse(ep, result) {
    if (!result.ok || !result.body) return;
    const payload = result.body.data !== undefined ? result.body.data : result.body;
    if (!payload || typeof payload !== 'object') return;

    if (ep.service === 'guest' && payload.id) {
      memory.guestId = payload.id;
      if (payload.email) memory.guestEmail = payload.email;
    }
    if ((ep.id === 'show-create' || ep.id === 'show-get-id' || ep.id === 'show-update') && payload.id) {
      memory.showId = payload.id;
    }
    if ((ep.id === 'schedule-create' || ep.id === 'schedule-update') && payload.id) {
      memory.scheduleId = payload.id;
    }
    if ((ep.id === 'inventory-create' || ep.id === 'inventory-update') && payload.id) {
      memory.inventoryId = payload.id;
    }
    if (ep.service === 'ticket' && payload.bookingId) {
      memory.bookingId = payload.bookingId;
      if (payload.totalPrice !== undefined) memory.amount = payload.totalPrice;
    }
    if (ep.service === 'payment' && payload.id) {
      memory.paymentId = payload.id;
      if (payload.bookingId) memory.bookingId = payload.bookingId;
    }
    renderContextBar();
  }

  async function sendRequest() {
    const ep = activeEndpoint;
    const draft = ensureDraft(ep);
    let bodyPayload = null;

    if (ep.fields.length > 0) {
      if (bodyMode === 'json') {
        try {
          bodyPayload = JSON.parse(els.rawJsonInput.value || '{}');
          draft.body = bodyPayload;
          els.jsonError.classList.add('hidden');
        } catch (err) {
          els.jsonError.textContent = `Invalid JSON: ${err.message}`;
          els.jsonError.classList.remove('hidden');
          return;
        }
      } else {
        bodyPayload = draft.body;
      }
    }

    const { proxyUrl } = buildTargetUrl(ep, draft);
    els.btnSend.disabled = true;
    els.btnSend.textContent = 'Sending...';

    try {
      const res = await fetch(proxyUrl, {
        method: ep.method,
        headers: bodyPayload ? { 'Content-Type': 'application/json' } : {},
        body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
      });
      const result = await res.json();

      renderResponse(result);
      renderBackendExecutionResult(ep, result);
      captureIdsFromResponse(ep, result);
    } catch (err) {
      renderResponse({
        status: 0,
        statusMessage: 'UI Proxy Error',
        ok: false,
        durationMs: 0,
        body: { error: err.message },
        rawBody: err.message,
        error: err.message,
      });
    } finally {
      els.btnSend.disabled = false;
      els.btnSend.innerHTML = 'Send Request <span class="kbd">Ctrl+↵</span>';
    }
  }

  function renderResponse(result) {
    els.resStatus.classList.remove('hidden', 'st-2xx', 'st-4xx', 'st-5xx');
    els.resTime.classList.remove('hidden');
    els.resSize.classList.remove('hidden');

    if (result.status === 0) {
      els.resStatus.textContent = 'Connection Error';
      els.resStatus.classList.add('st-5xx');
    } else {
      els.resStatus.textContent = `${result.status} ${result.statusMessage || ''}`.trim();
      if (result.status >= 200 && result.status < 300) els.resStatus.classList.add('st-2xx');
      else if (result.status >= 400 && result.status < 500) els.resStatus.classList.add('st-4xx');
      else els.resStatus.classList.add('st-5xx');
    }

    els.resTime.textContent = `${result.durationMs} ms`;
    const raw = typeof result.body === 'object' && result.body !== null
      ? JSON.stringify(result.body, null, 2)
      : (result.rawBody || result.error || '(empty response)');
    lastResponseRaw = raw;
    els.resSize.textContent = `${new Blob([raw]).size} B`;
    els.btnCopyRes.classList.remove('hidden');

    els.responseBody.innerHTML = `<pre class="response-pre">${escapeHtml(raw)}</pre>`;
  }

  function selectEndpoint(id) {
    const found = endpoints.find((e) => e.id === id);
    if (!found) return;
    activeEndpoint = found;
    renderSidebar();
    renderRequestEditor();
    renderBackendPreview(found);
  }

  function renderCircuitBreaker(resilience) {
    const cb = resilience?.circuitBreakers?.['show-service'];
    if (!cb) {
      els.cbStatePill.textContent = 'Unavailable';
      els.cbStatePill.className = 'cb-pill cb-unknown';
      els.cbMetrics.textContent = 'Start Ticket Service (:8083) to monitor Resilience4j circuit breaker, time limiter, and events.';
      return;
    }

    els.cbStatePill.textContent = cb.state;
    els.cbStatePill.className = `cb-pill cb-${cb.state}`;
    els.cbMetrics.innerHTML = `
      <div>Target: <code>show-service</code> (threshold 50%, min 5 calls, open 10s, timeout 2s)</div>
      <div class="cb-grid">
        <div class="cb-stat">
          <div class="cb-stat-val">${escapeHtml(String(cb.failureRate))}</div>
          <div class="cb-stat-lbl">Failure Rate</div>
        </div>
        <div class="cb-stat">
          <div class="cb-stat-val">${cb.bufferedCalls} / 10</div>
          <div class="cb-stat-lbl">Buffered Calls</div>
        </div>
        <div class="cb-stat">
          <div class="cb-stat-val">${cb.failedCalls} (${cb.notPermittedCalls} blocked)</div>
          <div class="cb-stat-lbl">Failed / Blocked</div>
        </div>
      </div>
    `;
  }

  async function refreshStatus() {
    try {
      const res = await fetch('/api/ui/status');
      const data = await res.json();
      lastStatusSnapshot = data;

      // Top service pills
      els.servicePills.innerHTML = '';
      for (const svc of Object.values(data.services)) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'svc-pill';
        pill.title = `${svc.name} (${svc.baseUrl}) — ${svc.db} | ${svc.kafka}`;
        pill.innerHTML = `
          <span class="dot ${svc.up ? 'up' : 'down'}"></span>
          <span>${svc.name.replace(' Service', '')} :${svc.port}</span>
        `;
        pill.addEventListener('click', () => openModal('services-modal'));
        els.servicePills.appendChild(pill);
      }

      // Infra badges
      const dbUp = data.infrastructure.postgres.up;
      const kafkaUp = data.infrastructure.kafka.up;
      els.infraBadges.innerHTML = `
        <span class="infra-pill ${dbUp ? 'up' : 'down'}" title="PostgreSQL localhost:5000">DB :5000</span>
        <span class="infra-pill ${kafkaUp ? 'up' : 'down'}" title="Kafka Broker localhost:9092">Kafka :9092</span>
      `;

      renderCircuitBreaker(data.resilience);
      renderServicesManager(data.services);
    } catch {
      // ignore transient status poll failures
    }
  }

  function renderServicesManager(services) {
    if (!services) return;
    els.servicesManagerList.innerHTML = '';
    for (const svc of Object.values(services)) {
      const row = document.createElement('div');
      row.className = 'svc-row';
      const statusText = svc.up
        ? (svc.managed ? `RUNNING (UI PID ${svc.pid})` : 'RUNNING (External)')
        : 'OFFLINE';
      row.innerHTML = `
        <div class="svc-row-info">
          <div class="svc-row-name">
            <span class="dot ${svc.up ? 'up' : 'down'}"></span>
            <span>${escapeHtml(svc.name)}</span>
            <span class="step-tag">${statusText}</span>
          </div>
          <div class="svc-row-sub">${escapeHtml(svc.baseUrl)} · ${escapeHtml(svc.db)}</div>
        </div>
        <div>
          ${svc.managed
            ? `<button type="button" class="btn btn-ghost btn-xs" data-svc-action="stop" data-svc-id="${svc.id}">Stop</button>`
            : !svc.up
              ? `<button type="button" class="btn btn-primary btn-xs" data-svc-action="start" data-svc-id="${svc.id}">Start</button>`
              : `<span class="field-hint">External</span>`
          }
        </div>
      `;
      els.servicesManagerList.appendChild(row);
    }

    els.servicesManagerList.querySelectorAll('[data-svc-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-svc-id');
        const action = btn.getAttribute('data-svc-action');
        btn.disabled = true;
        await fetch(`/api/ui/services/${id}/${action}`, { method: 'POST' });
        setTimeout(refreshStatus, 800);
      });
    });
  }

  const feedItems = [];
  function addFeedItem(evt) {
    feedItems.unshift(evt);
    if (feedItems.length > 150) feedItems.pop();
    renderFeed();
  }

  function renderFeed() {
    const filtered = feedItems.filter((item) => {
      if (feedFilter === 'ops') return item.type !== 'service-log';
      if (feedFilter === 'logs') return item.type === 'service-log';
      return true;
    });

    if (!filtered.length) {
      els.feedList.innerHTML = '<div class="feed-empty">No matching backend activity yet.</div>';
      return;
    }

    els.feedList.innerHTML = filtered
      .slice(0, 60)
      .map((item) => {
        const time = new Date(item.timestamp).toLocaleTimeString();
        if (item.type === 'http-start') {
          return `
            <div class="feed-item">
              <div class="feed-head"><span>${escapeHtml(item.service.toUpperCase())} → REQUEST</span><span>${time}</span></div>
              <div class="feed-msg mono">${escapeHtml(item.method)} ${escapeHtml(item.path)}</div>
            </div>
          `;
        }
        if (item.type === 'http-complete') {
          const isErr = !item.ok;
          const statusLabel = item.status === 0 ? 'CONN ERR' : `HTTP ${item.status}`;
          return `
            <div class="feed-item ${isErr ? 'err' : ''}">
              <div class="feed-head"><span>${escapeHtml(item.service.toUpperCase())} ← ${statusLabel}</span><span>${item.durationMs}ms · ${time}</span></div>
              <div class="feed-msg mono">${escapeHtml(item.method)} ${escapeHtml(item.path)}${item.error ? ` — ${escapeHtml(item.error)}` : ''}</div>
            </div>
          `;
        }
        if (item.type === 'circuit-breaker') {
          return `
            <div class="feed-item cb">
              <div class="feed-head"><span>RESILIENCE4J</span><span>${time}</span></div>
              <div class="feed-msg">${escapeHtml(item.summary)}</div>
            </div>
          `;
        }
        if (item.type === 'service-log') {
          return `
            <div class="feed-item ${item.level === 'ERROR' ? 'err' : ''}">
              <div class="feed-head"><span>${escapeHtml(item.service.toUpperCase())} LOG</span><span>${time}</span></div>
              <div class="feed-msg mono">${escapeHtml(item.line)}</div>
            </div>
          `;
        }
        return '';
      })
      .join('');
  }

  function connectSse() {
    const es = new EventSource('/api/ui/events');
    es.addEventListener('init', (e) => {
      const list = JSON.parse(e.data || '[]');
      for (const item of list) feedItems.unshift(item);
      renderFeed();
    });
    for (const type of ['http-start', 'http-complete', 'circuit-breaker', 'service-log']) {
      es.addEventListener(type, (e) => addFeedItem(JSON.parse(e.data)));
    }
  }

  function openModal(id) {
    document.getElementById(id)?.classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id)?.classList.add('hidden');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return String(str ?? '').replace(/"/g, '&quot;');
  }

  // Event Listeners
  els.endpointFilter.addEventListener('input', renderSidebar);

  els.bodyModeToggle.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-mode');
      if (nextMode === bodyMode) return;
      if (bodyMode === 'json') {
        try {
          const parsed = JSON.parse(els.rawJsonInput.value || '{}');
          ensureDraft(activeEndpoint).body = parsed;
          els.jsonError.classList.add('hidden');
        } catch (err) {
          els.jsonError.textContent = `Fix JSON before switching: ${err.message}`;
          els.jsonError.classList.remove('hidden');
          return;
        }
      }
      bodyMode = nextMode;
      els.bodyModeToggle.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-mode') === bodyMode));
      renderRequestEditor();
    });
  });

  els.btnResetSample.addEventListener('click', () => {
    delete draftState[activeEndpoint.id];
    renderRequestEditor();
  });

  els.btnSend.addEventListener('click', sendRequest);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      sendRequest();
    }
  });

  els.btnCopyRes.addEventListener('click', async () => {
    if (!lastResponseRaw) return;
    await navigator.clipboard.writeText(lastResponseRaw);
    els.btnCopyRes.textContent = 'Copied!';
    setTimeout(() => { els.btnCopyRes.textContent = 'Copy JSON'; }, 1200);
  });

  els.feedFilter.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      feedFilter = btn.getAttribute('data-feed');
      els.feedFilter.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-feed') === feedFilter));
      renderFeed();
    });
  });

  els.btnClearFeed.addEventListener('click', () => {
    feedItems.length = 0;
    renderFeed();
  });

  els.btnServices.addEventListener('click', () => openModal('services-modal'));
  els.btnSettings.addEventListener('click', () => openModal('settings-modal'));

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  els.settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(els.settingsForm);
    const services = Object.fromEntries(formData.entries());
    await fetch('/api/ui/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ services }),
    });
    closeModal('settings-modal');
    await refreshStatus();
    renderRequestEditor();
  });

  // Init
  selectEndpoint(endpoints[0].id);
  refreshStatus();
  setInterval(refreshStatus, 5000);
  connectSse();
})();
