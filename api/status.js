const { getProviderStatus, setCors } = require('../lib/ai');

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const status = getProviderStatus(req);
  const ready = Object.values(status).some(Boolean);
  return res.status(200).json({ ready, status });
};
