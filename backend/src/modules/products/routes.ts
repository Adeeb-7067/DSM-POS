import { Router } from 'express';
import { asyncHandler, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { idParamsSchema } from '../organization/schema';
import * as controller from './controller';
import { createProductSchema, namedSchema, pricePatchSchema, productListQuery, updateProductSchema, variantSchema } from './schema';

export const productRoutes = Router();
productRoutes.use(requireAuth);
productRoutes.get('/categories', requirePermission(P.productView), asyncHandler(controller.categories));
productRoutes.post('/categories', requirePermission(P.productManage), validate({ body: namedSchema }), asyncHandler(controller.createCategory));
productRoutes.get('/brands', requirePermission(P.productView), asyncHandler(controller.brands));
productRoutes.post('/brands', requirePermission(P.productManage), validate({ body: namedSchema }), asyncHandler(controller.createBrand));
productRoutes.get('/', requirePermission(P.productView), validate({ query: productListQuery }), asyncHandler(controller.list));
productRoutes.post('/', requirePermission(P.productManage), validate({ body: createProductSchema }), asyncHandler(controller.create));
productRoutes.get('/:id', requirePermission(P.productView), validate({ params: idParamsSchema }), asyncHandler(controller.get));
productRoutes.patch(
  '/:id',
  requirePermission(P.productManage),
  validate({ params: idParamsSchema, body: updateProductSchema }),
  asyncHandler(controller.update),
);
productRoutes.post(
  '/:id/variants',
  requirePermission(P.productManage),
  validate({ params: idParamsSchema, body: variantSchema }),
  asyncHandler(controller.addVariant),
);
productRoutes.patch(
  '/stock-items/:id/price',
  requirePermission(P.productManage),
  validate({ params: idParamsSchema, body: pricePatchSchema }),
  asyncHandler(controller.updatePrice),
);
