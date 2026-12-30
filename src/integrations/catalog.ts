import generated from "./catalog.json";
import {
  type CatalogApp,
  type IntegrationsCatalog,
  parseCatalog,
} from "./catalog-schema";

// The Integrace catalog of this release (decision F42): `catalog.json`,
// written by `scripts/integrations-catalog.ts` and checked when it loads.

/** The catalog of this release. */
export const integrationsCatalog: IntegrationsCatalog = parseCatalog(generated);

export function catalogApp(id: string): CatalogApp | undefined {
  return integrationsCatalog.apps.find((app) => app.id === id);
}
