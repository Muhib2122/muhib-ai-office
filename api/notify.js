const { readJsonBody, setCors } = require('../lib/ai');
const { getSmtpConfig, sendSmtpEmail } = require('../lib/smtp');

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function simpleMdToHtml(md) {
  const src = String(md || '').replace(/\r\n/g, '\n');
  const blocks = [];
  const withHolders = src.replace(/```([a-zA-Z0-9_+#.-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const idx = blocks.length;
    blocks.push(
      `<pre style="background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;overflow:auto;font-family:monospace;font-size:12px;line-height:1.45;"><code>${escHtml(code.replace(/\n$/, ''))}</code></pre>`
    );
    return `\u0000B${idx}\u0000`;
  });
  const fmt = (l) => escHtml(l)
    .replace(/`([^`\n]+)`/g, '<code style="background:#e2e8f0;padding:1px 4px;border-radius:4px;font-family:monospace;">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  return withHolders.split('\n').map(line => {
    const t = line.trim();
    const bm = t.match(/^\u0000B(\d+)\u0000$/);
    if (bm) return blocks[Number(bm[1])];
    if (!t) return '';
    if (t.startsWith('### ')) return `<h3 style="margin:12px 0 4px;color:#0f172a;font-size:14px;">${fmt(t.slice(4))}</h3>`;
    if (t.startsWith('## ')) return `<h2 style="margin:14px 0 6px;color:#047857;font-size:15px;">${fmt(t.slice(3))}</h2>`;
    if (t.startsWith('# ')) return `<h1 style="margin:16px 0 8px;color:#0f172a;font-size:17px;">${fmt(t.slice(2))}</h1>`;
    if (/^[-*•]\s+/.test(t)) return `<div style="margin:3px 0 3px 14px;">• ${fmt(t.replace(/^[-*•]\s+/, ''))}</div>`;
    if (/^\d+[.)]\s+/.test(t)) return `<div style="margin:3px 0 3px 14px;">${fmt(t)}</div>`;
    if (/^---+$/.test(t)) return '<hr style="border:0;border-top:1px solid #cbd5e1;margin:12px 0;"/>';
    return `<p style="margin:5px 0;line-height:1.55;color:#1e293b;">${fmt(t)}</p>`;
  }).join('');
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === 'GET') {
    const cfg = getSmtpConfig();
    return res.status(200).json({ configured: cfg.configured, from: cfg.from, to: cfg.to });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = readJsonBody(req);
    const cfg = getSmtpConfig();
    const to = cfg.to;

    if (body.test) {
      const result = await sendSmtpEmail({
        to,
        subject: '[MUHIB AI Office] ✅ Test Email — 10x CEO Audit Mailer Live',
        textBody: `Assalamu Alaikum Muhib!\n\nThis test confirms your MUHIB CREATIONS AI Office email pipeline is working:\nFrom: ${cfg.from}\nTo: ${to}\nTime: ${new Date().toISOString()}\n\nEvery completed task that passes the 10-round CEO Audit will now be delivered here automatically.`,
        htmlBody: `
          <div style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;">
            <h2 style="margin:0 0 8px;color:#0f172a;">✅ MUHIB CREATIONS™ AI Office — Mailer Live!</h2>
            <p style="color:#334155;font-size:14px;">Assalamu Alaikum Muhib! Tomar Gmail SMTP connection 100% active.</p>
            <table style="font-size:13px;color:#1e293b;margin:12px 0;">
              <tr><td style="padding:2px 10px 2px 0;"><strong>From:</strong></td><td>${escHtml(cfg.from)}</td></tr>
              <tr><td style="padding:2px 10px 2px 0;"><strong>To:</strong></td><td>${escHtml(to)}</td></tr>
              <tr><td style="padding:2px 10px 2px 0;"><strong>Time:</strong></td><td>${escHtml(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }))} (BST)</td></tr>
            </table>
            <p style="color:#475569;font-size:12px;">Now every task passing the <strong>10-Round Main CEO Audit</strong> can automatically email its full deliverable straight to your main inbox.</p>
          </div>`
      });
      return res.status(200).json(result);
    }

    const { task, employee, audit } = body;
    if (!task?.title || !task?.output) {
      return res.status(400).json({ error: 'Task title and output are required.' });
    }

    const rounds = Array.isArray(audit?.rounds) ? audit.rounds : [];
    const totalScore = Number(audit?.totalScore ?? 0);
    const passedAll = Boolean(audit?.passed);
    const verdict = passedAll ? 'PASS' : 'REVIEW';

    const subject = `[MUHIB AI Office] ${passedAll ? '✅' : '⚠️'} ${totalScore}/100 (10x Audit) — ${String(task.title).slice(0, 72)}`;

    const roundsText = rounds.map(r =>
      `R${r.round} ${r.name}: ${r.score}/10 [${r.passed ? 'PASS' : 'FLAG'}] — ${r.critique || ''}`
    ).join('\n');

    const textBody = [
      `MUHIB CREATIONS™ AI Office — 10x CEO Audited Deliverable`,
      `Task: ${task.title}`,
      `Owner: ${employee?.name || 'AI Staff'} (${employee?.role || ''})`,
      `Project: ${task.project || 'General'}`,
      `Model Used: ${task.modelUsed || task.model || 'auto'}`,
      `10-Round CEO Audit Score: ${totalScore}/100 (${verdict})`,
      ``,
      `=== 10-ROUND CEO AUDIT SCORECARD ===`,
      roundsText || '(Not run)',
      ``,
      `=== FULL DELIVERABLE ===`,
      String(task.output)
    ].join('\n');

    const auditRowsHtml = rounds.map(r => `
      <tr style="border-bottom:1px solid #e2e8f0;">
        <td style="padding:6px 8px;font-weight:600;white-space:nowrap;">R${escHtml(r.round)}. ${escHtml(r.name)}</td>
        <td style="padding:6px 8px;text-align:center;font-family:monospace;font-weight:700;color:${r.passed ? '#059669' : '#d97706'};">${escHtml(r.score)}/10</td>
        <td style="padding:6px 8px;font-size:12px;color:#334155;">${escHtml(r.critique || '')}</td>
      </tr>
    `).join('');

    const htmlBody = `
      <div style="font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;overflow:hidden;">
        <div style="background:#0f172a;color:#f8fafc;padding:18px 22px;">
          <div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#38bdf8;font-weight:700;">MUHIB CREATIONS™ AI COMMAND OFFICE</div>
          <h1 style="margin:6px 0 4px;font-size:18px;line-height:1.3;">${escHtml(task.title)}</h1>
          <div style="font-size:12px;color:#cbd5e1;">
            ${escHtml(employee?.name || 'AI Staff')} • ${escHtml(task.project || 'General')} • ${escHtml(task.modelUsed || task.model || 'auto')} • ${escHtml(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }))} BST
          </div>
        </div>
        <div style="padding:18px 22px;">
          <div style="background:${passedAll ? '#ecfdf5' : '#fffbeb'};border:1px solid ${passedAll ? '#6ee7b7' : '#fcd34d'};border-radius:10px;padding:12px 14px;margin-bottom:16px;">
            <strong style="color:${passedAll ? '#065f46' : '#92400e'};font-size:14px;">
              🛡️ 10-Round Main CEO Audit Score: ${escHtml(totalScore)}/100 — ${verdict}
            </strong>
            <div style="font-size:12px;color:#475569;margin-top:3px;">From ${escHtml(cfg.from)} → ${escHtml(to)}</div>
          </div>
          ${rounds.length ? `
            <h2 style="font-size:14px;color:#0f172a;margin:0 0 8px;">Audit Breakdown (10/10 Checks)</h2>
            <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:18px;border:1px solid #e2e8f0;">
              ${auditRowsHtml}
            </table>
          ` : ''}
          <h2 style="font-size:14px;color:#0f172a;margin:14px 0 8px;">Final Deliverable</h2>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;">
            ${simpleMdToHtml(task.output)}
          </div>
          <div style="margin-top:16px;font-size:11px;color:#64748b;text-align:center;">
            Sent automatically by MUHIB CREATIONS™ AI Office • <a href="https://muhib-ai-office.vercel.app" style="color:#0284c7;">Open Live Office</a>
          </div>
        </div>
      </div>`;

    const result = await sendSmtpEmail({ to, subject, textBody, htmlBody });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message || 'Email delivery failed',
      needsSmtp: Boolean(err.needsSmtp)
    });
  }
};
