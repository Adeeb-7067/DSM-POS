import type { CookieOptions, Request, Response } from 'express';
import { config } from '../../config';
import { REFRESH_TOKEN_MS } from '../../core/auth';
import { requireActor } from '../../core/http';
import * as auth from './authService';
import * as users from './service';

export const REFRESH_COOKIE = 'dsm_refresh';

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TOKEN_MS,
  };
}

function meta(req: Request) {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null };
}

function sendAuth(res: Response, result: auth.AuthResult, status = 200): void {
  res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions());
  res.status(status).json({ accessToken: result.accessToken, expiresIn: result.expiresIn, user: result.user });
}

export async function login(req: Request, res: Response): Promise<void> {
  sendAuth(res, await auth.login(req.body, meta(req)));
}

export async function pinLogin(req: Request, res: Response): Promise<void> {
  sendAuth(res, await auth.loginWithPin(req.body, meta(req)));
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  sendAuth(res, await auth.refresh(raw, meta(req)));
}

export async function logout(req: Request, res: Response): Promise<void> {
  const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  await auth.logout(raw, meta(req));
  res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  res.json({ ok: true });
}

export async function me(req: Request, res: Response): Promise<void> {
  const actor = requireActor(req);
  const user = await users.getUser(actor, actor.id);
  res.json(user);
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const result = await auth.changePassword(requireActor(req), req.body, meta(req));
  res.json(result);
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const result = await users.listUsers(requireActor(req), {
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    limit: Number(req.query.limit ?? 50),
  });
  res.json(result);
}

export async function getUser(req: Request, res: Response): Promise<void> {
  res.json(await users.getUser(requireActor(req), String(req.params.id)));
}

export async function createUser(req: Request, res: Response): Promise<void> {
  const user = await users.createUser(requireActor(req), req.body, { ip: req.ip ?? null });
  res.status(201).json(user);
}

export async function updateUser(req: Request, res: Response): Promise<void> {
  const result = await users.updateUser(requireActor(req), String(req.params.id), req.body, { ip: req.ip ?? null });
  res.json(result);
}

export async function listRoles(req: Request, res: Response): Promise<void> {
  res.json(await users.listRoles(requireActor(req)));
}

export async function updateRole(req: Request, res: Response): Promise<void> {
  const role = await users.updateRole(requireActor(req), String(req.params.id), req.body, { ip: req.ip ?? null });
  res.json(role);
}
