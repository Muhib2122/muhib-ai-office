// Zero-dependency Gmail SMTP-over-TLS client (smtp.gmail.com:465)
// Uses Vercel environment variables:
//   SMTP_USER    (e.g. aiub58muhib@gmail.com)
//   SMTP_PASS    (16-char Google App Password — spaces auto-stripped)
//   NOTIFY_FROM  (optional, defaults to SMTP_USER || aiub58muhib@gmail.com)
//   NOTIFY_TO    (optional, defaults to aiub58muhib@gmail.com)
// Never logs or returns SMTP_PASS.

const tls = require('tls');

function sanitizeHeader(val) {
  return String(val || '').replace(/[\r\n\0]+/g, ' ').trim();
}

function isValidEmail(addr) {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(addr || '').trim());
}

function encodeSubjectUTF8(subject) {
  const clean = sanitizeHeader(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function dotStuff(text) {
  return String(text || '')
    .replace(/\r?\n/g, '\r\n')
    .replace(/^\./gm, '..');
}

function wrapBase64(str) {
  const b64 = Buffer.from(String(str || ''), 'utf8').toString('base64');
  return b64.replace(/(.{76})/g, '$1\r\n');
}

function buildMimeMessage({ from, to, subject, textBody, htmlBody }) {
  const boundary = `muhib_boundary_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const headers = [
    `From: "MUHIB CREATIONS AI Office" <${sanitizeHeader(from)}>`,
    `To: <${sanitizeHeader(to)}>`,
    `Subject: ${encodeSubjectUTF8(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrapBase64(textBody),
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    wrapBase64(htmlBody),
    ``,
    `--${boundary}--`,
    ``
  ];
  return dotStuff(headers.join('\r\n'));
}

function getSmtpConfig() {
  const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const user = sanitizeHeader(process.env.SMTP_USER || '');
  const pass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const from = sanitizeHeader(process.env.NOTIFY_FROM || user || 'aiub58muhib@gmail.com');
  const to = sanitizeHeader(process.env.NOTIFY_TO || 'aiub58muhib@gmail.com');
  return {
    configured: Boolean(user && pass && isValidEmail(user) && isValidEmail(to)),
    host,
    port,
    user,
    pass,
    from,
    to
  };
}

function sendSmtpEmail({ to, subject, textBody, htmlBody }) {
  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    const err = new Error(
      'Gmail SMTP not configured yet. Add SMTP_USER (aiub58muhib@gmail.com) and SMTP_PASS (16-char Google App Password) in Vercel Environment Variables and redeploy.'
    );
    err.status = 400;
    err.needsSmtp = true;
    throw err;
  }

  const recipient = sanitizeHeader(to || cfg.to);
  if (!isValidEmail(recipient)) {
    const err = new Error('Invalid recipient email address.');
    err.status = 400;
    throw err;
  }

  const mimePayload = buildMimeMessage({
    from: cfg.from,
    to: recipient,
    subject,
    textBody,
    htmlBody
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = '';
    const queue = [];

    const finish = (err, res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.end(); socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(res);
    };

    const socket = tls.connect(
      { host: cfg.host, port: cfg.port, servername: cfg.host },
      () => {}
    );

    const timer = setTimeout(() => {
      const err = new Error('SMTP connection timed out after 20s.');
      err.status = 504;
      finish(err);
    }, 20000);

    const sendLine = (line) => {
      socket.write(`${line}\r\n`);
    };

    let stage = 'greeting';

    const handleReply = (code, fullText) => {
      if (code >= 400) {
        let msg = `SMTP error ${code}: ${fullText.slice(0, 180)}`;
        if (code === 535) {
          msg = 'Gmail authentication failed (535). Make sure SMTP_PASS is a 16-character Google App Password (not your normal Gmail password) and 2-Step Verification is ON for aiub58muhib@gmail.com.';
        }
        const err = new Error(msg);
        err.status = code === 535 ? 401 : 502;
        err.needsSmtp = code === 535;
        return finish(err);
      }

      if (stage === 'greeting' && code === 220) {
        stage = 'ehlo';
        sendLine('EHLO muhib-ai-office.vercel.app');
      } else if (stage === 'ehlo' && code === 250) {
        stage = 'auth_start';
        sendLine('AUTH LOGIN');
      } else if (stage === 'auth_start' && code === 334) {
        stage = 'auth_user';
        sendLine(Buffer.from(cfg.user, 'utf8').toString('base64'));
      } else if (stage === 'auth_user' && code === 334) {
        stage = 'auth_pass';
        sendLine(Buffer.from(cfg.pass, 'utf8').toString('base64'));
      } else if (stage === 'auth_pass' && code === 235) {
        stage = 'mail_from';
        sendLine(`MAIL FROM:<${cfg.from}>`);
      } else if (stage === 'mail_from' && code === 250) {
        stage = 'rcpt_to';
        sendLine(`RCPT TO:<${recipient}>`);
      } else if (stage === 'rcpt_to' && (code === 250 || code === 251)) {
        stage = 'data_cmd';
        sendLine('DATA');
      } else if (stage === 'data_cmd' && code === 354) {
        stage = 'data_body';
        socket.write(`${mimePayload}\r\n.\r\n`);
      } else if (stage === 'data_body' && code === 250) {
        stage = 'quit';
        sendLine('QUIT');
        finish(null, { sent: true, from: cfg.from, to: recipient, serverReply: fullText.trim() });
      }
    };

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        queue.push(line);
        // SMTP final line of a multi-line reply has a space after the 3-digit code
        const match = line.match(/^(\d{3})([ -])/);
        if (match && match[2] === ' ') {
          const code = Number(match[1]);
          const fullText = queue.join(' ');
          queue.length = 0;
          handleReply(code, fullText);
        }
      }
    });

    socket.on('error', (err) => {
      err.status = 502;
      finish(err);
    });

    socket.on('close', () => {
      if (!settled) {
        const err = new Error('SMTP connection closed unexpectedly.');
        err.status = 502;
        finish(err);
      }
    });
  });
}

module.exports = {
  getSmtpConfig,
  sendSmtpEmail,
  sanitizeHeader,
  isValidEmail
};
