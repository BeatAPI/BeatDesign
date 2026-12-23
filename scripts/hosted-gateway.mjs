// Password gateway for hosting BeatDesign behind an HTTPS reverse proxy.
// The app itself stays on loopback and keeps its own Host/Origin/CSRF checks.
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Already-set variables win over the file.
if (existsSync('.env')) process.loadEnvFile('.env');
// Keep projects outside the checkout so a redeploy cannot touch them.
process.env.BEATDESIGN_DATA_DIR ||= join(homedir(), 'beatdesign-data');

const { GATEWAY_HOST, GATEWAY_USER, GATEWAY_PASSWORD, PORT } = process.env;
if (!GATEWAY_HOST || !GATEWAY_USER || !PORT || (GATEWAY_PASSWORD ?? '').length < 16) {
  throw new Error('Set PORT, GATEWAY_HOST, GATEWAY_USER and GATEWAY_PASSWORD (16+ characters).');
}
const appPort = process.env.GATEWAY_APP_PORT || '3920';
const upstream = `127.0.0.1:${appPort}`;
const digest = (value) => createHash('sha256').update(value).digest();
const expected = digest(
  `Basic ${Buffer.from(`${GATEWAY_USER}:${GATEWAY_PASSWORD}`).toString('base64')}`
);

process.env.NITRO_PORT = appPort;
await import('./start-local.mjs');

const gateway = http
  .createServer((req, res) => {
    const deny = (status, headers = {}) => {
      res.writeHead(status, { 'content-type': 'text/plain', ...headers });
      res.end(http.STATUS_CODES[status]);
    };
    // Checking the public host here preserves the DNS-rebinding protection.
    if (req.headers.host?.toLowerCase() !== GATEWAY_HOST.toLowerCase()) return deny(421);
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) {
      return deny(401, { 'www-authenticate': 'Basic realm="MarTech MY", charset="UTF-8"' });
    }

    const headers = { ...req.headers, host: upstream };
    for (const name of Object.keys(headers)) {
      if (name === 'authorization' || name === 'forwarded' || /^x-forwarded-(host|proto|port)$/.test(name)) {
        delete headers[name];
      }
    }
    // Only our own origin is translated; foreign origins still reach the app's check and fail.
    if (headers.origin === `https://${GATEWAY_HOST}`) headers.origin = `http://${upstream}`;

    const proxied = http.request(
      { host: '127.0.0.1', port: appPort, method: req.method, path: req.url, headers },
      (reply) => {
        const location = reply.headers.location;
        if (location?.startsWith(`http://${upstream}`)) {
          reply.headers.location = location.slice(`http://${upstream}`.length) || '/';
        }
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
        reply.on('error', () => res.destroy());
      }
    );
    proxied.on('error', () => (res.headersSent ? res.destroy() : deny(502)));
    res.on('close', () => proxied.destroy());
    req.pipe(proxied);
  })
  .on('error', (error) => {
    console.error(error);
    process.exit(1);
  })
  .listen(Number(PORT), '127.0.0.1');

// Nitro closes only its own listener; release ours too so a restart can rebind the port.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    gateway.close();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
