// İstek günlüğü: yöntem, adres, durum kodu ve süre. LOG_LEVEL=silent ile kapanır.
export function createLogger(level = 'info') {
  const silent = level === 'silent';
  return {
    info: (...a) => !silent && console.log(...a),
    error: (...a) => !silent && console.error(...a),
  };
}

export function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      logger.info(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
    });
    next();
  };
}
