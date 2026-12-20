import { slugifyCategory } from "./slug";

interface PostLike {
  data: { date: Date; categories: string[] };
}

/* Months are counted in UTC, newest first. `label` picks how a month
   reads: with its year in a flat list, alone under a year's heading. */
function countMonths(
  posts: PostLike[],
  locale: string,
  label: Intl.DateTimeFormatOptions,
) {
  const map = new Map<string, number>();

  for (const p of posts) {
    const d = p.data.date;
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    map.set(key, (map.get(key) ?? 0) + 1);
  }

  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, count]) => {
      const [year, month] = key.split("-");

      return {
        year,
        month,
        label: new Date(
          Date.UTC(Number(year), Number(month) - 1),
        ).toLocaleDateString(locale, { ...label, timeZone: "UTC" }),
        count,
      };
    });
}

export function groupByMonth(posts: PostLike[], locale = "en-US") {
  return countMonths(posts, locale, { month: "long", year: "numeric" });
}

export function groupByYear(posts: PostLike[], locale = "en-US") {
  const months = countMonths(posts, locale, { month: "long" });

  return [...new Set(months.map((m) => m.year))].map((year) => {
    const own = months.filter((m) => m.year === year);

    return {
      year,
      count: own.reduce((sum, m) => sum + m.count, 0),
      months: own,
    };
  });
}

export function countByCategory(posts: PostLike[]) {
  const map = new Map<string, number>();

  for (const p of posts) {
    for (const c of p.data.categories) map.set(c, (map.get(c) ?? 0) + 1);
  }

  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, slug: slugifyCategory(name), count }));
}
