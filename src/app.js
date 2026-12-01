import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createRepo } from './repo.js';
import { loadUser } from './auth.js';
import { apiNotFound, errorHandler } from './errors.js';
import { cors, originCheck, securityHeaders } from './middleware/http.js';
import { createLogger, requestLogger } from './middleware/logger.js';
import { authRouter } from './routes/auth.js';
import { booksRouter } from './routes/books.js';
import { reviewsRouter } from './routes/reviews.js';
import { adminRouter } from './routes/admin.js';
import { shelfRouter } from './routes/shelf.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp({ db, config }) {
  const app = express();
  const logger = createLogger(config.logLevel);
  const repo = createRepo(db);
  const startedAt = Date.now();

  app.disable('x-powered-by');
  if (config.trustProxy) {
    const tp = config.trustProxy;
    app.set('trust proxy', tp === 'true' ? true : /^\d+$/.test(tp) ? Number(tp) : tp);
  }

  app.use(requestLogger(logger));
  app.use(securityHeaders({ indexFile: path.join(publicDir, 'index.html') }));

  const api = express.Router();
  api.use(cors(config.corsOrigins));
  api.use(originCheck(config.corsOrigins));
  // Misafir rafını hesaba taşırken 500 kitaba kadar liste gelebilir
  api.use('/shelf/import', express.json({ limit: '64kb' }));
  api.use(express.json({ limit: '10kb' }));
  api.use(loadUser(repo));
  api.get('/health', (req, res) => res.json({ ok: true, uptime: Math.round((Date.now() - startedAt) / 1000), bookApproval: config.bookApproval }));
  api.use('/auth', authRouter({ repo, config }));
  api.use(booksRouter({ repo, config }));
  api.use(reviewsRouter({ repo, config }));
  api.use(shelfRouter({ repo, config }));
  api.use('/admin', adminRouter({ repo, config }));
  api.use(apiNotFound);

  app.use('/api', api);
  app.use(express.static(publicDir, { extensions: ['html'], maxAge: '1h' }));
  app.use(errorHandler(logger));

  // Süresi dolan oturumları saatte bir temizle
  const purge = setInterval(() => repo.purgeSessions().catch((err) => logger.error?.('Oturum temizliği başarısız', err)), 60 * 60 * 1000);
  purge.unref();
  return app;
}
