import { TrackedItemNotFoundError } from '../../domain/errors.js';

interface SeasonPreferenceWriter {
  setSeasonIgnored(userId: string, id: string, season: number, ignored: boolean): Promise<boolean>;
}

export class SetSeasonIgnoredUseCase {
  constructor(private readonly writer: SeasonPreferenceWriter) {}

  async execute(userId: string, id: string, season: number, ignored: boolean): Promise<void> {
    if (!(await this.writer.setSeasonIgnored(userId, id, season, ignored))) {
      throw new TrackedItemNotFoundError();
    }
  }
}
