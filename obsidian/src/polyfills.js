// One small runtime shim for older iOS WebViews. PDF.js creates promises with
// `Promise.withResolvers()` at module load time, so this has to run before the
// PDF module is evaluated.
if (typeof Promise.withResolvers !== "function") {
  Promise.withResolvers = function withResolvers() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}
