// Local Letterboxd export reader. Keep the archive and personal profile fields off the server.
const FrameImport = (() => {
  const storageKey = "thegoodolddaisFrameExportV1";
  const user = "thegoodolddais";
  const uri = "Letterboxd URI";
  const filmKey = film => JSON.stringify([film.title.trim().toLowerCase(), film.year]);
  const stamp = value => Date.parse(value) || 0;
  const day = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/New_York"});

  function requireValue(ok, message) {
    if (!ok) throw new Error(message);
  }

  function table(text, name, columns) {
    requireValue(text, "Missing " + name + ". Choose the complete Letterboxd ZIP.");
    const result = Papa.parse(text, {delimiter:",", skipEmptyLines:true});
    requireValue(!result.errors.length, "Could not read " + name + ".");
    const [headers, ...rows] = result.data;
    requireValue(columns.every(key => headers?.includes(key)), "Unexpected columns in " + name + ".");
    return rows.map(values => {
      requireValue(values.length === headers.length, "Incomplete row in " + name + ".");
      return Object.fromEntries(headers.map((key, i) => [key, values[i]]));
    });
  }

  function unpack(bytes) {
    let total = 0;
    let files;
    try {
      files = fflate.unzipSync(bytes, { filter(entry) {
        if (!/^(?:[^/]+\/)?(?:(?:profile|diary|reviews|ratings|watched|watchlist)\.csv|lists\/[^/]+\.csv)$/i.test(entry.name)
          || /^(?:deleted|orphaned|likes|__MACOSX)\//i.test(entry.name)) return false;
        total += entry.originalSize;
        if (total > 32 * 1024 * 1024) throw Error("Too large");
        return true;
      }});
    } catch {
      throw Error("Could not read this ZIP. Select a complete, unmodified Letterboxd export under 32 MB.");
    }
    const roots = Object.keys(files).filter(path => /^(?:[^/]+\/)?profile\.csv$/.test(path));
    requireValue(roots.length === 1, "Select a Letterboxd ZIP containing one profile.csv.");
    const root = roots[0].slice(0, -"profile.csv".length);
    const decoder = new TextDecoder("utf-8", {fatal:true});
    const csv = new Map();
    for (const [path, contents] of Object.entries(files)) {
      if (path.startsWith(root)) csv.set(path.slice(root.length), decoder.decode(contents));
    }
    return csv;
  }

  function film(row) {
    requireValue(row.Name && /^\d{4}$/.test(row.Year), "A film is missing its title or year.");
    const rating = row.Rating ? Number(row.Rating) : null;
    requireValue(!row.Rating || (rating >= 0.5 && rating <= 5 && Number.isInteger(rating * 2)), "Invalid star rating.");
    return {title:row.Name, year:Number(row.Year), rating};
  }

  function readExport(bytes, filename, modified) {
    const files = unpack(bytes);
    const rows = (name, keys) => table(files.get(name), name, keys);
    const [profile] = rows("profile.csv", ["Username"]);
    requireValue(profile?.Username.toLowerCase() === user, "This frame needs thegoodolddais’s Letterboxd export.");
    const match = filename.match(/(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-utc/i);
    const date = new Date(match ? match[1] + "T" + match[2] + ":" + match[3] + ":00Z" : modified);
    requireValue(Number.isFinite(date.getTime()), "Use the original ZIP filename with its export date.");
    const headers = ["Name","Year",uri];
    const ratings = new Map(rows("ratings.csv", [...headers,"Rating"]).map(r => [r[uri],film(r).rating]));
    const movies = rows("watched.csv", headers).map(row => ({
      ...film(row), link:row[uri], rating:ratings.get(row[uri]) ?? null
    }));
    requireValue(movies.length, "No watched films found. The previous history is unchanged.");
    const logs = (name, review) => rows(name, [...headers,"Date","Watched Date",...(review ? ["Review"] : [])])
      .map(row => {
        const value = review ? row.Date : row["Watched Date"];
        requireValue(row[uri] && /^\d{4}-\d{2}-\d{2}$/.test(value) && stamp(value), "Invalid date in " + name + ".");
        return review ? {...film(row), id:row[uri], postedDate:value, review:row.Review}
          : {...film(row), id:row[uri], watchedDate:value, rewatched:row.Rewatch === "Yes"};
      });
    const diary = logs("diary.csv", false);
    const reviews = logs("reviews.csv", true);
    const lists = [];
    for (const [path, text] of files) {
      if (!/^lists\/[^/]+\.csv$/i.test(path)) continue;
      const parsed = Papa.parse(text, {delimiter:",",skipEmptyLines:true});
      const [,head,meta,cols,...items] = parsed.data;
      const name = meta?.[head?.indexOf("Name")]?.trim();
      if (!name) continue;
      const id = meta[head.indexOf("URL")];
      requireValue(id && !parsed.errors.length && ["Name","Year","Position","URL"].every(k => cols?.includes(k)),
        "Could not read " + path + ".");
      lists.push({id, name, items:items.map(values => {
        const row = Object.fromEntries(cols.map((key,i) => [key,values[i]]));
        return {...film(row), link:row.URL, position:Number(row.Position)};
      }).sort((a,b) => a.position - b.position)});
    }
    return {exportedAt:date.toISOString(), movies, diary, reviews, lists,
      favorites:(profile["Favorite Films"] || "").split(",").map(s => s.trim()).filter(Boolean),
      watchlist:rows("watchlist.csv", headers).length};
  }

  function saved() {
    try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; }
  }

  function merge(snapshot, live, previous, today) {
    const cutoff = stamp(snapshot.exportedAt);
    const result = {...live, username:"thegoodolddais", exportedAt:snapshot.exportedAt, imported:true};
    const byURL = new Map(), byTitle = new Map();
    for (const source of [previous, live]) {
      if (!source) continue;
      for (const item of [...Object.values(source.yearLists || {}).flat(), ...(source.lists || []).flatMap(l => l.items), ...(source.diary || []),
        ...(source.favorites || []), ...(source.movies || [])]) {
        const key = filmKey(item);
        const old = byURL.get(item.link) || byTitle.get(key);
        const media = {topReview:item.topReview || old?.topReview, poster:item.poster || old?.poster || "", runtime:item.runtime || old?.runtime || null};
        if (item.link) byURL.set(item.link, media);
        byTitle.set(key, media);
      }
    }
    const media = item => byURL.get(item.link) || byTitle.get(filmKey(item)) || {};
    const movies = new Map(snapshot.movies.map(row => [filmKey(row), {...row, ...media(row), watchCount:0}]));
    const resolve = row => {
      const key = filmKey(row);
      if (!movies.has(key)) movies.set(key, {title:row.title, year:row.year, rating:row.rating,
        link:row.link, ...media(row), watchCount:0});
      return movies.get(key);
    };
    const events = new Map();
    for (const source of [previous, live]) {
      for (const item of [...(source?.importUpdates || []), ...(source?.feedMovies || [])]) {
        if (item.id && stamp(item.pubDate) > cutoff) events.set(item.id, {...events.get(item.id), ...item});
      }
    }
    result.importUpdates = [...events.values()].sort((a,b) => stamp(a.pubDate) - stamp(b.pubDate));
    const reviews = [...snapshot.reviews];
    const diary = [...snapshot.diary];
    for (const item of result.importUpdates) {
      const movie = resolve(item);
      if (item.rating != null) movie.rating = item.rating;
      if (item.watchedDate) diary.push(item);
      if (item.review) reviews.push({...item, postedDate:day.format(new Date(item.pubDate))});
    }
    result.diary = diary.map(row => {
      const movie = resolve(row);
      movie.watchCount++;
      movie.rewatched = movie.watchCount > 1 || row.rewatched;
      if (!movie.watchedDate || movie.watchedDate <= row.watchedDate) movie.watchedDate = row.watchedDate;
      return {...row, poster:movie.poster, link:movie.link, runtime:movie.runtime};
    });
    for (const row of reviews) {
      const movie = resolve(row);
      if (row.review && (!movie.reviewDate || row.postedDate >= movie.reviewDate)) {
        movie.review = row.review;
        movie.reviewDate = row.postedDate;
      }
    }
    result.movies = [...movies.values()];
    const rated = result.movies.filter(m => m.rating > 0);
    result.topRated = [...rated].sort((a,b) => b.rating - a.rating).slice(0,40);
    result.worstRated = [...rated].sort((a,b) => a.rating - b.rating).slice(0,30);
    const links = new Map(result.movies.map(m => [m.link,m]));
    const favorites = snapshot.favorites.map(link => links.get(link)).filter(Boolean);
    result.favorites = favorites.length ? favorites : live.favorites || [];
    const lists = new Map(snapshot.lists.map(list => [list.id, list]));
    for (const id of live.removedLists || []) lists.delete(id);
    for (const list of live.lists || []) {
      if (list.live || !lists.has(list.id)) lists.set(list.id, list);
    }
    result.lists = [...lists.values()].map(list => ({
      ...list,
      items:list.items.map(item => {
        const movie = links.get(item.link) || movies.get(filmKey(item));
        return {...item, ...media(item), rating:movie?.rating ?? item.rating,
          review:movie?.review || null, watchedDate:movie?.watchedDate || null};
      })
    }));
    result.yearLists = {};
    const byDate = [...result.movies].sort((a,b) => (b.watchedDate || "").localeCompare(a.watchedDate || ""));
    for (const movie of byDate) {
      if (!movie.year) continue;
      (result.yearLists[movie.year] ||= []).push(movie);
    }
    const ago = (Number(today.slice(0,4))-1) + today.slice(4);
    result.yearAgoToday = result.diary.filter(e => e.watchedDate === ago);
    const dates = result.diary.map(e => e.watchedDate).filter(d => d <= today);
    result.facts = {totalFilms:result.movies.length, reviews:reviews.length, ratings:rated.length,
      watchlist:snapshot.watchlist, diaryEntries:dates.length,
      thisYear:dates.filter(d => d.startsWith(today.slice(0,4))).length,
      thisMonth:dates.filter(d => d.startsWith(today.slice(0,7))).length,
      thisWeek:dates.filter(d => Date.parse(today) - Date.parse(d) < 7 * 86400000).length};
    return result;
  }
  function save(snapshot) {
    try { localStorage.setItem(storageKey, JSON.stringify(snapshot)); }
    catch { throw Error("Could not save the import. Check browser storage space and try again."); }
  }

  // Send only public short film IDs for missing artwork and runtime lookups.
  async function enrich(source, stillCurrent, update) {
    const pending = new Map();
    const rows = [...source.diary, ...source.movies, ...source.lists.flatMap(list => list.items)];
    for (const row of rows) {
      const id = row.link?.match(/^https:\/\/boxd\.it\/([a-zA-Z0-9]{1,16})\/?$/)?.[1];
      if (!id) continue;
      if (!pending.has(id)) pending.set(id, []);
      pending.get(id).push(row);
    }
    const year = day.format(new Date()).slice(0,4);
    const queue = [...pending.keys()].filter(id => {
      const items = pending.get(id);
      return (items.some(i => i.watchedDate?.startsWith(year)) && !items.some(i => i.runtime)) || !items.some(i => i.poster);
    });
    while (queue.length && stillCurrent() && navigator.onLine) {
      try {
        const batch = queue.splice(0, 8);
        const response = await fetch("/api/film-info", {method:"POST",
          headers:{"Content-Type":"application/json"}, body: JSON.stringify(batch)});
        if (!response.ok) return;
        const items = await response.json();
        if (!stillCurrent()) return;
        for (const item of items) {
          for (const row of pending.get(item.id) || []) {
            if (item.poster && !row.poster) row.poster = item.poster;
            if (item.runtime && !row.runtime) row.runtime = item.runtime;
          }
        }
        update();
      } catch { return; }
    }
  }
  return { readExport, saved, merge, save, enrich };
})();
