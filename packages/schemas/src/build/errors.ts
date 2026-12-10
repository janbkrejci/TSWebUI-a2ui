/** An invalid component list or schema found while building the catalog artifacts. */
export class CatalogBuildError extends Error {
  override readonly name = "CatalogBuildError"
}
