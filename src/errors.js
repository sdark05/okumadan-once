// Tüm hatalar aynı biçimde döner: { error: { code, message, details? } }
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, 'VALIDATION_ERROR', message, details);
export const notFound = (message = 'Kayıt bulunamadı.') => new HttpError(404, 'NOT_FOUND', message);

export function apiNotFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Böyle bir uç nokta yok: ${req.method} ${req.path}` } });
}

export function errorHandler(logger) {
  // Express hata ara katmanı dört parametre ister.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'İstek gövdesi geçerli bir JSON değil.' } });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'İstek gövdesi çok büyük.' } });
    }
    if (err instanceof HttpError) {
      const body = { code: err.code, message: err.message };
      if (err.details) body.details = err.details;
      return res.status(err.status).json({ error: body });
    }
    logger.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Beklenmeyen bir hata oluştu.' } });
  };
}
