import { createServer } from 'node:http';
import { createFrameworkStatus } from '@rez-claims/contracts';

export function createApiServer() {
  return createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'GET' && request.url === '/healthz') {
      response.end(JSON.stringify({ status: 'ok' }));
    } else if (request.method === 'GET' && request.url === '/api/status') {
      response.end(JSON.stringify(createFrameworkStatus()));
    } else {
      response.writeHead(404);
      response.end(JSON.stringify({ error: { code: 'not_found' } }));
    }
  });
}
