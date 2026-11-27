import { Route } from "react-router-dom";
import { lazyRoute } from "../core/error/lazyRoute";
import { ModuleGate } from "./ModuleGate";
import { moduleRegistry } from "./registry";
import type { ModuleRegistryContract, ModuleRoute } from "./registry";

// One lazy component per route for the life of the app: `lazyRoute` must not be rebuilt on render.
const lazyComponents = new WeakMap<ModuleRoute, React.ComponentType>();

function lazyFor(route: ModuleRoute) {
  let component = lazyComponents.get(route);
  if (!component) {
    component = lazyRoute(route.lazyComponent);
    lazyComponents.set(route, component);
  }
  return component;
}

/**
 * The `<Route>` elements of every registered module route, to be placed inside `<Routes>` (React
 * Router reads its children, so this is a function and not a component). Each route is a lazy
 * chunk behind `ModuleGate` (ADR-0026 decisions 3 and 5).
 */
export function moduleRoutes(registry: ModuleRegistryContract = moduleRegistry) {
  return registry.list().flatMap((module) =>
    module.routes.map((route) => {
      const Page = lazyFor(route);
      const path = `/modules/${module.moduleKey}/${route.path}`.replace(/\/$/, "");
      return (
        <Route
          key={path}
          path={path}
          element={
            <ModuleGate moduleKey={module.moduleKey}>
              <Page />
            </ModuleGate>
          }
        />
      );
    })
  );
}
