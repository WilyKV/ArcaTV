import type { CatalogTargetLocatorPort } from '../../catalog/application/ports/catalog-target-locator.port.js';
import type { EpisodeLocatorPort } from '../application/ports/episode-locator.port.js';

/**
 * Anti-Corruption Layer adapter over `CatalogTargetLocatorPort`. This is the
 * ONLY file in the `import` module allowed to import a type from
 * `catalog/application/ports/catalog-target-locator.port.ts` — every other
 * `import`-module file must depend on `EpisodeLocatorPort` alone.
 */
export class CatalogEpisodeLocatorAdapter implements EpisodeLocatorPort {
  constructor(private readonly catalogTargetLocator: CatalogTargetLocatorPort) {}

  async findEpisodeId(showTmdbId: number, seasonNumber: number, episodeNumber: number): Promise<string | null> {
    const found = await this.catalogTargetLocator.findEpisodeByShowTmdbSeasonEpisode(
      showTmdbId,
      seasonNumber,
      episodeNumber,
    );
    return found?.id ?? null;
  }
}
