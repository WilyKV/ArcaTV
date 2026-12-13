import { describe, expect, it, jest } from '@jest/globals';

import { GetTodayActivityUseCase, type TodayActivity } from './get-today-activity.use-case.js';

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-other';
const SINCE = new Date('2026-07-15T00:00:00.000Z');

function createDeps() {
  const activityReader = {
    readTodayActivity: jest.fn(
      (_userId: string, _since: Date): Promise<TodayActivity> =>
        Promise.resolve({ episodesToday: 3, minutesToday: 132 }),
    ),
  };
  return { activityReader };
}

describe('GetTodayActivityUseCase', () => {
  it('delegates to the reader port with the caller userId and since instant', async () => {
    const deps = createDeps();
    const useCase = new GetTodayActivityUseCase(deps);

    await useCase.execute({ userId: USER_ID, since: SINCE });

    expect(deps.activityReader.readTodayActivity).toHaveBeenCalledWith(USER_ID, SINCE);
    expect(deps.activityReader.readTodayActivity).toHaveBeenCalledTimes(1);
  });

  it('passes the port result straight through', async () => {
    const deps = createDeps();
    deps.activityReader.readTodayActivity.mockResolvedValue({ episodesToday: 5, minutesToday: 220 });
    const useCase = new GetTodayActivityUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, since: SINCE });

    expect(result).toEqual({ episodesToday: 5, minutesToday: 220 });
  });

  it('returns all-zero activity for a day with nothing watched', async () => {
    const deps = createDeps();
    deps.activityReader.readTodayActivity.mockResolvedValue({ episodesToday: 0, minutesToday: 0 });
    const useCase = new GetTodayActivityUseCase(deps);

    const result = await useCase.execute({ userId: USER_ID, since: SINCE });

    expect(result).toEqual({ episodesToday: 0, minutesToday: 0 });
  });

  it('reads userId only from its own input (isolation, ADR-0009)', async () => {
    const deps = createDeps();
    const useCase = new GetTodayActivityUseCase(deps);

    await useCase.execute({ userId: OTHER_USER_ID, since: SINCE });

    expect(deps.activityReader.readTodayActivity).toHaveBeenCalledWith(OTHER_USER_ID, SINCE);
    expect(deps.activityReader.readTodayActivity).not.toHaveBeenCalledWith(USER_ID, SINCE);
  });
});
