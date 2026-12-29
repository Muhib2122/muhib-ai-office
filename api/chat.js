const { generateAI, buildEmployeeSystemPrompt, readJsonBody, setCors } = require('../lib/ai');

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = readJsonBody(req);
    const { employee, history = [], message = '', modelId = 'auto', tasksContext = [] } = body;
    const userMsg = String(message || '').trim();
    if (!userMsg) {
      return res.status(400).json({ error: 'Message is required.' });
    }

    const taskNote = Array.isArray(tasksContext) && tasksContext.length
      ? `\n\nCurrent open tasks assigned to you:\n${tasksContext.slice(0, 6).map(t => `- [${t.status}] ${t.title}`).join('\n')}`
      : '';

    const systemPrompt = buildEmployeeSystemPrompt(employee) + taskNote;
    const messages = [
      ...(Array.isArray(history) ? history.slice(-12) : []).map(m => ({
        role: m.from === 'user' ? 'user' : 'assistant',
        content: String(m.text || '')
      })),
      { role: 'user', content: userMsg }
    ];

    const result = await generateAI({
      req,
      modelId: modelId || employee?.model || 'auto',
      systemPrompt,
      messages,
      temperature: 0.7,
      maxTokens: 1800
    });

    return res.status(200).json({
      reply: result.text,
      provider: result.provider,
      modelUsed: result.modelUsed,
      tokensUsed: result.tokensUsed
    });
  } catch (err) {
    return res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message || 'AI chat failed',
      needsKey: Boolean(err.needsKey)
    });
  }
};
