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
