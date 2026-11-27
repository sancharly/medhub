import type { FrontendModule } from "../registry";

const DICOM_CONTENT_TYPE = "application/dicom";

/**
 * The DICOM viewer module (ADR-0026). This file imports nothing from Cornerstone: the viewer page is
 * a lazy chunk, so the initial payload does not grow (SR-026 AC 7, ADR-0025 decision 7).
 */
export const dicomViewerModule: FrontendModule = {
  moduleKey: "dicom-viewer",
  routes: [
    {
      path: "entries/:entryId/studies/:attachmentId",
      lazyComponent: () => import("./ViewerPage"),
    },
  ],
  attachmentActions: [
    {
      label: "Open in viewer",
      appliesTo: (attachment) => attachment.contentType === DICOM_CONTENT_TYPE,
      to: (attachment, { entryId }) =>
        `/modules/dicom-viewer/entries/${encodeURIComponent(entryId)}/studies/${encodeURIComponent(attachment.id)}`,
    },
  ],
};
