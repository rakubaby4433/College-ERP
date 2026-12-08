const config = require('./config');
const { createApp } = require('./app');

// Bound to 127.0.0.1 only: the API is reachable from this computer, not the network.
// For a future LAN deployment, change the host and add TLS.
function start(port = config.port) {
  return new Promise((resolve, reject) => {
    const server = createApp().listen(port, '127.0.0.1', () => resolve(server));
    server.on('error', reject);
  });
}

if (require.main === module) {
  start().then((s) => console.log(`College ERP backend: http://127.0.0.1:${s.address().port}`)).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { start };
