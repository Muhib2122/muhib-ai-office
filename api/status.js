const { getProviderStatus, setCors } = require('../lib/ai');

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const status = getProviderStatus(req);
  const aiReady = Boolean(
    status.serverGemini || status.serverOpenai || status.serverAnthropic ||
    status.serverGateway || status.vercelOidc ||
    status.clientGemini || status.clientOpenai || status.clientAnthropic || status.clientGateway
  );
  return res.status(200).json({
    ready: aiReady,
    emailReady: Boolean(status.emailConfigured),
    emailFrom: status.emailFrom,
    emailTo: status.emailTo,
    status
  });
};
