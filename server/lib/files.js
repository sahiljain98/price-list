import fs from 'node:fs';

/** Write a file atomically (temp file + rename) so readers never see half a file. */
async function writeAtomic(filePath, contents) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tmp, contents);
  await fs.promises.rename(tmp, filePath);
}

/** Runs async tasks one at a time, so two saves never interleave on the same file. */
function createQueue() {
  let tail = Promise.resolve();
  return fn => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
}

export { writeAtomic, createQueue };
