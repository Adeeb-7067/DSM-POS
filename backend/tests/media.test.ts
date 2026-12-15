import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { seedDb, tokenFor } from './helpers';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('images', () => {
  it('stores an uploaded image and serves it for reuse', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const created = await request(app)
      .post('/api/v1/media')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'dot.png', mime: 'image/png', data: png });
    expect(created.status).toBe(201);
    expect(created.body.url).toMatch(/^\/api\/v1\/media\/[a-f\d]{24}\/file$/);

    const file = await request(app).get(created.body.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/png/);
    expect(file.body.length).toBeGreaterThan(10);

    const products = await request(app).get('/api/v1/products').query({ limit: 1 }).set('Authorization', `Bearer ${token}`);
    const productId = products.body.items[0].id as string;
    const saved = await request(app)
      .patch(`/api/v1/products/${productId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ imageUrl: created.body.url });
    expect(saved.status).toBe(200);
    expect(saved.body.imageUrl).toBe(created.body.url);

    const blocked = await request(app).delete(`/api/v1/media/${created.body.id}`).set('Authorization', `Bearer ${token}`);
    expect(blocked.status).toBe(409);

    const rejected = await request(app)
      .post('/api/v1/media')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'note.txt', mime: 'text/plain', data: Buffer.from('not an image').toString('base64') });
    expect(rejected.status).toBe(400);
  });
});
