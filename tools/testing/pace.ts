/** What a speed test may take, times this. A hosted build machine has two slow cores, and other tests run beside this one. */
export const SLOW = process.env.CI ? 4 : 1;

/** A test that computes for long must stop now and then: a worker that says nothing for a minute counts as lost. */
export const breathe = () => new Promise((done) => setImmediate(done));
