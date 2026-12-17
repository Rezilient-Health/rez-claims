import { createServer } from 'node:http';
import { createFrameworkStatus, IntakeResponse, ReviewCommand } from '@rez-claims/contracts';
import type { createPreview } from './preview.js';

export function createApiServer(
  preview?: ReturnType<typeof createPreview>,
  intake?: { list(): Promise<IntakeResponse['receipts']> },
) {
  return createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status: number, data: unknown) => {
      response.writeHead(status);
      response.end(JSON.stringify(data));
    };
    try {
      if (request.method === 'GET' && request.url === '/healthz')
        return send(200, { status: 'ok' });
      if (request.method === 'GET' && request.url === '/api/status')
        return send(200, createFrameworkStatus());
      if (request.method === 'GET' && request.url === '/api/intake') {
        if (!intake) return send(503, { error: 'intake_unavailable' });
        try {
          return send(200, IntakeResponse.parse({ receipts: await intake.list() }));
        } catch {
          return send(503, { error: 'intake_unavailable' });
        }
      }
      if (preview && request.url === '/api/preview') {
        if (request.method === 'GET') return send(200, preview.list());
        if (request.method === 'POST') {
          if (
            request.headers['content-type'] !== 'application/json' ||
            request.headers['x-claims-preview'] !== '1'
          )
            return send(403, { error: 'preview_only' });
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 512) return send(413, { error: 'too_large' });
          }
          let input: unknown;
          try {
            input = JSON.parse(body);
          } catch {
            return send(400, { error: 'invalid_request' });
          }
          const command = ReviewCommand.safeParse(input);
          if (!command.success) return send(400, { error: 'invalid_request' });
          if (!preview.update(command.data)) return send(409, { error: 'invalid_transition' });
          return send(200, preview.list());
        }
      }
      send(404, { error: { code: 'not_found' } });
    } catch {
      send(500, { error: 'preview_unavailable' });
    }
  });
}
