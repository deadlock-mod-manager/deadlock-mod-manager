import { statSync } from "node:fs";
import { createExtractorFromFile, UnrarError } from "node-unrar-js";
import {
  matchesExtensions,
  toSafeRelativePath,
  toSafeTargetPath,
} from "../../lib/archive-paths";
import { ExtractionBudgetMeter, serveExtraction } from "./extraction-budget";

const describeError = (error: Error): string => {
  if (error instanceof UnrarError) {
    return error.file ? `${error.reason} (${error.file})` : error.reason;
  }
  return error.message;
};

serveExtraction(async ({ archivePath, targetDir, fileExtensions, budget }) => {
  const declared = new ExtractionBudgetMeter(budget);
  const written = new ExtractionBudgetMeter(budget);
  const extractor = await createExtractorFromFile({
    filepath: archivePath,
    targetPath: targetDir,
    filenameTransform: toSafeRelativePath,
  });
  const { files } = extractor.extract({
    files: (header) => {
      if (
        header.flags.directory ||
        !matchesExtensions(header.name, fileExtensions)
      ) {
        return false;
      }
      declared.addFile();
      declared.addBytes(header.unpSize);
      return true;
    },
  });

  // A header can declare less than the file unpacks to, so the written sizes are checked too
  for (const { fileHeader } of files) {
    written.addBytes(
      statSync(toSafeTargetPath(targetDir, fileHeader.name)).size,
    );
  }
  return { ok: true, result: { errors: [] } };
}, describeError);
