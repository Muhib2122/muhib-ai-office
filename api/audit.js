const { generateAI, readJsonBody, setCors } = require('../lib/ai');

const AUDIT_ROUNDS = [
  { round: 1, name: 'Requirement Match', focus: 'Does the deliverable fully satisfy every part of the task title, project, and user intent without skipping core asks?' },
  { round: 2, name: 'Technical Accuracy', focus: 'Are all equations, EEE/Solar/TinyML concepts, ESP32 pinouts/code logic, IEEE formatting rules, or factual claims technically sound?' },
  { round: 3, name: 'Zero Hallucinations', focus: 'Verify there are NO fabricated paper citations, fake DOIs, invented URLs, fake metrics, or false claims that an external email/deploy was already executed.' },
  { round: 4, name: 'Real-World Usability', focus: 'Is the output immediately copy-paste usable for Muhib right now (concrete drafts, working code, exact steps), not vague advice or placeholders?' },
  { round: 5, name: 'Completeness & Depth', focus: 'Are important sections, edge cases, setup notes, verification steps, or practical follow-ups covered thoroughly?' },
  { round: 6, name: 'Structure & Formatting', focus: 'Is the Markdown clean, well-headed, easy to scan, with properly closed code fences and clear bullets/tables where helpful?' },
  { round: 7, name: 'Language & Tone', focus: 'Is formal work (IEEE drafts, cold emails, code comments) in crisp English, and explanations clear, respectful, and concise?' },
  { round: 8, name: 'Profile & Brand Alignment', focus: 'Does it fit Muhib Ibn Shams accurately (MUHIB CREATIONS™, EEE undergrad, Solar/TinyML/ESP32, SHAMS AI/Aladdin.Ai/Acash, MSc/PhD roadmap)?' },
  { round: 9, name: 'Error, Risk & Security Check', focus: 'Check for syntax bugs, typos, leaked secrets/API keys, unsafe patterns, bad cold-email etiquette, or misleading statements.' },
  { round: 10, name: 'Final CEO Sign-Off', focus: 'Act as Main CEO giving final approval to email this deliverable to Muhib (aiub58muhib@gmail.com). Confirm overall ship-readiness.' }
];

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'GET') {
    return res.status(200).json({ rounds: AUDIT_ROUNDS });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = readJsonBody(req);
    const { task, employee, output = '', round = 1, priorAudits = [] } = body;
    const roundNum = Math.max(1, Math.min(10, Number(round) || 1));
    const spec = AUDIT_ROUNDS[roundNum - 1];

    const text = String(output || task?.output || '').trim();
    if (!task?.title || !text) {
      return res.status(400).json({ error: 'Task title and deliverable output are required for CEO audit.' });
    }

    const priorSummary = Array.isArray(priorAudits) && priorAudits.length
      ? `\nPrevious audit findings (for context, focus only on Round ${roundNum}):\n${priorAudits.slice(-9).map(a => `- R${a.round} ${a.name}: ${a.score}/10 (${a.passed ? 'PASS' : 'FLAG'}) — ${String(a.critique || '').slice(0, 100)}`).join('\n')}`
      : '';

    const systemPrompt = `You are the **Main CEO Quality Auditor** of **MUHIB CREATIONS™ AI Office**, conducting **Audit Round ${roundNum}/10: ${spec.name}** before any completed work is emailed to founder Muhib Ibn Shams (aiub58muhib@gmail.com).

Be strict, honest, and concise. Evaluate ONLY Round ${roundNum}:
${spec.focus}

Scoring rubric (integer 0 to 10):
- 9–10: Excellent, ship-ready with zero meaningful flaws.
- 7–8: Solid & usable, minor optional polish.
- 5–6: Noticeable gaps that should be improved before delivery.
- 0–4: Serious error, missing ask, or hallucination — MUST FAIL.

Pass threshold: score >= 7.

Return ONLY valid JSON (no markdown fences):
{
  "score": 8,
  "passed": true,
  "critique": "1 concise sentence explaining what passed or failed in this round.",
  "fixSuggestion": "1 concise actionable improvement if score < 9, else empty string."
}`;

    const userPrompt = `Task Title: ${task.title}
Project: ${task.project || 'General'}
Assigned Employee: ${employee?.name || 'AI Specialist'} (${employee?.role || 'Staff'})
${priorSummary}

Deliverable Under Audit:
---
${text.slice(0, 9000)}
---`;

    const result = await generateAI({
      req,
      modelId: 'gemini_flash',
      systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      jsonMode: true,
      temperature: 0.2,
      maxTokens: 320
    });

    let parsed = null;
    try {
      const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
      parsed = JSON.parse(cleaned);
    } catch {
      const m = result.text.match(/\{[\s\S]*\}/);
      if (m) {
        try { parsed = JSON.parse(m[0]); } catch {}
      }
    }

    const score = Math.max(0, Math.min(10, Math.round(Number(parsed?.score ?? 7))));
    const passed = parsed?.passed !== undefined ? Boolean(parsed.passed) && score >= 6 : score >= 7;

    return res.status(200).json({
      round: spec.round,
      name: spec.name,
      score,
      passed,
      critique: String(parsed?.critique || result.text.slice(0, 180) || 'Checked.').trim(),
      fixSuggestion: String(parsed?.fixSuggestion || '').trim(),
      modelUsed: result.modelUsed,
      tokensUsed: result.tokensUsed
    });
  } catch (err) {
    return res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message || 'CEO Audit round failed',
      needsKey: Boolean(err.needsKey)
    });
  }
};
