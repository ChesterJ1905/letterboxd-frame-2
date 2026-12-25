
const DEFAULT_SETTINGS = {
  modes: {
    random: true,
    recentReviews: true,
    recentWatchedPlus: false,
    yearToDate: false,
    mostRewatched: false,
    watchTime: true,
    yearRatings: true,
    yearLeaderboard: true,
    bestReleaseYears: true,
    facts: true,
    topRated: true,
    recent: true,
    favorites: false,
    yearRecap: true,
    yearAgoToday: true,
    worst: true
  },
  backgroundColor1: "#0b1117",
  backgroundColor2: "#182d3d",
  brightness: 100,
  slideDuration: 20000
};

let data = null;
let settings = loadSettings();
let slideQueue = [];
let slideIndex = 0;
let paused = false;
let slideTimer = null;
let iconTimer = null;
let retryTimer = null;
let lastUpdatedAt = null;
let listSequenceIndex = 0;
let loadingData = false;

const $ = id => document.getElementById(id);

const slideRoot = $("slideRoot");
const backgroundImage = $("backgroundImage");
const settingsPanel = $("settingsPanel");
const playStateIcon = $("playStateIcon");
const settingsHotspot = $("settingsHotspot");

const backgroundColor1Input = $("backgroundColor1");
const backgroundColor2Input = $("backgroundColor2");
const backgroundColor1Value = $("backgroundColor1Value");
const backgroundColor2Value = $("backgroundColor2Value");

const brightnessSlider = $("brightnessSlider");
const brightnessValue = $("brightnessValue");
const slideDuration = $("slideDuration");
const lastUpdatedElement = $("lastUpdated");

function cloneSettings(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem("movieFrameSettings") || "{}"
    );

    if (saved.backgroundColor && !saved.backgroundColor1) {
      saved.backgroundColor1 = saved.backgroundColor;
    }

    if (saved.modes && !saved.modeDefaultsVersion) {
      delete saved.modes.recentReviewPlus;
      delete saved.modes.recentWatchedPlus;
      delete saved.modes.yearToDate;
    }
    if (saved.modes && (saved.modeDefaultsVersion || 0) < 2) {
      delete saved.modes.mostRewatched;
      if (!Object.keys(DEFAULT_SETTINGS.modes).some(key =>
        saved.modes[key] ?? DEFAULT_SETTINGS.modes[key]
      )) {
        saved.modes.watchTime = true;
      }
    }
    return Object.assign({}, DEFAULT_SETTINGS, saved, {
      modes: Object.assign(
        {},
        DEFAULT_SETTINGS.modes,
        saved.modes || {}
      )
    });
  } catch (error) {
    return cloneSettings(DEFAULT_SETTINGS);
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      "movieFrameSettings",
      JSON.stringify({ ...settings, modeDefaultsVersion: 2 })
    );
  } catch (error) {
    console.warn("Unable to save settings", error);
  }
}

function saveCachedData() {
  try {
    localStorage.setItem(
      "thegoodolddaisFrameCachedData",
      JSON.stringify(data)
    );

    localStorage.setItem(
      "thegoodolddaisFrameCachedDate",
      lastUpdatedAt.toISOString()
    );
  } catch (error) {
    console.warn("Unable to cache movie data", error);
  }
}

function loadCachedData() {
  try {
    const cached = localStorage.getItem(
      "thegoodolddaisFrameCachedData"
    );

    if (!cached) return false;

    const parsed = JSON.parse(cached);

    if (!parsed || typeof parsed !== "object") {
      return false;
    }

    data = parsed;

    const savedDate = localStorage.getItem(
      "thegoodolddaisFrameCachedDate"
    );

    if (savedDate) {
      lastUpdatedAt = new Date(savedDate);
    }

    updateLastUpdated();
    buildSlideQueue();
    showSlide(0);

    return true;
  } catch (error) {
    return false;
  }
}

function preserveListCache(incoming, previous) {
  if (!previous || !previous.lists) return;
  if (!incoming.listDirectoryComplete) {
    for (const old of previous.lists) {
      if (!old.id || incoming.removedLists?.includes(old.id)) continue;
      if (!incoming.lists.some(list => list.id === old.id || (old.pageURL && list.pageURL === old.pageURL))) {
        incoming.lists.push(old);
      }
    }
  }
  incoming.lists = incoming.lists.map(function (list) {
    const cached = previous.lists.find(function (old) {
      return old.id && list.id ? old.id === list.id : old.name === list.name;
    });
    if (!cached) return list;
    if (!list.live && cached.live) return cached;
    const posters = new Map(cached.items.map(function (item) {
      return [item.link, item.poster];
    }));
    list.items.forEach(function (item) {
      if (!item.poster) item.poster = posters.get(item.link) || "";
    });
    return list;
  });
}

async function loadData() {
  if (loadingData) return;

  loadingData = true;

  clearTimeout(retryTimer);

  const controller = new AbortController();

  const timeout = setTimeout(function () {
    controller.abort();
  }, 15000);

  if (!data) {
    renderEmpty("Loading movies...");
  }

  try {
    const response = await fetch("/api/data", {
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("Server returned " + response.status);
    }

    const incoming = await response.json();

    if (!incoming || typeof incoming !== "object") {
      throw new Error("Invalid movie data");
    }

    const firstLoad = !data;

    preserveListCache(incoming, data);
    data = incoming;
    if (!settingsPanel.classList.contains("hidden")) renderListSettings(true);
    lastUpdatedAt = new Date();

    saveCachedData();
    updateLastUpdated();

    if (firstLoad || !slideQueue.length) {
      buildSlideQueue();
      showSlide(0);
    } else {
      buildSlideQueue();
    }

  } catch (error) {
    console.error("Movie data error:", error);

    if (!data && !loadCachedData()) {
      renderEmpty(
        "Unable to load movies. Retrying..."
      );
    }

    retryTimer = setTimeout(loadData, 15000);

  } finally {
    clearTimeout(timeout);
    loadingData = false;
  }
}

function stripTags(value) {
  const textarea = document.createElement("textarea");

  textarea.innerHTML = String(value || "")
    .replace(/<[^>]*>/g, "");

  return textarea.value
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHTML(value) {
  if (value === undefined || value === null) {
    return "";
  }

  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value) {
  return escapeHTML(value);
}

function isRealMovie(movie) {
  if (!movie || typeof movie !== "object") {
    return false;
  }

  if (Array.isArray(movie.items)) {
    return false;
  }

  const title = stripTags(movie.title || movie.name);
  const year = Number(movie.year);

  return Boolean(title) &&
    Number.isInteger(year) &&
    year >= 1880 &&
    year <= 2100;
}

function getRealMovies() {
  if (!data || !Array.isArray(data.movies)) {
    return [];
  }

  return data.movies.filter(isRealMovie);
}

function hasReview(movie) {
  return movie && stripTags(movie.review).length > 0;
}

function getRecentReviews() {
  return getRealMovies()
    .filter(hasReview)
    .sort(function (a, b) {
      return Date.parse(b.reviewDate || b.watchedDate) - Date.parse(a.reviewDate || a.watchedDate);
    })
    .slice(0, 5);
}

function recapLists() {
  const lists = { ...data?.yearLists };
  for (const list of data?.lists || []) {
    if (/^\d{4}$/.test(list.name)) lists[list.name] = list.items;
  }
  return lists;
}

function getAvailableYears() {
  const lists = recapLists();

  return Object.keys(lists).filter(function (year) {
    return Array.isArray(lists[year]) &&
      lists[year].length > 0;
  });
}

function listMode(list) {
  return "list:" + (list.id || list.name);
}

function listEnabled(list) {
  const saved = settings.modes[listMode(list)];
  if (saved !== undefined) return saved;
  // Retain name-based preferences from older installations.
  if (!(list.name in DEFAULT_SETTINGS.modes) && typeof settings.modes[list.name] === "boolean") {
    return settings.modes[list.name];
  }
  return true;
}

function enabledModes() {
  return Object.keys(DEFAULT_SETTINGS.modes).filter(name => settings.modes[name])
    .concat((data?.lists || []).filter(listEnabled).map(listMode));
}

function getList(name) {
  if (!data || !Array.isArray(data[name])) {
    return [];
  }

  return data[name].filter(isRealMovie);
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    const temp = list[i];
    list[i] = list[j];
    list[j] = temp;
  }

  return list;
}

function buildSlideQueue() {
  slideQueue = [];

  if (!data) return;

  const movies = getRealMovies();

  if (settings.modes.random && movies.some(hasReview)) {
    slideQueue.push("random");
  }

  if (
    settings.modes.recentReviews &&
    getRecentReviews().length
  ) {
    slideQueue.push("recentReview");
  }
  if (settings.modes.yearToDate) slideQueue.push("yearToDate");
  if (settings.modes.watchTime) slideQueue.push("watchTime");
  if (settings.modes.yearRatings) slideQueue.push("yearRatings");
  if (settings.modes.yearLeaderboard) slideQueue.push("yearLeaderboard");
  if (settings.modes.bestReleaseYears) slideQueue.push("bestReleaseYears");
  if (settings.modes.mostRewatched && movies.some(movie => movie.watchCount > 1)) {
    slideQueue.push("mostRewatched");
  }
  if (settings.modes.recentWatchedPlus && movies.some(movie => movie.watchedDate)) {
    slideQueue.push("recentWatchedPlus");
  }

  if (settings.modes.facts) {
    slideQueue.push("factsOverview");
    slideQueue.push("factsActivity");

  }

  if (settings.modes.yearAgoToday) {
    for (const movie of watchedLastYear()) {
      slideQueue.push({ type: "yearAgoToday", movie });
    }
    if (!slideQueue.length && enabledModes().length === 1) slideQueue.push("noYearAgo");
  }

  if (
    settings.modes.topRated &&
    getList("topRated").length
  ) {
    slideQueue.push("topRated");
  }

  if (settings.modes.recent && movies.length) {
    slideQueue.push("recent");
  }

  if (
    settings.modes.favorites &&
    getList("favorites").length
  ) {
    slideQueue.push("favorite");
  }

  (data.lists || []).forEach(function (list) {
    if (listEnabled(list) && list.items.length) {
      slideQueue.push(list);
    }
  });

  if (
    settings.modes.worst &&
    getList("worstRated").length
  ) {
    slideQueue.push("worst");
  }

  if (
    settings.modes.yearRecap &&
    getAvailableYears().length
  ) {
    slideQueue.push("yearRecap");
  }

  if (!slideQueue.length) {
    slideQueue.push("empty");
  }

  if (slideQueue.length > 1) {
    shuffle(slideQueue);
  }
}

function pickRandom(list) {
  if (!Array.isArray(list) || !list.length) {
    return null;
  }

  return list[Math.floor(Math.random() * list.length)];
}

function showSlide(index) {
  clearTimeout(slideTimer);

  if (!slideQueue.length) return;

  if (index >= slideQueue.length) {
    buildSlideQueue();
    index = 0;
  }

  slideIndex = index;

  const type = slideQueue[slideIndex];

  try {
    switch (type) {
      case "random":
        renderMovie(
          pickRandom(getRealMovies().filter(hasReview)),
          "RANDOM REVIEW"
        );
        break;

      case "mostRewatched":
        renderMostRewatched();
        break;
      case "bestReleaseYears":
        renderYearLeaderboard(true);
        break;
      case "yearLeaderboard":
        renderYearLeaderboard();
        break;
      case "yearRatings":
        renderYearRatings();
        break;
      case "watchTime":
        renderWatchTime();
        break;
      case "yearToDate":
        renderYearToDate();
        break;

      case "recentWatchedPlus": {
        renderMovie(pickRandom(getRecentlyWatched(5)), "RECENTLY WATCHED +", { plus: true });
        break;
      }

      case "recentReview":
        renderMovie(
          pickRandom(getRecentReviews()),
          "RECENT REVIEW"
        );
        break;

      case "factsOverview":
        renderFactsOverview();
        break;

      case "factsActivity":
        renderFactsActivity();
        break;

      case "noYearAgo":
        renderEmpty("No movies logged on this date last year.");
        break;

      case "topRated":
        renderMovie(
          pickRandom(getList("topRated")),
          "TOP RATED"
        );
        break;

      case "recent":
        renderRecent();
        break;

      case "favorite":
        renderMovie(
          pickRandom(getList("favorites")),
          "FAVORITE"
        );
        break;

      case "worst":
        renderMovie(
          pickRandom(getList("worstRated")),
          "WORST MOVIES"
        );
        break;

      case "yearRecap":
        renderYearRecap(
          pickRandom(getAvailableYears())
        );
        break;

      default:
        if (type?.type === "yearAgoToday") renderMovie(type.movie, "WATCHED A YEAR AGO");
        else if (type && type.items) renderList(type);
        else renderEmpty("No movies available.");
    }
  } catch (error) {
    console.error("Slide error:", error);

    renderEmpty("Loading next movie...");
  }

  if (!paused && settingsPanel.classList.contains("hidden")) {
    scheduleNextSlide();
  }
}

function scheduleNextSlide() {
  clearTimeout(slideTimer);

  if (paused) return;

  slideTimer = setTimeout(function () {
    showSlide(slideIndex + 1);
  }, Number(settings.slideDuration) || 20000);
}

function renderList(list) {
  const movies = list.items;
  const movie = enabledModes().length === 1
    ? movies[listSequenceIndex++ % movies.length]
    : pickRandom(movies);
  renderMovie(movie, list.name.toUpperCase(), { listPosition: movie.position });
}

function posterURL(url, size) {
  if (!url) return "";

  const value = String(url);

  return value.replace(
    /image\.tmdb\.org\/t\/p\/(?:original|w\d+)\//,
    "image.tmdb.org/t/p/" + (size || "w342") + "/"
  );
}

function renderMovie(movie, label, options) {
  options = options || {};

  if (!isRealMovie(movie) && !(options.listPosition && movie && movie.title)) {
    renderEmpty("No movie available.");
    return;
  }

  const title = stripTags(movie.title || movie.name);
  const review = stripTags(movie.review);

  let rankHTML = "";

  if (options.listPosition) {
    rankHTML = `
      <div class="list-rank-callout">
        <span class="list-number">
          #${escapeHTML(options.listPosition)}
        </span>
        <span class="list-rank-text">
          ON THIS LIST
        </span>
      </div>
    `;
  }

  slideRoot.innerHTML = `
    <section class="movie-slide ${options.plus ? "paired" : ""}">

      <div class="poster-column">
        ${
          movie.poster
          ? `<img
              class="poster"
              src="${escapeAttribute(posterURL(movie.poster))}"
              alt="${escapeAttribute(title)}"
            >`
          : `<div class="poster poster-empty">
              ${escapeHTML(title)}
            </div>`
        }
      </div>

      <div class="movie-info">

        <p class="eyebrow">
          ${escapeHTML(label)}
        </p>

        ${rankHTML}

        <h1 class="movie-title">
          ${escapeHTML(title)}
        </h1>

        ${options.plus ? `
          <div class="review-label">${escapeHTML(movie.year)} · Watched ${escapeHTML(formatDate(movie.watchedDate))}</div>
          ${movie.rating ? `<div class="movie-rating">${makeStars(movie.rating)}</div>` : ""}
          <div class="review-label">Top Letterboxd review${movie.topReview ? " · @" + escapeHTML(movie.topReview.author) : ""}</div>
          <div class="movie-review">${movie.topReview ? "“" + escapeHTML(movie.topReview.text) + "”" : "No top review available."}</div>
        ` : `
        <div class="movie-year">
          ${escapeHTML(movie.year || "")}
        </div>

        <div class="movie-rating">
          ${makeStars(movie.rating)}
        </div>

        <div class="movie-date">
          ${
            movie.watchedDate
              ? "Watched " + escapeHTML(
                  formatDate(movie.watchedDate)
                )
              : ""
          }
        </div>

        ${
          review
            ? `<div class="movie-review">
                “${escapeHTML(review)}”
              </div>`
            : ""
        }

        `}
      </div>

    </section>
  `;
}

function todayInNewYork() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());
}

function watchedLastYear(today = todayInNewYork()) {
  const target = (Number(today.slice(0, 4)) - 1) + today.slice(4);
  return getList("diary").filter(movie => movie.watchedDate === target);
}

function renderMostRewatched() {
  const leaders = getRealMovies().filter(movie => movie.watchCount > 1)
    .sort((a, b) => b.watchCount - a.watchCount ||
      String(b.watchedDate || "").localeCompare(a.watchedDate || ""))
    .slice(0, 3);
  slideRoot.innerHTML = `
    <section class="rewatches">
      <h2 class="eyebrow">MOST REWATCHED · ALL TIME</h2>
      <div class="leaders">
        ${leaders.map(movie => `
          <div>
            ${movie.poster ? `<img src="${escapeAttribute(posterURL(movie.poster))}" alt="">` : '<div class="missing-art"></div>'}
            <strong>${escapeHTML(movie.title)}</strong>
            <span>${Number(movie.watchCount)} watches</span>
          </div>`).join("")}
      </div>
    </section>`;
}

function yearEntries(today) {
  const start = today.slice(0, 4) + "-01-01";
  return (data.diary || []).filter(entry => entry.watchedDate >= start && entry.watchedDate <= today);
}

function rankedYears(today, byRelease = false) {
  const years = new Map();
  const entries = byRelease ? getRealMovies() : data.diary || [];
  for (const entry of entries) {
    const { watchedDate, rating } = entry;
    if (!byRelease && (!/^\d{4}-\d{2}-\d{2}$/.test(watchedDate) || watchedDate > today)) continue;
    if (!Number.isInteger(rating * 2) || rating < 0.5 || rating > 5) continue;
    const year = byRelease ? String(entry.year) : watchedDate.slice(0, 4);
    const row = years.get(year) || { year, count: 0, sum: 0 };
    row.sum += Number(rating);
    row.count++;
    years.set(year, row);
  }
  return [...years.values()]
    .map(({ year, count, sum }) => ({ year, count, average: sum / count }))
    .sort((a, b) => b.average - a.average
      || b.count - a.count || b.year - a.year);
}

function renderYearLeaderboard(byRelease = false) {
  const rows = rankedYears(todayInNewYork(), byRelease).slice(0, 8);
  if (!rows.length) return renderEmpty(byRelease ? "No rated movies yet." : "No rated diary entries yet.");
  const unit = byRelease ? "film" : "rating";
  slideRoot.innerHTML = `
    <section class="year-leaders">
      <h2>${byRelease ? "Best release years" : "Average rating by year watched"}</h2>
      <ol>
        ${rows.map(({ year, count, average }, i) => `
          <li>
            <span>#${i + 1}</span>
            <strong>${year}</strong>
            <div><div style="width:${average * 20}%"></div></div>
            <b>${average.toFixed(2)} ★</b>
            <span>${count} ${unit}${count === 1 ? "" : "s"}</span>
          </li>`).join("")}
      </ol>
    </section>`;
}

function renderYearRatings(today = todayInNewYork()) {
  const bins = Array(10).fill(0);
  for (const entry of yearEntries(today)) {
    const index = entry.rating * 2 - 1;
    if (Number.isInteger(index) && index >= 0 && index < bins.length) bins[index]++;
  }
  const count = bins.reduce((sum, n) => sum + n, 0);
  const peak = Math.max(1, ...bins);
  const stars = bins.reduce((sum, n, i) => sum + n * (i + 1) / 2, 0);
  slideRoot.innerHTML = `
    <section class="rating-chart">
      <h2 class="eyebrow">RATINGS · ${today.slice(0, 4)}</h2>
      <div>${count ? count + (count === 1 ? " rating" : " ratings") + " · " +
        (stars / count).toFixed(2) + " ★ average" : "No ratings yet this year"}</div>
      <div class="rating-bins">
        ${bins.map((n, i) => `
          <div class="rating-bin">
            <strong>${n}</strong>
            <div class="rating-bar" style="height:${n / peak * 100}%"></div>
            <span>${(i + 1) / 2} ★</span>
          </div>`).join("")}
      </div>
    </section>`;
}

function renderWatchTime(today = todayInNewYork()) {
  const entries = yearEntries(today);
  const known = entries.filter(entry => entry.runtime > 0);
  const minutes = known.reduce((sum, entry) => sum + entry.runtime, 0);
  const missing = entries.length - known.length;
  slideRoot.innerHTML = `
    <section class="watch-time">
      <h2 class="eyebrow">WATCH TIME · ${today.slice(0, 4)}</h2>
      <div>${Math.floor(minutes / 60)}<small>h</small> ${minutes % 60}<small>m</small></div>
      <p>${Math.floor(minutes / 1440)} days, ${Math.floor(minutes / 60) % 24} hours and ${minutes % 60} minutes</p>
      <span>${known.length} logged watches${missing ? " · Missing runtimes for " + missing : " · Includes rewatches"}</span>
    </section>`;
}

function renderYearToDate(today = todayInNewYork()) {
  const year = today.slice(0, 4);
  const start = year + "-01-01";
  const day = 1 + (Date.parse(today) - Date.parse(start)) / 86400000;
  const watched = yearEntries(today).length;
  slideRoot.innerHTML = `
    <section class="year-progress">
      <div><strong>${watched}</strong>Movies watched in ${year}</div>
      <div><strong>${day}</strong>Day of the year</div>
    </section>`;
}

function valueOrDash(value) {
  return value === null || value === undefined
    ? "—"
    : value;
}

function renderFactsOverview() {
  const facts = data && data.facts
    ? data.facts
    : {};

  slideRoot.innerHTML = factPage(
    "THEGOODOLDDAIS’ LETTERBOXD",
    [
      [valueOrDash(facts.totalFilms), "FILMS"],
      [valueOrDash(facts.ratings), "RATINGS"],
      [valueOrDash(facts.reviews), "REVIEWS"],
      [valueOrDash(facts.watchlist), "WATCHLIST"]
    ]
  );
}

function renderFactsActivity() {
  const facts = data && data.facts
    ? data.facts
    : {};

  slideRoot.innerHTML = factPage(
    "WATCHING RIGHT NOW",
    [
      [valueOrDash(facts.thisYear), "THIS YEAR"],
      [valueOrDash(facts.thisMonth), "THIS MONTH"],
      [valueOrDash(facts.thisWeek), "THIS WEEK"],
      [valueOrDash(facts.diaryEntries), "DIARY ENTRIES"]
    ]
  );
}

function factPage(title, items) {
  return `
    <section class="facts-slide">

      <div class="facts-heading">
        ${escapeHTML(title)}
      </div>

      <div class="facts-grid">
        ${items.map(function (item) {
          return `
            <div class="fact-card">
              <span class="fact-number">
                ${escapeHTML(item[0])}
              </span>
              <span class="fact-label">
                ${escapeHTML(item[1])}
              </span>
            </div>
          `;
        }).join("")}
      </div>

    </section>
  `;
}

function getRecentlyWatched(limit) {
  return getRealMovies()
    .filter(function (movie) {
      return movie.watchedDate;
    })
    .sort(function (a, b) {
      return String(b.watchedDate || "")
        .localeCompare(String(a.watchedDate || ""));
    })
    .slice(0, limit);
}

function renderRecent() {
  const movies = getRecentlyWatched(12);

  if (!movies.length) {
    renderEmpty("No recent movies found.");
    return;
  }

  slideRoot.innerHTML = `
    <section class="recent-slide">

      <h2 class="recent-title">
        RECENTLY WATCHED
      </h2>

      <div class="poster-grid">

        ${movies.map(function (movie) {
          if (!movie.poster) {
            return `<div class="grid-title">${escapeHTML(movie.title)}</div>`;
          }
          return `
            <img
              class="grid-poster"
              src="${escapeAttribute(
                posterURL(movie.poster, "w185")
              )}"
              alt="${escapeAttribute(
                stripTags(movie.title || movie.name)
              )}"
            >
          `;
        }).join("")}

      </div>

    </section>
  `;
}

function renderYearRecap(year) {
  const lists = recapLists();
  const ranked = (data.lists || []).some(list => list.name === year);

  const movies = (lists[year] || []).slice(0, 8);

  if (!movies.length) {
    renderEmpty("No movies found for " + year);
    return;
  }

  slideRoot.innerHTML = `
    <section class="year-slide">

      <div class="year-heading">
        <div class="year-label">YEAR RECAP</div>

        <h1 class="year-number">
          ${escapeHTML(year)}
        </h1>

        <div class="year-subtitle">
          ${ranked ? "IN LIST ORDER" : "BY WATCH DATE"}
        </div>
      </div>

      <div class="year-poster-grid">

        ${movies.map(function (movie, index) {
          const title = stripTags(
            movie.title || movie.name
          );

          const rank = movie.position || index + 1;

          return `
            <div class="year-movie">

              <div class="year-poster-wrap">

                ${
                  movie.poster
                    ? `<img
                        class="year-poster"
                        src="${escapeAttribute(
                          posterURL(movie.poster, "w185")
                        )}"
                        alt="${escapeAttribute(title)}"
                      >`
                    : `<div class="year-poster-empty">
                        ${escapeHTML(title)}
                      </div>`
                }

                <div class="year-rank">
                  #${escapeHTML(rank)}
                </div>

              </div>

              <div class="year-movie-title">
                ${escapeHTML(title)}
              </div>

            </div>
          `;
        }).join("")}

      </div>

    </section>
  `;
}

function renderEmpty(message) {
  slideRoot.innerHTML = `
    <section class="empty-slide">
      <h1>${escapeHTML(message)}</h1>
    </section>
  `;
}

function makeStars(rating) {
  if (
    rating === null ||
    rating === undefined ||
    rating === ""
  ) {
    return "";
  }

  const value = Number(rating);

  if (!Number.isFinite(value)) return "";

  const safe = Math.min(5, Math.max(0, value));
  const full = Math.floor(safe);
  const half = safe % 1 >= 0.5;

  return "★".repeat(full) + (half ? "½" : "");
}

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value + "T12:00:00");

  if (isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric"
  });
}

function updateLastUpdated() {
  if (!lastUpdatedElement) return;

  lastUpdatedElement.textContent = lastUpdatedAt
    ? "Last updated: " + lastUpdatedAt.toLocaleString()
    : "Last updated: —";
}

function togglePause() {
  if (!settingsPanel.classList.contains("hidden")) {
    return;
  }

  paused = !paused;

  clearTimeout(slideTimer);

  if (paused) {
    showPlayStateIcon("⏸", false);
  } else {
    showPlayStateIcon("▶", true);
    scheduleNextSlide();
  }
}

function showPlayStateIcon(icon, autoHide) {
  clearTimeout(iconTimer);

  playStateIcon.textContent = icon;
  playStateIcon.classList.remove("hidden");

  if (autoHide) {
    iconTimer = setTimeout(function () {
      playStateIcon.classList.add("hidden");
    }, 1800);
  }
}

function openSettings() {
  clearTimeout(slideTimer);

  settingsPanel.classList.remove("hidden");

  populateSettingsUI();
}

function closeSettings() {
  settingsPanel.classList.add("hidden");

  applyVisualSettings();

  if (!paused) {
    scheduleNextSlide();
  }
}

function renderListSettings(keepEdits = false) {
  const container = $("listModes");
  const edits = new Map();
  if (keepEdits) {
    container.querySelectorAll("input").forEach(input => edits.set(input.dataset.mode, input.checked));
  }
  container.textContent = "";
  for (const list of data?.lists || []) {
    const label = document.createElement("label");
    label.className = "toggle-row";
    const title = document.createElement("span");
    title.textContent = list.name;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.dataset.mode = listMode(list);
    input.checked = edits.get(input.dataset.mode) ?? listEnabled(list);
    label.append(title, input);
    container.append(label);
  }
}

function populateSettingsUI() {
  renderListSettings();
  document.querySelectorAll("[data-mode]")
    .forEach(function (checkbox) {
      if (checkbox.dataset.mode.startsWith("list:")) return;
      checkbox.checked = Boolean(
        settings.modes[checkbox.dataset.mode]
      );
    });

  backgroundColor1Input.value =
    settings.backgroundColor1;

  backgroundColor2Input.value =
    settings.backgroundColor2;

  backgroundColor1Value.textContent =
    settings.backgroundColor1.toUpperCase();

  backgroundColor2Value.textContent =
    settings.backgroundColor2.toUpperCase();

  brightnessSlider.value = settings.brightness;

  brightnessValue.textContent =
    settings.brightness + "%";

  slideDuration.value =
    String(settings.slideDuration);

  updateLastUpdated();
}

function readSettingsFromUI() {
  const modes = {};

  document.querySelectorAll("[data-mode]")
    .forEach(function (checkbox) {
      modes[checkbox.dataset.mode] =
        checkbox.checked;
    });

  settings = {
    modes: modes,
    backgroundColor1: backgroundColor1Input.value,
    backgroundColor2: backgroundColor2Input.value,
    brightness: Number(brightnessSlider.value),
    slideDuration: Number(slideDuration.value)
  };

  listSequenceIndex = 0;

  saveSettings();
  applyVisualSettings();
  buildSlideQueue();
  showSlide(0);
}

function hexLuminance(hex) {
  const clean = String(hex).replace("#", "");

  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);

  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function getGradientTextColor(color1, color2) {
  const average = (
    hexLuminance(color1) +
    hexLuminance(color2)
  ) / 2;

  return average > 160
    ? "#111111"
    : "#ffffff";
}

function setVisualColors(color1, color2) {
  const style = document.documentElement.style;

  style.setProperty(
    "--frame-background-1",
    color1
  );

  style.setProperty(
    "--frame-background-2",
    color2
  );

  style.setProperty(
    "--frame-text",
    getGradientTextColor(color1, color2)
  );
}

function applyVisualSettings() {
  setVisualColors(
    settings.backgroundColor1,
    settings.backgroundColor2
  );

  document.documentElement.style.setProperty(
    "--frame-dim",
    String(1 - settings.brightness / 100)
  );
}

function previewGradient() {
  setVisualColors(
    backgroundColor1Input.value,
    backgroundColor2Input.value
  );
}

backgroundColor1Input.addEventListener(
  "input",
  function () {
    backgroundColor1Value.textContent =
      backgroundColor1Input.value.toUpperCase();

    previewGradient();
  }
);

backgroundColor2Input.addEventListener(
  "input",
  function () {
    backgroundColor2Value.textContent =
      backgroundColor2Input.value.toUpperCase();

    previewGradient();
  }
);

brightnessSlider.addEventListener(
  "input",
  function () {
    brightnessValue.textContent =
      brightnessSlider.value + "%";

    document.documentElement.style.setProperty(
      "--frame-dim",
      String(1 - Number(brightnessSlider.value) / 100)
    );
  }
);

$("saveSettings").addEventListener(
  "click",
  function () {
    readSettingsFromUI();
    closeSettings();
  }
);

$("closeSettings").addEventListener(
  "click",
  closeSettings
);

$("resetSettings").addEventListener(
  "click",
  function () {
    settings = cloneSettings(DEFAULT_SETTINGS);

    listSequenceIndex = 0;

    saveSettings();
    applyVisualSettings();
    populateSettingsUI();
    buildSlideQueue();
    showSlide(0);
  }
);

function handleSettingsTouch(event) {
  event.preventDefault();
  event.stopPropagation();

  openSettings();
}

settingsHotspot.addEventListener(
  "touchstart",
  handleSettingsTouch,
  { passive: false }
);

settingsHotspot.addEventListener(
  "click",
  handleSettingsTouch
);

$("display").addEventListener(
  "click",
  function (event) {
    if (event.target === settingsHotspot) {
      return;
    }

    togglePause();
  }
);

document.addEventListener(
  "contextmenu",
  function (event) {
    event.preventDefault();
  }
);

window.addEventListener("online", loadData);

window.addEventListener("offline", function () {
  if (!data) {
    renderEmpty("Waiting for internet connection...");
  }
});

// Start the frame.

applyVisualSettings();
populateSettingsUI();

renderEmpty("Loading movies...");

loadCachedData();
loadData();

setInterval(loadData, 5 * 60 * 1000);
