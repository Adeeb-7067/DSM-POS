import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { config } from './config';
import { errorHandler, notFound } from './core/http';
import { identifierRoutes } from './modules/identifiers/routes';
import { inventoryRoutes } from './modules/inventory/routes';
import { branchRoutes, locationRoutes } from './modules/organization/routes';
import { posBillRoutes, salesRoutes } from './modules/pos/billRoutes';
import { customerRoutes } from './modules/customers/routes';
import { productRoutes } from './modules/products/routes';
import { reportRoutes } from './modules/reports/routes';
import { authRoutes, roleRoutes, userRoutes } from './modules/users/routes';
import { operationRoutes } from './modules/operations/routes';
import { deskRoutes } from './modules/desk/routes';
import { companyRoutes, mediaRoutes, sendMediaFile } from './modules/media/routes';
import { asyncHandler } from './core/http';

export const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: '6mb' }));
app.use(cookieParser());

app.get('/api/v1/health', (_req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    ok: dbUp,
    database: dbUp ? 'up' : 'down',
  });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/branches', branchRoutes);
app.use('/api/v1/locations', locationRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/roles', roleRoutes);
app.use('/api/v1/products', productRoutes);
app.use('/api/v1/identifiers', identifierRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/pos', posBillRoutes);
app.use('/api/v1/sales', salesRoutes);
app.use('/api/v1/customers', customerRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/ops', operationRoutes);
app.use('/api/v1/desk', deskRoutes);
app.get('/api/v1/media/:id/file', asyncHandler(async (req, res) => {
  await sendMediaFile(String(req.params.id), res);
}));
app.use('/api/v1/media', mediaRoutes);
app.use('/api/v1/company', companyRoutes);

app.use(notFound);
app.use(errorHandler);
