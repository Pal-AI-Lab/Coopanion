/**
 * A child process's output on its way into its log, with Steam account ids left out: Steam's library prints the id of the
 * account it connects as (core/steam/), and people send the log along with a problem.
 */
const { Transform } = require('node:stream');

/** A 64-bit id of a person's account. */
const STEAM_ID = /(?<!\d)7656119\d{10}(?!\d)/g;
/** The end of a chunk that may be the first part of an id. */
const UNFINISHED = /(?<!\d)\d{1,17}$/;

function logScrub() {
  let held = '';
  // latin1 keeps every byte, also where a chunk ends within a character
  const clean = (text) => Buffer.from(text.replace(STEAM_ID, '[Steam ID]'), 'latin1');
  return new Transform({
    transform(chunk, _encoding, done) {
      const text = held + chunk.toString('latin1');
      held = UNFINISHED.exec(text)?.[0] ?? '';
      done(null, clean(text.slice(0, text.length - held.length)));
    },
    flush(done) { done(null, clean(held)); },
  });
}

module.exports = { logScrub };
