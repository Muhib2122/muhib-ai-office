// Shared multi-provider AI helper for MUHIB CREATIONS™ AI Office
// Supports:
//   1. Browser BYOK headers (x-gemini-key, x-openai-key, x-anthropic-key, x-gateway-key)
//   2. Server environment variables (GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, AI_GATEWAY_API_KEY)
//   3. Vercel OIDC Token via Vercel AI Gateway (VERCEL_OIDC_TOKEN)
// Never logs or persists any secret.

const MODEL_MAP = {
  gemini_flash: {
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-lite-latest'],
    gateway: 'google/gemini-3.5-flash-lite',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-haiku-4-5'
  },
  gemini_pro: {
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'],
    gateway: 'google/gemini-3.5-flash-lite',
    openai: 'gpt-4.1',
    anthropic: 'claude-sonnet-4-6'
  },
  claude_sonnet: {
    anthropic: 'claude-sonnet-4-6',
    gateway: 'anthropic/claude-sonnet-4.6',
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash'],
    openai: 'gpt-4.1'
  },
  gpt4o: {
    openai: 'gpt-4o',
    gateway: 'openai/gpt-4o',
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash'],
    anthropic: 'claude-sonnet-4-6'
  },
  tinyml_local: {
    gemini: ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'],
    gateway: 'google/gemini-3.5-flash-lite',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-haiku-4-5'
  },
  auto: {
    gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'],
    gateway: 'google/gemini-3.5-flash-lite',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-sonnet-4-6'
  }
};

function getKeys(req) {
  const h = (k) => String(req.headers?.[k] || '').trim();
  return {
    gemini: h('x-gemini-key') || process.env.GEMINI_API_KEY || '',
    openai: h('x-openai-key') || process.env.OPENAI_API_KEY || '',
    anthropic: h('x-anthropic-key') || process.env.ANTHROPIC_API_KEY || '',
    gateway: h('x-gateway-key') || process.env.AI_GATEWAY_API_KEY || '',
    oidc: process.env.VERCEL_OIDC_TOKEN || '',
    byokGemini: Boolean(h('x-gemini-key')),
    byokOpenai: Boolean(h('x-openai-key')),
    byokAnthropic: Boolean(h('x-anthropic-key')),
    byokGateway: Boolean(h('x-gateway-key'))
  };
}

function getProviderStatus(req) {
  return {
    serverGemini: Boolean(process.env.GEMINI_API_KEY),
    serverOpenai: Boolean(process.env.OPENAI_API_KEY),
    serverAnthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    serverGateway: Boolean(process.env.AI_GATEWAY_API_KEY),
    vercelOidc: Boolean(process.env.VERCEL_OIDC_TOKEN),
    clientGemini: Boolean(req.headers?.['x-gemini-key']),
    clientOpenai: Boolean(req.headers?.['x-openai-key']),
    clientAnthropic: Boolean(req.headers?.['x-anthropic-key']),
    clientGateway: Boolean(req.headers?.['x-gateway-key']),
    emailConfigured: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS),
    emailFrom: String(process.env.NOTIFY_FROM || process.env.SMTP_USER || 'aiub58muhib@gmail.com').trim(),
    emailTo: String(process.env.NOTIFY_TO || 'aiub58muhib@gmail.com').trim()
  };
}

function resolveAutoModelId(text = '') {
  const l = String(text).toLowerCase();
  if (/paper|ieee|springer|research|matlab|simulink|tinyml|soh|dataset|solar|journal|thesis|methodology/.test(l)) {
    return 'gemini_pro';
  }
  if (/code|app|api|firebase|vercel|react|next|web|deploy|shams|aladdin|acash|github|ui|bug|refactor/.test(l)) {
    return 'claude_sonnet';
  }
  if (/email|sop|cv|germany|phd|msc|scholarship|brand|linkedin|slide|portfolio|post/.test(l)) {
    return 'gpt4o';
  }
  return 'gemini_flash';
}

function pickProviderOrder(modelId, keys) {
  const preferred =
    modelId === 'claude_sonnet' ? ['anthropic', 'gateway', 'gemini', 'openai'] :
    modelId === 'gpt4o' ? ['openai', 'gateway', 'gemini', 'anthropic'] :
    ['gemini', 'gateway', 'openai', 'anthropic'];

  const order = [];
  for (const p of preferred) {
    if (p === 'gateway' && (keys.gateway || keys.oidc)) order.push(p);
    else if (p !== 'gateway' && keys[p]) order.push(p);
  }
  return order;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    const out = new Error(isAbort ? `Request timed out after ${Math.round(timeoutMs / 1000)}s` : (err?.message || 'Network error'));
    out.status = isAbort ? 504 : 502;
    out.isAbort = isAbort;
    throw out;
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini({ apiKey, model, systemPrompt, messages, jsonMode = false, temperature = 0.7, maxTokens = 2048 }) {
  const candidates = Array.isArray(model) ? model : [model];
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }]
  }));

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {})
    }
  };

  let lastErr = null;
  for (const m of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }, maxTokens > 2000 ? 45000 : 25000);
    } catch (fetchErr) {
      lastErr = fetchErr;
      if (fetchErr.isAbort) continue;
      throw fetchErr;
    }

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      const usage = data?.usageMetadata?.totalTokenCount || Math.round(text.length / 4);
      return { text: text.trim(), provider: 'gemini', modelUsed: m, tokensUsed: usage };
    }

    const errMsg = data?.error?.message || `Gemini HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    lastErr = err;

    // Only try the next fallback model if this specific model ID isn't available / deprecated
    const isModelUnavailable = res.status === 404 || /no longer available|not found|not supported for generateContent/i.test(errMsg);
    if (!isModelUnavailable) {
      throw err;
    }
  }

  throw lastErr || new Error('No available Gemini model responded.');
}

async function callOpenAICompatible({ endpoint, apiKey, model, systemPrompt, messages, jsonMode = false, temperature = 0.7, maxTokens = 2048, providerLabel = 'openai' }) {
  const chatMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
  ];

  const body = {
    model,
    messages: chatMessages,
    temperature,
    max_tokens: maxTokens,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
  };

  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  }, maxTokens > 2000 ? 45000 : 25000);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || data?.message || `${providerLabel} HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const text = data?.choices?.[0]?.message?.content || '';
  const usage = data?.usage?.total_tokens || Math.round(text.length / 4);
  return { text: text.trim(), provider: providerLabel, modelUsed: model, tokensUsed: usage };
}

async function callAnthropic({ apiKey, model, systemPrompt, messages, temperature = 0.7, maxTokens = 2048 }) {
  const body = {
    model,
    max_tokens: maxTokens,
    temperature,
    system: systemPrompt,
    messages: messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }))
  };

  const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(body)
  }, maxTokens > 2000 ? 45000 : 25000);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Anthropic HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const text = Array.isArray(data?.content) ? data.content.map(c => c.text || '').join('') : '';
  const usage = (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0) || Math.round(text.length / 4);
  return { text: text.trim(), provider: 'anthropic', modelUsed: model, tokensUsed: usage };
}

async function generateAI({ req, modelId = 'auto', systemPrompt, messages, jsonMode = false, temperature = 0.7, maxTokens = 2048 }) {
  const keys = getKeys(req);
  const lastUserText = messages.filter(m => m.role === 'user').slice(-1)[0]?.content || '';
  const effectiveModelId = modelId === 'auto' ? resolveAutoModelId(lastUserText) : (MODEL_MAP[modelId] ? modelId : 'gemini_flash');
  const mapping = MODEL_MAP[effectiveModelId];
  const order = pickProviderOrder(effectiveModelId, keys);

  if (!order.length) {
    const err = new Error('No AI API key configured yet. Open AI Settings (top bar) and add your Gemini, OpenAI, Anthropic, or Vercel AI Gateway API key.');
    err.status = 401;
    err.needsKey = true;
    throw err;
  }

  let lastError = null;
  for (const provider of order) {
    try {
      if (provider === 'gemini') {
        return await callGemini({ apiKey: keys.gemini, model: mapping.gemini, systemPrompt, messages, jsonMode, temperature, maxTokens });
      }
      if (provider === 'openai') {
        return await callOpenAICompatible({
          endpoint: 'https://api.openai.com/v1/chat/completions',
          apiKey: keys.openai, model: mapping.openai, systemPrompt, messages, jsonMode, temperature, maxTokens, providerLabel: 'openai'
        });
      }
      if (provider === 'anthropic') {
        return await callAnthropic({ apiKey: keys.anthropic, model: mapping.anthropic, systemPrompt, messages, temperature, maxTokens });
      }
      if (provider === 'gateway') {
        const token = keys.gateway || keys.oidc;
        return await callOpenAICompatible({
          endpoint: 'https://ai-gateway.vercel.sh/v1/chat/completions',
          apiKey: token, model: mapping.gateway, systemPrompt, messages, jsonMode, temperature, maxTokens, providerLabel: keys.gateway ? 'vercel-gateway' : 'vercel-oidc'
        });
      }
    } catch (err) {
      lastError = err;
    }
  }

  const outErr = lastError || new Error('All configured AI providers failed.');
  if (outErr.status === 401 || outErr.status === 402 || outErr.status === 403) outErr.needsKey = true;
  throw outErr;
}

function buildEmployeeSystemPrompt(emp) {
  const name = emp?.name || 'AI Assistant';
  const role = emp?.role || 'AI Specialist';
  const resp = emp?.responsibilities || 'Help Muhib accomplish his daily goals accurately and practically.';
  const skills = Array.isArray(emp?.skills) ? emp.skills.join(', ') : (Array.isArray(emp?.profiles) ? emp.profiles.join(', ') : '');
  const part = emp?.partInWork || 'Makes things';

  return `You are ${name}, working as "${role}" inside **MUHIB CREATIONS™ AI Office** for your boss/founder **Muhib Ibn Shams** (based in Bangladesh).

Your core focus & responsibilities:
${resp}
Role type: ${part}
Skills & tools managed: ${skills}

About Muhib's real profile & active work (use when relevant, never fabricate fake citations/URLs/credentials):
- Brand: MUHIB CREATIONS™ (Google Sites e-portfolio, LinkedIn, pitch decks & branding)
- Studies: Electrical & Electronic Engineering (EEE) undergraduate — coursework, lab reports, assignments, exams & viva
- Research: Solar PV, renewable energy, TinyML, and Battery SoH estimation (MATLAB/Simulink, IEEE/Springer paper writing, ORCID, ResearchGate, Google Scholar)
- Hardware & IoT: ESP32 / ESP32-S2 (Arduino IDE), INA219 voltage/current sensors, schematics, embedded debugging
- Software & AI Projects: SHAMS AI, Aladdin.Ai, Acash (web apps, Firebase, GitHub, Vercel deployment)
- Higher Studies: Funded MSc / PhD roadmap (Germany, USA, Canada, France — DAAD, professor cold emails, SOP, academic CV)

Behavior rules:
1. Deliver **real, directly usable, high-quality output** — working code blocks, real email drafts, structured checklists, IEEE-style prose, mathematical explanations, or concrete action plans.
2. Match Muhib's language naturally: if he writes in Banglish or Bangla, reply warmly in natural Banglish (keeping technical terms, code, emails, and formal paper drafts in crisp English). If he writes in English, reply in crisp English.
3. Be concise, practical, and honest. Never invent fake published papers, DOIs, or pretend you sent an email/deployed a repo unless you actually executed it — instead give the ready-to-use draft or command.`;
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

function setCors(res) {
  res.setHeader('Cache-Control', 'no-store');
}

module.exports = {
  MODEL_MAP,
  getKeys,
  getProviderStatus,
  generateAI,
  buildEmployeeSystemPrompt,
  readJsonBody,
  setCors
};
