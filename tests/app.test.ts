import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app';

describe('API foundation', () => {
  it('reports service health without a database connection', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
  });

  it('requires authentication for the current profile', async () => {
    const response = await request(app).get('/api/v1/users/me');
    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe('Authentication required');
  });

  it('validates registration payloads', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({ name: 'A', email: 'not-an-email', password: 'short' });
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.message).toBe('Validation failed');
  });

  it('rejects unknown routes with a structured error', async () => {
    const response = await request(app).get('/missing-route');
    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
  });
});
