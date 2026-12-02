// Normalizes a front matter date (a Date, or a YYYY-MM-DD string) to YYYY-MM-DD.
function toDay(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  return null;
}

module.exports = {
  eleventyComputed: {
    // The day a post last changed, shown as "Last updated" next to its posting
    // date. Comes from the post's last git commit (see _data/postCommitDates.js);
    // an `updated: YYYY-MM-DD` front matter date overrides it. Undefined when the
    // post hasn't changed since the day it was posted.
    lastUpdated: (data) => {
      const posted = toDay(data.page.date);
      const path = data.page.inputPath.replace(/^\.\//, '');
      const updated = toDay(data.updated) || data.postCommitDates?.[path];
      if (!posted || !updated || updated <= posted) return undefined;
      return new Date(`${updated}T00:00:00Z`);
    },
  },
};
