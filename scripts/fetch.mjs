import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const CONFIG_PATH = path.join(ROOT, "data", "config.json");
const STATS_PATH = path.join(ROOT, "data", "stats.json");

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const user = config.user;
const token = process.env.GITHUB_TOKEN || "";

const headers = {
  "User-Agent": "Pr1nce-Raj-Profile-Generator",
  Accept: "application/vnd.github+json",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

async function fetchJson(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchContributionsGraphQL() {
  if (!token) return null;
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables: { login: user } }),
  });
  if (!res.ok) return null;
  const json = await res.json();
  const cal = json?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) return null;
  const days = [];
  for (const w of cal.weeks || []) {
    for (const d of w.contributionDays || []) {
      days.push({ date: d.date, count: d.contributionCount });
    }
  }
  return { total: cal.totalContributions, days };
}

async function fetchContributionsHtml() {
  const res = await fetch(`https://github.com/users/${encodeURIComponent(user)}/contributions`, {
    headers: { "User-Agent": "Pr1nce-Raj-Profile-Generator" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching contributions HTML`);
  const html = await res.text();

  const tooltips = new Map();
  for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g)) {
    tooltips.set(m[1], m[2].trim());
  }

  const days = [];
  for (const m of html.matchAll(/data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"/g)) {
    const [, date, id] = m;
    const text = tooltips.get(id) || "";
    const count = /^No\b/i.test(text) ? 0 : parseInt((text.match(/^(\d+)/) || [])[1] || "0", 10);
    days.push({ date, count });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const total = days.reduce((acc, d) => acc + d.count, 0);
  return { total, days };
}

function computeStreakAndPeak(days) {
  let longest = 0;
  let current = 0;
  for (const d of days) {
    if (d.count > 0) {
      current += 1;
      if (current > longest) longest = current;
    } else {
      current = 0;
    }
  }

  // Group into 7-day rolling weeks for peak-week detection (aligned to Sundays/chunks)
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    const total = slice.reduce((acc, d) => acc + d.count, 0);
    weeks.push({
      start: slice[0]?.date || "",
      end: slice[slice.length - 1]?.date || "",
      total,
    });
  }
  let peakIndex = 0;
  for (let i = 1; i < weeks.length; i++) {
    if (weeks[i].total > weeks[peakIndex].total) peakIndex = i;
  }

  return {
    longestStreak: longest,
    weeks,
    peakWeekIndex: peakIndex,
    peakWeekTotal: weeks[peakIndex]?.total || 0,
    peakWeekStart: weeks[peakIndex]?.start || "",
  };
}

async function fetchCommitCount(fullName) {
  const url = `https://api.github.com/repos/${fullName}/commits?per_page=1`;
  const res = await fetch(url, { headers });
  if (res.status === 409) return 0; // empty repo
  if (!res.ok) throw new Error(`HTTP ${res.status} for commits of ${fullName}`);
  const link = res.headers.get("link") || "";
  const m = link.match(/[?&]page=(\d+)>;\s*rel="last"/);
  if (m) return parseInt(m[1], 10);
  const data = await res.json();
  return Array.isArray(data) ? data.length : 0;
}

async function main() {
  const existing = fs.existsSync(STATS_PATH) ? JSON.parse(fs.readFileSync(STATS_PATH, "utf8")) : {};

  // 1. Repos
  const reposRaw = await fetchJson(`https://api.github.com/users/${encodeURIComponent(user)}/repos?per_page=100`);
  const ownRepos = reposRaw.filter((r) => !r.fork);
  const totalStars = ownRepos.reduce((acc, r) => acc + (r.stargazers_count || 0), 0);
  const repoMap = {};
  for (const r of ownRepos) {
    repoMap[r.full_name] = {
      name: r.name,
      stars: r.stargazers_count || 0,
      forks: r.forks_count || 0,
      commits: existing.repos?.[r.full_name]?.commits ?? 0,
      language: r.language || "",
      description: r.description || "",
      updatedAt: r.updated_at,
    };
  }

  // 1b. Exact commit counts for topographic peak repos (drives peak elevation!)
  const peakRepos = [...new Set((config.peaks || []).map((p) => p.repo))];
  await Promise.all(
    peakRepos.map(async (fullName) => {
      try {
        const count = await fetchCommitCount(fullName);
        if (!repoMap[fullName]) {
          repoMap[fullName] = { name: fullName.split("/")[1] || fullName, stars: 0, forks: 0, commits: count, language: "", description: "" };
        } else {
          repoMap[fullName].commits = count;
        }
      } catch (err) {
        console.warn(`Could not fetch commits for ${fullName}:`, err.message);
      }
    })
  );

  // 2. Contributions (GraphQL preferred in Actions, HTML fallback locally)
  let contrib = null;
  try {
    contrib = (await fetchContributionsGraphQL()) || (await fetchContributionsHtml());
  } catch (err) {
    console.warn("Could not refresh contributions:", err.message);
    contrib = existing.contributions || { total: 0, days: [] };
  }

  const derived = computeStreakAndPeak(contrib.days || []);

  const stats = {
    updatedAt: new Date().toISOString(),
    user,
    totalStars,
    publicRepos: ownRepos.length,
    allPublicRepos: reposRaw.length,
    repos: repoMap,
    contributions: {
      total: contrib.total,
      days: contrib.days,
      ...derived,
    },
  };

  fs.mkdirSync(path.dirname(STATS_PATH), { recursive: true });
  fs.writeFileSync(STATS_PATH, JSON.stringify(stats, null, 2) + "\n", "utf8");
  const peakSummary = peakRepos.map((r) => `${r.split("/")[1]}=${repoMap[r]?.commits ?? 0}`).join(", ");
  console.log(
    `Updated data/stats.json: ${totalStars} stars, ${ownRepos.length} repos, ${contrib.total} contributions/yr, longest streak ${derived.longestStreak}d, peak week ${derived.peakWeekTotal} | commits: ${peakSummary}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
