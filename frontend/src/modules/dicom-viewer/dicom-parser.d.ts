import type { DataSet } from "dicom-parser";

// `readPart10Header` is exported by dicom-parser 1.8.21 but missing from its type declarations.
declare module "dicom-parser" {
  export function readPart10Header(byteArray: Uint8Array): DataSet;
}
