const { execFileSync } = require('node:child_process');

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

// Maps each post path (posts/<file>.md) to the date (YYYY-MM-DD) of the last
// commit that touched it. Returns an empty map when git history can't be
// trusted, in which case a post only shows "Last updated" if its front matter
// sets `updated`.
module.exports = function () {
  const dates = {};
  try {
    // A shallow clone reports every file as changed by its newest commit, so
    // every post would get the same bogus date. The deploy workflow fetches
    // full history for this reason.
    if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
      console.warn(
        '[postCommitDates] Shallow git clone: skipping git-based "Last updated" dates.',
      );
      return dates;
    }

    const log = git([
      '-c',
      'core.quotepath=off',
      'log',
      '--format=@%cs',
      '--name-only',
      '--',
      'posts',
    ]);

    // Newest commit first, so the first date seen for a file is its last change.
    let day = '';
    for (const line of log.split(/\r?\n/)) {
      if (line.startsWith('@')) day = line.slice(1);
      else if (line && !dates[line]) dates[line] = day;
    }
  } catch {
    // Not a git checkout, or git isn't installed.
  }
  return dates;
};
