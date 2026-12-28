export type RunInQueue = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * Runs tasks one at a time, in the order they were asked for. A failed task is reported to its
 * caller and does not stop the next ones. A task that waits for another one of its own queue
 * waits forever.
 */
export function createSerialQueue(): RunInQueue {
  let lastTask: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = lastTask.then(task);
    lastTask = result.catch(() => {});
    return result;
  };
}
