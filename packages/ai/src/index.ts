/**
 * @framewright/ai
 *
 * AI model registry, download/cache manager and inference workers.
 * Models download on first use, cached in OPFS, deletable in Settings.
 * Media never leaves the device (R4, G3).
 */

export {
  downloadModel,
  type ModelDownloadConfig,
  type ModelDownloadProgress,
  type ModelDownloadResult,
} from "./model-download.js";

export {
  type ModelCacheEntry,
  listCachedModels,
  deleteModel,
  getCacheUsage,
} from "./model-cache.js";
