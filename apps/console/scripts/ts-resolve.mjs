// Lets Node run the Worker's TypeScript directly (type stripping) by adding
// ".ts" to relative imports that have no extension. Used by dev-local.mjs.
export async function resolve(specifier, context, next) {
  if (/^\.{1,2}\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
    try {
      return await next(`${specifier}.ts`, context);
    } catch {
      /* fall through */
    }
  }
  return next(specifier, context);
}
