import { getPosterForMovie } from "../tmdb.mjs";

async function fetchWithTimeout(url, options) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(4500) });
}

import fs from "node:fs";
import path from "node:path";

const USERNAME =
  "thegoodolddais";

const RSS_URL =
  `https://letterboxd.com/${USERNAME}/rss/`;

const PROFILE_URL =
  `https://letterboxd.com/${USERNAME.toLowerCase()}/`;

const EXPORT_PATH =
  path.join(
    process.cwd(),
    "data",
    "letterboxd-export.json"
  );

let exportData = null;

function loadExportData() {
  if (!exportData) {
    exportData =
      JSON.parse(
        fs.readFileSync(
          EXPORT_PATH,
          "utf8"
        )
      );
  }

  return exportData;
}

function decodeHTML(
  value = ""
) {
  return String(value)
    .replace(
      /<!\[CDATA\[([\s\S]*?)\]\]>/g,
      "$1"
    )
    .replace(
      /&amp;/g,
      "&"
    )
    .replace(
      /&lt;/g,
      "<"
    )
    .replace(
      /&gt;/g,
      ">"
    )
    .replace(
      /&quot;/g,
      '"'
    )
    .replace(
      /&#0*39;/g,
      "'"
    )
    .replace(
      /&#x27;/g,
      "'"
    )
    .replace(
      /&#x2F;/g,
      "/"
    )
    .replace(
      /&#8217;/g,
      "’"
    )
    .replace(
      /&#8216;/g,
      "‘"
    )
    .replace(
      /&#8220;/g,
      "“"
    )
    .replace(
      /&#8221;/g,
      "”"
    );
}

function stripHTML(
  value = ""
) {
  return decodeHTML(value)
    .replace(
      /<br\s*\/?>/gi,
      "\n"
    )
    .replace(
      /<[^>]*>/g,
      " "
    )
    .replace(
      /\s+/g,
      " "
    )
    .trim();
}

function getTag(
  xml,
  tag
) {
  const escaped =
    tag.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    );

  const match =
    xml.match(
      new RegExp(
        `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
        "i"
      )
    );

  return match
    ? decodeHTML(
        match[1]
      ).trim()
    : "";
}

function extractPoster(
  html = ""
) {
  const decoded =
    decodeHTML(html);

  const match =
    decoded.match(
      /<img[^>]+src=["']([^"']+)["']/i
    );

  return match
    ? match[1]
    : "";
}

export function normalizeKey(
  name,
  year
) {
  return `${
    stripHTML(name)
      .toLowerCase()
  }||${
    String(
      year || ""
    ).trim()
  }`;
}

function normalizeTitle(name) {
  return stripHTML(name)
    .toLowerCase();
}

function parseRSSItem(itemXML) {
  const title =
    getTag(itemXML, "letterboxd:filmTitle") ||
    getTag(itemXML, "title");

  const year =
    getTag(itemXML, "letterboxd:filmYear") || "";

  const watchedDate =
    getTag(itemXML, "letterboxd:watchedDate") || "";

  const ratingRaw =
    getTag(itemXML, "letterboxd:memberRating") || "";

  const description =
    getTag(itemXML, "description") ||
    getTag(itemXML, "content:encoded") ||
    "";

  const pubDate =
    getTag(itemXML, "pubDate") || null;

  let review =
    getTag(itemXML, "letterboxd:memberReview") || "";

  if (!review && description) {
    const decoded = decodeHTML(description);

    const paragraphs = [
      ...decoded.matchAll(
        /<p\b[^>]*>([\s\S]*?)<\/p>/gi
      )
    ];

    const textParagraphs = paragraphs
      .map(match => stripHTML(match[1]))
      .filter(text =>
        text &&
        !/^watched on\b/i.test(text) &&
        !/^logged on\b/i.test(text)
      );

    review = textParagraphs.join("\n\n");
  }

  return {
    guid: getTag(itemXML, "guid") || null,
    title: stripHTML(title),
    year: Number(year) || year || null,
    watchedDate: watchedDate || null,
    rating: ratingRaw ? Number(ratingRaw) : null,
    review: stripHTML(review) || null,
    poster: extractPoster(description),
    link: getTag(itemXML, "link") || null,
    pubDate: pubDate,
    reviewDate: review ? pubDate : null
  };
}

function parseRSS(xml) {
  const items =
    xml.match(
      /<item>[\s\S]*?<\/item>/gi
    ) ||
    [];

  return items
    .map(
      parseRSSItem
    )
    .filter(
      movie =>
        movie.title &&
        movie.year
    );
}

export async function getRSSMovies(strict = false, listRefs = []) {
  try {
    const response =
      await fetchWithTimeout(
        RSS_URL,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 MovieFrame/1.10",

            Accept:
              "application/rss+xml, application/xml, text/xml, */*"
          },

          cache:
            "no-store"
        }
      );

    if (!response.ok && !strict) return [];
    if (!response.ok) throw Error("RSS HTTP " + response.status);
    const xml = await response.text();
    for (const item of xml.match(/<item>[\s\S]*?<\/item>/gi) || []) {
      const url = memberListURL(getTag(item, "link"));
      if (url) listRefs.push({ url, name: stripHTML(getTag(item, "title")) });
    }
    const movies = parseRSS(xml);
    if (strict && (!xml.includes("</rss>") || (!movies.length && !listRefs.length))) {
      throw Error("Missing or invalid Letterboxd feed");
    }
    return movies;

  } catch (error) {
    if (strict) throw error;
    console.error(
      "RSS fetch failed:",
      error
    );

    return [];
  }
}

// RSS is newest first. Apply older events first so the latest rating wins.
export function combineHistory(archive, feed) {
  const events = new Map();
  for (const item of [...archive, ...feed]) {
    const id = item.guid || item.link ||
      normalizeKey(item.title, item.year) + "|" + item.watchedDate;
    events.set(id, item);
  }
  return [...events.values()].sort((a, b) =>
    (Date.parse(a.pubDate || a.watchedDate) || 0) -
    (Date.parse(b.pubDate || b.watchedDate) || 0)
  );
}

function exportMovieToFrontend(
  movie
) {
  return {
    title:
      stripHTML(
        movie.name
      ),

    year:
      movie.year,

    rating:
      movie.rating,

    review:
      stripHTML(
        movie.review ||
        ""
      ) ||
      null,

    reviewDate: movie.reviewDate,
    watchedDate:
      movie.lastWatchedDate ||
      null,

    poster:
      movie.poster ||
      "",

    link:
      movie.filmUrl ||
      null,

    liked:
      !!movie.liked,

    watchCount:
      movie.watchCount ||
      0,

    rewatched:
      !!movie.rewatched
  };
}

function mergeFullHistory(
  baseMovies,
  rssMovies
) {
  const map =
    new Map();

  for (
    const movie
    of baseMovies
  ) {
    map.set(
      normalizeKey(
        movie.title,
        movie.year
      ),
      {
        ...movie
      }
    );
  }

  for (
    const rssMovie
    of rssMovies
  ) {
    const key =
      normalizeKey(
        rssMovie.title,
        rssMovie.year
      );

    const existing =
      map.get(key);

    if (existing) {
      map.set(
        key,
        {
          ...existing,

          rating:
            rssMovie.rating ??
            existing.rating,

          reviewDate: rssMovie.reviewDate || existing.reviewDate,
          review:
            rssMovie.review ||
            existing.review,

          watchedDate:
            [rssMovie.watchedDate, existing.watchedDate].filter(Boolean).sort().pop() || null,

          poster:
            rssMovie.poster ||
            existing.poster,

          link:
            existing.link ||
            rssMovie.link,

          watchCount:
            Math.max(
              existing.watchCount ||
              1,
              1
            )
        }
      );

    } else {
      map.set(
        key,
        {
          ...rssMovie,

          liked:
            false,

          watchCount:
            1,

          rewatched:
            false
        }
      );
    }
  }

  return [
    ...map.values()
  ];
}

function mergeDiary(
  exportDiary,
  rssMovies,
  movieMap
) {
  const entries =
    exportDiary.map(
      item => ({
        title:
          stripHTML(
            item.name
          ),

        year:
          item.year,

        watchedDate:
          item.watchedDate,

        rating:
          item.rating,

        review:
          null
      })
    );

  // The export predates these events. combineHistory already deduplicates
  // by Letterboxd event ID, including distinct watches on the same day.
  for (const item of rssMovies) {
    if (!item.watchedDate) continue;
    entries.push({
      title: item.title,
      year: item.year,
      watchedDate: item.watchedDate,
      rating: item.rating,
      review: item.review
    });
  }

  return entries.map(
    entry => {

      const movie =
        movieMap.get(
          normalizeKey(
            entry.title,
            entry.year
          )
        );

      return {
        ...entry,

        poster:
          movie?.poster ||
          "",

        review:
          entry.review ||
          movie?.review ||
          null,

        link:
          movie?.link ||
          null
      };
    }
  );
}

export async function filmPage(link) {
  const slug = /^https:\/\/letterboxd\.com\/(?:[\w-]+\/)?film\/([\w-]+)\//.exec(link)?.[1];
  const url = slug ? "https://letterboxd.com/film/" + slug + "/" : link;
  if (!slug && !/^https:\/\/boxd\.it\/\w+\/?$/.test(url)) return null;
  try {
    const response = await fetchWithTimeout(url);
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export function runtime(html) {
  const minutes = html?.match(/(\d+)(?:&nbsp;|\s)+mins?\b/i);
  return Number(minutes?.[1]) || null;
}

export async function getTopReview(link) {
    return parseTopReview(await filmPage(link));
}

function parseTopReview(html) {
    if (!html) return null;
    const start = html.search(/Popular reviews<\/a>/i);
    if (start < 0) return null;
    const article = html.slice(start).match(/<article\b[^>]*data-person="([^"]+)"[^>]*>[\s\S]*?<\/article>/i);
    if (!article) return null;
    const body = article[0].match(/<div[^>]*\bjs-review-body\b[^>]*>([\s\S]*?)<\/div>/i);
    const text = body && stripHTML(body[1]);
    return text ? { author: article[1], text } : null;
}

function getTodayInNewYork() {
  const parts =
    new Intl.DateTimeFormat(
      "en-US",
      {
        timeZone:
          "America/New_York",

        year:
          "numeric",

        month:
          "2-digit",

        day:
          "2-digit"
      }
    )
      .formatToParts(
        new Date()
      );

  const values =
    Object.fromEntries(
      parts
        .filter(
          part =>
            part.type !==
            "literal"
        )
        .map(
          part => [
            part.type,
            part.value
          ]
        )
    );

  return `${values.year}-${values.month}-${values.day}`;
}

function previousYearDate(
  today
) {
  const [
    year,
    month,
    day
  ] =
    today
      .split("-")
      .map(Number);

  const previous =
    new Date(
      Date.UTC(
        year - 1,
        month - 1,
        day
      )
    );

  return `${
    previous.getUTCFullYear()
  }-${
    String(
      previous.getUTCMonth() +
      1
    ).padStart(
      2,
      "0"
    )
  }-${
    String(
      previous.getUTCDate()
    ).padStart(
      2,
      "0"
    )
  }`;
}

function daysBetween(
  a,
  b
) {
  const one =
    new Date(
      `${a}T12:00:00Z`
    );

  const two =
    new Date(
      `${b}T12:00:00Z`
    );

  return Math.floor(
    (
      two -
      one
    ) /
    86400000
  );
}

function calculateFacts(
  snapshot,
  combinedDiary,
  movies
) {
  const today =
    getTodayInNewYork();

  const currentYear =
    today.slice(
      0,
      4
    );

  const currentMonth =
    today.slice(
      0,
      7
    );

  const valid =
    combinedDiary
      .filter(
        item =>
          item.watchedDate
      );

  return {
    totalFilms:
      movies.length,

    diaryEntries:
      valid.length,

    thisYear:
      valid
        .filter(
          item =>
            item.watchedDate
              .startsWith(
                currentYear
              )
        )
        .length,

    thisMonth:
      valid
        .filter(
          item =>
            item.watchedDate
              .startsWith(
                currentMonth
              )
        )
        .length,

    thisWeek:
      valid
        .filter(
          item => {
            const difference =
              daysBetween(
                item.watchedDate,
                today
              );

            return (
              difference >= 0 &&
              difference <= 6
            );
          }
        )
        .length,

    ratings:
      movies
        .filter(
          movie =>
            movie.rating !==
            null &&
            movie.rating !==
            undefined
        )
        .length,

    reviews:
      movies
        .filter(
          movie =>
            stripHTML(
              movie.review ||
              ""
            )
        )
        .length,

    watchlist:
      snapshot
        .watchlist
        .length
  };
}

function buildSnapshotList(
  list,
  movieMap
) {
  if (
    !list
      ?.items
  ) {
    return [];
  }

  return list
    .items
    .map(
      (
        item,
        index
      ) => {

        const matching =
          movieMap.get(
            normalizeKey(
              item.name,
              item.year
            )
          );

        return {
          title:
            stripHTML(
              item.name
            ),

          year:
            item.year,

          position:
            item.position ||
            index + 1,

          link:
            item.url,

          poster:
            matching?.poster ||
            item.poster ||
            "",

          rating:
            matching?.rating ??
            null,

          review:
            matching?.review ||
            null,

          watchedDate:
            matching?.watchedDate ||
            null
        };
      }
    );
}

function getAttr(
  block,
  name
) {
  const match =
    block.match(
      new RegExp(
        `${name}=(["'])(.*?)\\1`,
        "i"
      )
    );

  return match
    ? decodeHTML(
        match[2]
      ).trim()
    : "";
}

function parsePublicListHTML(
  html,
  movieMap
) {
  const blocks =
    html.match(
      /<li[^>]*class=["'][^"']*poster-container[^"']*["'][\s\S]*?<\/li>/gi
    ) ||
    [];

  const byTitle =
    new Map();

  for (
    const movie
    of movieMap.values()
  ) {
    const key =
      normalizeTitle(
        movie.title
      );

    if (
      !byTitle.has(key)
    ) {
      byTitle.set(
        key,
        []
      );
    }

    byTitle
      .get(key)
      .push(movie);
  }

  const results =
    [];

  for (
    const block
    of blocks
  ) {
    let title =
      getAttr(
        block,
        "data-film-name"
      );

    if (!title) {
      const alt =
        block.match(
          /<img[^>]+alt=["']([^"']+)["']/i
        );

      title =
        alt
          ? decodeHTML(
              alt[1]
            ).trim()
          : "";
    }

    title =
      stripHTML(title);

    if (!title) {
      continue;
    }

    let year =
      Number(
        getAttr(
          block,
          "data-film-year"
        )
      ) ||
      null;

    let matching =
      year
        ? movieMap.get(
            normalizeKey(
              title,
              year
            )
          )
        : null;

    if (!matching) {
      matching =
        (
          byTitle.get(
            normalizeTitle(
              title
            )
          ) ||
          []
        )[0] ||
        null;
    }

    if (!matching) {
      continue;
    }

    year =
      matching.year;

    results.push({
      ...matching,

      title:
        matching.title,

      year,

      position:
        results.length +
        1
    });
  }

  return results;
}

// The list's film IDs are independent of the member's viewing history.
function readListPage(html, saved, movieMap, items) {
  const blocks = html.match(/<li\b[^>]*data-object-id=["']filmListEntry:[^>]*>[\s\S]*?<\/li>/gi) || [];
  for (const block of blocks) {
    const id = JSON.parse(getAttr(block, "data-postered-identifier")).lid;
    if (!/^[a-zA-Z0-9]+$/.test(id || "")) throw Error("Invalid film ID");
    const link = "https://boxd.it/" + id;
    const original = saved.get(link);
    const name = getAttr(block, "data-item-name");
    const parts = name.match(/^(.+) \((\d{4})\)$/);
    const title = parts ? parts[1] : original?.title || name;
    const year = parts ? Number(parts[2]) : original?.year || null;
    if (!title) throw Error("Missing list title");
    const known = original || movieMap.get(normalizeKey(title, year));
    const movie = known?.link?.startsWith("https://boxd.it/") && known.link !== link
      ? null : known;
    items.push({
      title, year, link, position: items.length + 1,
      poster: movie?.poster || "",
      rating: movie?.rating ?? null,
      review: movie?.review || null,
      watchedDate: movie?.watchedDate || null
    });
  }
  return blocks.length;
}

function memberListURL(value) {
  try {
    const url = new URL(value, PROFILE_URL);
    if (url.origin === "https://letterboxd.com" && !url.username && !url.password &&
        url.pathname.startsWith("/" + USERNAME + "/list/") &&
        /^\/[^/]+\/list\/[^/]+\/?$/.test(url.pathname)) {
      return url.origin + url.pathname.replace(/\/?$/, "/");
    }
  } catch {}
  return null;
}

async function listDirectory() {
  const refs = new Map();
  const base = PROFILE_URL + "lists/";
  let url = base;
  const visited = new Set();
  try {
    while (url) {
      if (visited.has(url)) throw Error("Repeated directory page");
      visited.add(url);
      const response = await fetchWithTimeout(url, { cache: "no-store" });
      if (!response.ok) return null;
      const html = await response.text();
      const before = refs.size;
      for (const tag of html.match(/<a\b[^>]*>/gi) || []) {
        const link = memberListURL(getAttr(tag, "href"));
        if (link) refs.set(link, { url: link, name: getAttr(tag, "title") });
      }
      if (!refs.size && /(?:has no public lists|hasn.t created any lists|\b0 lists\b)/i.test(html)) return [];
      if (before === refs.size) return null;
      const next = html.match(/<a\b[^>]*(?:rel=["']next["']|class=["'][^"']*\bnext\b[^"']*["'])[^>]*>/i);
      if (!next) break;
      url = new URL(getAttr(next[0], "href"), url).href;
      if (!url.startsWith(base) || !/^page\/\d+\/$/.test(url.slice(base.length))) return null;
    }
    return refs.size ? [...refs.values()] : null;
  } catch {
    return null;
  }
}

async function getLiveList(list, movieMap) {
  const fallback = buildSnapshotList(list, movieMap);
  const saved = new Map([...movieMap.values(), ...fallback].map(movie => [movie.link, movie]));
  const items = [];
  let url = list.url;
  let id = list.url;
  let name = list.name;
  let pageURL = list.pageURL || memberListURL(url);
  let total;
  const visited = new Set();
  try {
    while (url) {
      if (visited.has(url)) throw Error("Repeated list page");
      visited.add(url);
      const response = await fetchWithTimeout(url, {
        headers: { "User-Agent": "Mozilla/5.0 MovieFrame/1.10", Accept: "text/html" },
        cache: "no-store"
      });
      if (visited.size === 1 && [404, 410].includes(response.status)) {
        return { id, pageURL, removed: true };
      }
      if (!response.ok) throw Error("HTTP " + response.status);
      const html = await response.text();
      if (visited.size === 1) {
        pageURL = memberListURL(response.url) || pageURL;
        const identifier = getAttr(html, "data-list-identifier").replace(/&#0*34;/g, '"');
        const lid = identifier.match(/"lid"\s*:\s*"([a-zA-Z0-9]+)"/)?.[1];
        if (lid) id = "https://boxd.it/" + lid;
        const meta = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*>/i)?.[0];
        name = getAttr(html, "data-list-name") || getAttr(meta || "", "content") || name;
      }
      if (total === undefined) {
        const count = html.match(/A list of ([\d,]+) films? compiled on Letterboxd/i);
        if (count) total = Number(count[1].replace(/,/g, ""));
      }
      const added = readListPage(html, saved, movieMap, items);
      if (!added && total !== 0) throw Error("Missing list entries");
      const next = html.match(/<a\b[^>]*(?:rel=["']next["']|class=["'][^"']*\bnext\b[^"']*["'])[^>]*>/i);
      url = null;
      if (next && items.length !== total) {
        const page = new URL(getAttr(next[0], "href"), response.url);
        if (page.origin !== "https://letterboxd.com" ||
            !page.pathname.startsWith(new URL(PROFILE_URL).pathname + "list/") ||
            !/\/page\/\d+\/$/.test(page.pathname)) throw Error("Invalid list page");
        url = page.href;
      }
    }
    if (total !== undefined && items.length !== total) throw Error("Incomplete list");
    return { id, pageURL, name, items, live: true };
  } catch (error) {
    console.warn("List refresh failed", list.name, error.message);
    return { id, pageURL, name, items: fallback, live: false };
  }
}

export async function refreshLists(snapshot, movieMap, feedRefs, directory = listDirectory()) {
  const saved = Object.values(snapshot.lists);
  const catalog = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "lists.json"), "utf8"));
  const discovered = await directory;
  const refs = new Map();
  for (const ref of [...saved, ...catalog]) {
    refs.set(ref.url, { ...refs.get(ref.url), ...ref });
  }
  const knownPages = new Set([...refs.values()].map(ref => ref.pageURL));
  for (const ref of discovered || feedRefs) {
    if (!knownPages.has(ref.url) && !refs.has(ref.url)) refs.set(ref.url, ref);
  }
  const queue = [...refs.values()];
  const results = [];
  let index = 0;
  async function worker() {
    while (index < queue.length) {
      const i = index++;
      results[i] = await getLiveList(queue[i], movieMap);
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  const lists = new Map();
  const removed = [];
  const publicPages = new Set(discovered?.map(ref => ref.url));
  for (const list of results) {
    if (list.removed || (discovered && list.pageURL && !publicPages.has(list.pageURL))) {
      removed.push(list.id);
      continue;
    }
    if (!list.name) continue;
    const existing = lists.get(list.id);
    if (!existing || (!existing.live && list.live)) lists.set(list.id, list);
  }
  return { lists: [...lists.values()], removed, complete: discovered !== null };
}

const posterCache = new Map();

async function enrichLists(lists) {
  if (!process.env.TMDB_API_KEY || !lists.some(list => list.live)) return;
  const missing = lists.flatMap(list => list.items).filter(item => !item.poster);
  const queue = [...new Map(missing.map(item => [item.link, item])).values()];
  if (!queue.length) return;
  const signal = AbortSignal.timeout(3000);
  async function worker() {
    while (queue.length && !signal.aborted) {
      const item = queue.shift();
      if (posterCache.has(item.link)) continue;
      try {
        const match = await getPosterForMovie(item, signal);
        if (match) posterCache.set(item.link, match.poster);
      } catch {
        // A temporary TMDB error should never discard a valid list edit.
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  for (const item of missing) item.poster = posterCache.get(item.link) || "";
}

function buildYearLists(
  snapshot,
  movieMap,
  movies
) {
  const result =
    {};

  const snapshotLists =
    snapshot.yearLists ||
    {};

  const allYears =
    new Set(
      Object.keys(
        snapshotLists
      )
    );

  for (
    const movie
    of movies
  ) {
    if (movie.year) {
      allYears.add(
        String(
          movie.year
        )
      );
    }
  }

  for (
    const year
    of allYears
  ) {
    const list =
      snapshotLists[year];

    const items =
      [];

    const seen =
      new Set();

    if (
      list?.items
    ) {
      for (
        const item
        of list.items
      ) {
        const key =
          normalizeKey(
            item.name,
            item.year
          );

        const matching =
          movieMap.get(key);

        items.push({
          title:
            stripHTML(
              item.name
            ),

          year:
            item.year,

          position:
            item.position ||
            items.length +
            1,

          link:
            item.url,

          poster:
            matching?.poster ||
            item.poster ||
            "",

          rating:
            matching?.rating ??
            null,

          review:
            matching?.review ||
            null,

          watchedDate:
            matching?.watchedDate ||
            null
        });

        seen.add(key);
      }
    }

    const additions =
      movies
        .filter(
          movie =>
            String(
              movie.year
            ) ===
              String(year) &&
            !seen.has(
              normalizeKey(
                movie.title,
                movie.year
              )
            )
        )
        .sort(
          (a, b) =>
            String(
              b.watchedDate ||
              ""
            ).localeCompare(
              String(
                a.watchedDate ||
                ""
              )
            )
        );

    for (
      const movie
      of additions
    ) {
      items.push({
        ...movie,

        position:
          items.length +
          1
      });
    }

    if (
      items.length
    ) {
      result[year] =
        items;
    }
  }

  return result;
}

async function getLiveFavorites(
  snapshot,
  movieMap
) {
  const fallbackURLs =
    new Set(
      snapshot
        .profile
        ?.favoriteFilmUrls ||
      []
    );

  const fallback =
    [
      ...movieMap.values()
    ]
      .filter(
        movie =>
          fallbackURLs.has(
            movie.link
          )
      );

  try {
    const response =
      await fetchWithTimeout(
        PROFILE_URL,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 MovieFrame/1.10"
          },

          cache:
            "no-store"
        }
      );

    if (!response.ok) {
      return fallback;
    }

    const html =
      await response.text();

    const section =
      html.match(
        /<section[^>]+id=["']favourites["'][\s\S]*?<\/section>/i
      )?.[0] ||
      html.match(
        /<div[^>]+class=["'][^"']*profile-favorites[^"']*["'][\s\S]*?<\/div>/i
      )?.[0] ||
      "";

    if (!section) {
      return fallback;
    }

    const parsed =
      parsePublicListHTML(
        section,
        movieMap
      );

    return parsed.length
      ? parsed.slice(
          0,
          4
        )
      : fallback;

  } catch {
    return fallback;
  }
}

export default async function handler(
  req,
  res
) {
  try {
    const snapshot =
      loadExportData();

    const archive = JSON.parse(fs.readFileSync(
      path.join(process.cwd(), "data", "activity.json"), "utf8"
    ));
    const directory = listDirectory();
    const feedRefs = [];
    const rssMovies = combineHistory(archive, await getRSSMovies(false, feedRefs)).filter(item =>
      !item.pubDate || Date.parse(item.pubDate) > Date.parse(snapshot.exportedAt)
    );

    const baseMovies =
      snapshot.movies.map(
        exportMovieToFrontend
      );

    const movies =
      mergeFullHistory(
        baseMovies,
        rssMovies
      );

    const movieMap =
      new Map(
        movies.map(
          movie => [
            normalizeKey(
              movie.title,
              movie.year
            ),
            movie
          ]
        )
      );

    const combinedDiary =
      mergeDiary(
        snapshot.diary,
        rssMovies,
        movieMap
      );

    const runtimes = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "runtimes.json"), "utf8"));
    const counts = new Map();
    for (const entry of combinedDiary) {
      const key = normalizeKey(entry.title, entry.year);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    for (const movie of movies) {
      movie.watchCount = counts.get(normalizeKey(movie.title, movie.year)) || movie.watchCount;
      if (movie.watchCount > 1) movie.rewatched = true;
    }

    const topRated =
      [
        ...movies
      ]
        .filter(
          movie =>
            Number.isFinite(
              Number(
                movie.rating
              )
            )
        )
        .sort(
          (a, b) =>
            Number(
              b.rating
            ) -
            Number(
              a.rating
            ) ||
            String(
              b.watchedDate ||
              ""
            ).localeCompare(
              String(
                a.watchedDate ||
                ""
              )
            )
        )
        .slice(
          0,
          40
        );

    const worstRated =
      [
        ...movies
      ]
        .filter(
          movie =>
            Number(
              movie.rating
            ) > 0
        )
        .sort(
          (a, b) =>
            Number(
              a.rating
            ) -
            Number(
              b.rating
            ) ||
            String(
              b.watchedDate ||
              ""
            ).localeCompare(
              String(
                a.watchedDate ||
                ""
              )
            )
        )
        .slice(
          0,
          30
        );

    const today =
      getTodayInNewYork();

    const targetDate =
      previousYearDate(
        today
      );

    const yearAgoToday =
      combinedDiary
        .filter(
          entry =>
            entry.watchedDate ===
            targetDate
        );

    const recent = movies.filter(movie => movie.watchedDate && movie.year)
      .sort((a, b) => b.watchedDate.localeCompare(a.watchedDate))
      .slice(0, 5);
    const [inventory, favorites] = await Promise.all([
      refreshLists(snapshot, movieMap, feedRefs, directory),
      getLiveFavorites(snapshot, movieMap),
      Promise.all(recent.map(async movie => {
        const html = await filmPage(movie.link);
        movie.topReview = parseTopReview(html);
        const key = normalizeKey(movie.title, movie.year);
        runtimes[key] ||= runtime(html);
      }))
    ]);

    for (const entry of combinedDiary) {
      entry.runtime = runtimes[normalizeKey(entry.title, entry.year)] || null;
    }
    const { lists } = inventory;
    await enrichLists(lists);

    const yearLists =
      buildYearLists(
        snapshot,
        movieMap,
        movies
      );

    res.setHeader(
      "Cache-Control",
      "s-maxage=300, stale-while-revalidate=900"
    );

    res.status(
      200
    ).json({
      username:
        snapshot
          .profile
          ?.username ||
        USERNAME,

      displayName:
        snapshot
          .profile
          ?.givenName ||
        "thegoodolddais",

      exportedAt:
        snapshot.exportedAt,

      movies,

      // Local imports replay only activity published after the ZIP timestamp.
      feedMovies: rssMovies.map(item => ({ ...item, id: item.guid || item.link })),

      diary:
        combinedDiary,

      topRated,

      worstRated,

      favorites,

      lists,
      listDirectoryComplete: inventory.complete,
      removedLists: inventory.removed,

      yearLists,

      yearAgoToday,

      facts:
        calculateFacts(
          snapshot,
          combinedDiary,
          movies
        )
    });

  } catch (error) {
    console.error(
      "API error:",
      error
    );

    res.status(
      500
    ).json({
      error:
        "Unable to load Letterboxd frame data",

      details:
        error.message
    });
  }
}
