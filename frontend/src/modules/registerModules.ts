import { dicomViewerModule } from "./dicom-viewer/descriptor";
import { moduleRegistry } from "./registry";
import type { ModuleRegistryContract } from "./registry";

/**
 * The one place that imports module descriptors and registers them (ADR-0026 decision 2). Adding a
 * module is a new folder plus one `registry.register(...)` line here.
 */
export function registerModules(registry: ModuleRegistryContract = moduleRegistry): void {
  registry.register(dicomViewerModule);
}
