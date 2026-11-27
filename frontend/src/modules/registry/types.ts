import type { ComponentType } from "react";
import type { Attachment } from "../../api/generated/types";
import type { NavItem } from "../../core/nav";

/** A routed page of a module, mounted under `/modules/<moduleKey>/` (ADR-0026 decision 1). */
export interface ModuleRoute {
  /** Relative to `/modules/<moduleKey>/`: never absolute, never containing `..`. */
  path: string;
  lazyComponent: () => Promise<{ default: ComponentType }>;
}

/** A control a module adds to an attachment (for example "Open in viewer"). */
export interface AttachmentAction {
  label: string;
  appliesTo: (attachment: Attachment) => boolean;
  /** An in-app route, never an API URL. */
  to: (attachment: Attachment, ctx: { entryId: string }) => string;
}

export interface FrontendModule {
  /** Equals the backend manifest key. */
  moduleKey: string;
  routes: ModuleRoute[];
  attachmentActions?: AttachmentAction[];
  /** Optional global navigation entry; the DICOM viewer has none. */
  navItem?: NavItem;
}

export interface ModuleRegistry {
  /** A duplicate `moduleKey` throws. */
  register(module: FrontendModule): void;
  list(): readonly FrontendModule[];
}
