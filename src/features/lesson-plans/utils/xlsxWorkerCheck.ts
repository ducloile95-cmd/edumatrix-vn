import { unzipSync } from "fflate";

/**
 * true = read-excel-file (fflate unzip async) se tao blob: Worker cho file nay, ma CSP chan -> doc that bai.
 * Dieu kien sao tu fflate 0.8.3 unzip(): deflate, >= 512KB sau giai nen, ty le nen <= 0.8. Chi doc muc luc zip, khong giai nen.
 */
export function needsUnzipWorker(bytes: Uint8Array): boolean {
  let needsWorker = false;
  try {
    unzipSync(bytes, {
      filter: (file) => {
        if (file.compression === 8 && file.originalSize >= 524288 && file.size <= 0.8 * file.originalSize) needsWorker = true;
        return false;
      },
    });
  } catch {
    return false;
  }
  return needsWorker;
}
