import { describe, test, expect, beforeEach } from '@jest/globals';
import jwt from 'jsonwebtoken';
import authMiddleware from './auth.js';

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('authMiddleware', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-key';
  });

  test('returns 401 when neither cookie nor Authorization header is present', () => {
    const req = { cookies: {}, header: () => undefined };
    const res = makeRes();
    let nextCalled = false;

    authMiddleware(req, res, () => { nextCalled = true; });

    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'No token provided, authorization denied' });
  });

  test('authenticates valid JWT from HttpOnly cookie', () => {
    const token = jwt.sign({ id: 'user123', role: 'user' }, process.env.JWT_SECRET);
    const req = { cookies: { token }, header: () => undefined };
    const res = makeRes();
    let nextCalled = false;

    authMiddleware(req, res, () => { nextCalled = true; });

    expect(nextCalled).toBe(true);
    expect(req.user.id).toBe('user123');
    expect(req.user.role).toBe('user');
  });

  test('authenticates valid JWT from Bearer Authorization header fallback', () => {
    const token = jwt.sign({ id: 'user456', role: 'admin' }, process.env.JWT_SECRET);
    const req = {
      cookies: {},
      header: (name) => (name === 'Authorization' ? `Bearer ${token}` : undefined),
    };
    const res = makeRes();
    let nextCalled = false;

    authMiddleware(req, res, () => { nextCalled = true; });

    expect(nextCalled).toBe(true);
    expect(req.user.id).toBe('user456');
    expect(req.user.role).toBe('admin');
  });

  test('returns 401 when JWT signature is invalid or expired', () => {
    const badToken = jwt.sign({ id: 'user789' }, 'wrong-secret');
    const req = { cookies: { token: badToken }, header: () => undefined };
    const res = makeRes();
    let nextCalled = false;

    authMiddleware(req, res, () => { nextCalled = true; });

    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Token is invalid or expired' });
  });
});
