# thegoodolddais movie frame

Use a separate Vercel project connected to letterboxd-frame-2. Select Other as the framework and use the repository root. Set TMDB_API_KEY in the project environment before deploying. The build runs the existing TMDB lookup for missing movie and list posters. Without the key it uses saved artwork. Build-time poster changes stay in the deployment. To persist them locally, run npm run build with the key set and save the updated JSON.

Open the deployment's HTTPS root in kiFOSSk on Android 11 with JavaScript and local storage enabled. Check the landscape layout, settings hotspot, pause, resume and reload on the device. The app checks for new data every five minutes. Letterboxd RSS supplies recent activity. Public lists refresh automatically, including additions, removals, reordering and unwatched films. Keep TMDB_API_KEY available to the Vercel function at runtime for new posters. When a list refresh fails, the frame keeps its last successful copy or uses the export on first load. Favorites use the export when unavailable. The export and API are accessible to anyone with access to the site. Review the included reviews, tags and lists before publishing.

Run npm test for offline API and slideshow checks. For a fresh snapshot, run python import-export.py with the path to the extracted letterboxd-thegoodolddais-YYYY-MM-DD-HH-MM-utc folder. The importer preserves matching saved film posters. Run the build again after importing.

## Public lists

The frame checks the member’s Lists directory and refreshes individual lists. If the directory is unavailable, the frame checks the activity feed for public list links and retains known lists until a direct check returns 404 or 410. A list that never appears in the feed may remain undiscovered until the directory is readable. The hourly archive saves stable list links in data/lists.json.

New lists have their own Settings switches, enabled by default. A four-digit list name like 2027 supplies the first eight entries for that Year Recap in list order. The separate list switch controls individual movie slides. Years without a matching list still use movies grouped by release year and sorted by watch date.

## Diary archive

The frame checks RSS every five minutes. Separately, .github/workflows/activity.yml schedules an hourly GitHub Actions run at minute 17 UTC on ChesterJ1905/letterboxd-frame-2. It runs `node archive.mjs` and `node runtimes.mjs` and commits changes to data/activity.json, data/lists.json and data/runtimes.json. This includes public review text and watch dates in Git history. Keep the repository private if needed.

Most Rewatched ranks films by all logged watches, breaking ties by latest watch date. Watch Time This Year counts each diary entry through today in New York, including repeats. The hourly job looks up missing runtimes on Letterboxd. The frame shows how many watches lack a runtime and omits them from the total until available.

Four 2026 diary titles lacked Letterboxd runtimes. Their saved minutes assume a complete series and sum the listed episode lengths for [Monsters of God](https://www.primevideo.com/region/na/detail/0I86T1FQGAUZUH5YS88ACN3CPY), [The Way Down](https://tv.apple.com/us/show/the-way-down-god-greed-and-the-cult-of-gwen-shamblin/umc.cmc.3hewgw6b0l8rzpp6jqkmdtezo), [Friends Like These](https://tv.apple.com/us/show/friends-like-these-the-murder-of-skylar-neese/umc.cmc.17jhvxwvjnv6wzrybpct6oxob) and [Murder in Glitterball City](https://tv.apple.com/us/show/murder-in-glitterball-city/umc.cmc.6v99mb0n650mnhb7c2t3e1ekn).

Push the workflow and project files to main, the default branch. Enable Actions, allow the workflow to write repository contents and ensure branch rules allow the bot to push. Run Save Letterboxd activity manually from Actions to verify setup. Connect Vercel production to main so archive commits deploy. Pull before making local changes. No additional database credentials are required.

The API combines the export with newer archived and live events. A newer export supersedes earlier archived entries. Distinct Letterboxd IDs preserve rewatches. Missing feed entries stay archived, including entries later deleted on Letterboxd. A fresh export can reconcile corrections and gaps. Check Actions periodically for failures or disabled schedules. If more activity rolls off the feed between successful syncs, the missing entries require a new export.

## Resync from Letterboxd

At the bottom of Settings, choose **Import ZIP** and select the original Letterboxd export for thegoodolddais. The frame saves the imported history in this browser and continues checking for newer activity and list changes. Repeat on each device or after clearing browser storage.

The ZIP stays on the device. The frame sends public film IDs to fetch missing artwork and runtimes.
