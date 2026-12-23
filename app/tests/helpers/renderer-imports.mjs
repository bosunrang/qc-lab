import { registerHooks } from 'node:module';

// Khi kiểm thử trực tiếp tệp TypeScript, tra đuôi .ts như Vite trong renderer.
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('.ts') && /^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    }
  }
  return next(specifier, context);
} });
