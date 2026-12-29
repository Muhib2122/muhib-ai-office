const { generateAI, readJsonBody, setCors } = require('../lib/ai');

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = readJsonBody(req);
    const { goal = '', employees = [], autoRoute = true } = body;
    const cleanGoal = String(goal || '').trim().slice(0, 500);
    if (!cleanGoal) {
      return res.status(400).json({ error: 'Goal is required.' });
    }
    if (!Array.isArray(employees) || !employees.length) {
      return res.status(400).json({ error: 'Employee roster is required.' });
    }

    const rosterText = employees.slice(0, 30).map(e =>
      `- id="${e.id}" | name="${e.name}" | role="${e.role}" | zone="${e.zone}" | defaultModel="${e.model || 'auto'}" | skills=[${(e.skills || []).join(', ')}]`
    ).join('\n');

    const systemPrompt = `You are the AI Work Router for MUHIB CREATIONS™ AI Office.
Given a goal and the employee roster, break the goal into 3 to 5 concrete, actionable subtasks and assign each subtask to the best-matched employeeId from the roster.
Valid model IDs: "gemini_flash", "gemini_pro", "claude_sonnet", "gpt4o", "tinyml_local", "auto".
Valid priorities: "high", "medium", "low".

Return ONLY valid JSON with this exact shape (no markdown fences):
{
  "subtasks": [
    {
      "title": "Specific actionable deliverable title",
      "employeeId": "exact id from roster",
      "model": "valid model id",
      "priority": "high",
      "project": "Short project label",
      "estTokens": 8.5,
      "rationale": "Why this employee & model"
    }
  ]
}`;

    const result = await generateAI({
      req,
      modelId: 'gemini_flash',
      systemPrompt,
      messages: [{ role: 'user', content: `Goal: ${cleanGoal}\nAuto-route optimal model: ${autoRoute ? 'YES' : 'NO (prefer each employee defaultModel)'}\n\nRoster:\n${rosterText}` }],
      jsonMode: true,
      temperature: 0.35,
      maxTokens: 1200
    });

    let parsed = null;
    try {
      const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      const match = result.text.match(/\{[\s\S]*\}/);
      if (match) {
        try { parsed = JSON.parse(match[0]); } catch {}
      }
    }

    const validIds = new Set(employees.map(e => e.id));
    const validModels = new Set(['gemini_flash', 'gemini_pro', 'claude_sonnet', 'gpt4o', 'tinyml_local', 'auto']);
    const subtasks = Array.isArray(parsed?.subtasks)
      ? parsed.subtasks.slice(0, 6).map(st => {
          const emp = employees.find(e => e.id === st.employeeId) || employees[0];
          return {
            title: String(st.title || cleanGoal).slice(0, 140),
            employeeId: validIds.has(st.employeeId) ? st.employeeId : emp.id,
            model: (autoRoute && validModels.has(st.model)) ? st.model : (emp.model || 'auto'),
            priority: ['high', 'medium', 'low'].includes(st.priority) ? st.priority : 'medium',
            project: String(st.project || cleanGoal).slice(0, 32),
            estTokens: Math.max(1, Math.min(40, Number(st.estTokens) || 8)),
            rationale: String(st.rationale || '').slice(0, 140)
          };
        })
      : [];

    if (!subtasks.length) {
      throw new Error('AI planner returned no valid subtasks.');
    }

    return res.status(200).json({
      subtasks,
      provider: result.provider,
      modelUsed: result.modelUsed,
      tokensUsed: result.tokensUsed
    });
  } catch (err) {
    return res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message || 'AI work distribution failed',
      needsKey: Boolean(err.needsKey)
    });
  }
};
