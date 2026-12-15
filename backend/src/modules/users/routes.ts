import { Router } from 'express';
import { asyncHandler, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { assertLoginRate } from '../../middleware/rateLimit';
import { idParamsSchema, pageQuerySchema } from '../organization/schema';
import * as controller from './controller';
import { changePasswordSchema, createUserSchema, loginBodySchema, pinLoginSchema, updateRoleSchema, updateUserSchema } from './schema';

export const authRoutes = Router();

authRoutes.post(
  '/login',
  validate({ body: loginBodySchema }),
  asyncHandler(async (req, res) => {
    assertLoginRate(req, req.body.emailOrPhone);
    await controller.login(req, res);
  }),
);

authRoutes.post(
  '/pin',
  validate({ body: pinLoginSchema }),
  asyncHandler(async (req, res) => {
    assertLoginRate(req, req.body.deviceId ?? req.body.registerId);
    await controller.pinLogin(req, res);
  }),
);

authRoutes.post('/refresh', asyncHandler(controller.refresh));
authRoutes.post('/logout', asyncHandler(controller.logout));
authRoutes.get('/me', requireAuth, asyncHandler(controller.me));
authRoutes.post(
  '/change-password',
  requireAuth,
  validate({ body: changePasswordSchema }),
  asyncHandler(controller.changePassword),
);

export const userRoutes = Router();
userRoutes.use(requireAuth);
userRoutes.get('/', requirePermission(P.userView), validate({ query: pageQuerySchema }), asyncHandler(controller.listUsers));
userRoutes.post('/', requirePermission(P.userManage), validate({ body: createUserSchema }), asyncHandler(controller.createUser));
userRoutes.get('/:id', requirePermission(P.userView), validate({ params: idParamsSchema }), asyncHandler(controller.getUser));
userRoutes.patch(
  '/:id',
  requirePermission(P.userManage),
  validate({ params: idParamsSchema, body: updateUserSchema }),
  asyncHandler(controller.updateUser),
);

export const roleRoutes = Router();
roleRoutes.use(requireAuth);
roleRoutes.get('/', requirePermission(P.roleView), asyncHandler(controller.listRoles));
roleRoutes.patch(
  '/:id',
  requirePermission(P.roleManage),
  validate({ params: idParamsSchema, body: updateRoleSchema }),
  asyncHandler(controller.updateRole),
);
