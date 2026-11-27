import type { FrontendModule, ModuleRegistry as ModuleRegistryContract } from "./types";

/** The backend manifest-key pattern (`backend/app/core/module_key.py`): the key goes into URLs. */
const MODULE_KEY = /^[a-z][a-z0-9_-]{0,63}$/;

function assertRelativePath(moduleKey: string, path: string) {
  if (path.startsWith("/") || path.split("/").includes("..")) {
    throw new Error(
      `Module "${moduleKey}": route path "${path}" must be relative and without ".."`
    );
  }
}

/** The registry of frontend modules (SR-016 AC 1, ADR-0026). Registration never loads module code. */
export class ModuleRegistry implements ModuleRegistryContract {
  private readonly modules: FrontendModule[] = [];

  register(module: FrontendModule): void {
    if (!MODULE_KEY.test(module.moduleKey)) {
      throw new Error(`Module key "${module.moduleKey}" is not a valid module key`);
    }
    if (this.modules.some((m) => m.moduleKey === module.moduleKey)) {
      throw new Error(`Module "${module.moduleKey}" is already registered`);
    }
    module.routes.forEach((route) => assertRelativePath(module.moduleKey, route.path));
    this.modules.push(module);
  }

  list(): readonly FrontendModule[] {
    return Object.freeze([...this.modules]);
  }
}

/** The application's registry; `registerModules` fills it before the first render. */
export const moduleRegistry = new ModuleRegistry();
