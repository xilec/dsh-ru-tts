/**
 * Model choices the configuration card offers for the per-model voice map.
 *
 * The catalog is owned by the Host's session controller; the card only flattens
 * it into the flat provider/model rows its searchable picker renders.
 * @module dsh-ru-tts/client/model-options
 */
/** One selectable model in the card's Add model picker. */
export interface ModelOption {
    /** Provider route that owns the model. */
    provider: string;
    /** Provider display name. */
    providerName: string;
    /** Model id the Host expects in a speak request. */
    id: string;
    /** Human-readable model name. */
    name: string;
}
/** Flattened model catalog plus the reason it could not be read, if any. */
export interface ModelCatalogView {
    /** Every routable model, in provider order. */
    models: ModelOption[];
    /** Catalog failure, or null when the list is complete. */
    error: string | null;
}
