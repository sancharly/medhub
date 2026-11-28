/** The object's transfer syntax is not in the client allow-list, or it declares none (ADR-0025 decision 4). */
export class UnsupportedTransferSyntaxError extends Error {
  constructor(readonly uid: string | null) {
    super(`Transfer syntax ${uid ?? "(not declared)"} is not supported`);
    this.name = "UnsupportedTransferSyntaxError";
  }
}

/** The loader could not parse or decode the object; no image is shown (RISK-003). */
export class DecodeError extends Error {
  constructor(readonly cause?: unknown) {
    super("The image could not be decoded");
    this.name = "DecodeError";
  }
}

/** The browser offers no WebGL context for the viewport (SR-019). */
export class NoWebGlError extends Error {
  constructor() {
    super("No WebGL context is available");
    this.name = "NoWebGlError";
  }
}

/** The opened attachment is not one of the attachments of the entry in the URL (SR-017 AC 12, RISK-002). */
export class StudyNotInEntryError extends Error {
  constructor() {
    super("The attachment is not in this clinical entry");
    this.name = "StudyNotInEntryError";
  }
}

/** The data set of the displayed object cannot be read for its identity, so no image is shown (SR-017 AC 12). */
export class IdentityUnreadableError extends Error {
  constructor() {
    super("The identity of the object could not be read");
    this.name = "IdentityUnreadableError";
  }
}

/**
 * The slices of the series cannot be shown in an order the viewer can state, or one of them cannot
 * be assigned to a series: no image is shown rather than a guessed order (ADR-0025 decision 5).
 */
export class SeriesRefusedError extends Error {
  constructor(readonly reason: string) {
    super(`The series cannot be shown: ${reason}`);
    this.name = "SeriesRefusedError";
  }
}
