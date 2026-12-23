import csv,json,sys
from pathlib import Path
from datetime import datetime

root=Path(sys.argv[1])
target=Path('data/letterboxd-export.json')
cache={m['filmUrl']:m for m in json.loads(target.read_text(encoding='utf8'))['movies'] if m.get('poster')}
def rows(file):
    with (root/file).open(encoding='utf-8-sig',newline='') as f:
        return list(csv.DictReader(f))
p=rows('profile.csv')[0]
assert p['Username']=='thegoodolddais'
profile=dict(username=p['Username'],givenName=p['Given Name'],familyName=p['Family Name'],dateJoined=p['Date Joined'],favoriteFilmUrls=p['Favorite Films'].split(', '))
def film(r):
    return dict(name=r['Name'],year=int(r['Year'] or 0) or None)
def films(key):
    return [dict(**film(r),date=r['Date'],filmUrl=r['Letterboxd URI']) for r in rows(key+'.csv')]
def entries(key):
    result=[]
    for r in rows(key+'.csv'):
        e=dict(**film(r),date=r['Date'],entryUrl=r['Letterboxd URI'],rating=float(r['Rating'] or 0) or None,rewatch=r['Rewatch']=='Yes',tags=r['Tags'],watchedDate=r['Watched Date'])
        if 'Review' in r: e['review']=r['Review']
        result.append(e)
    return sorted(result[::-1],key=lambda e:e['date'],reverse=True)
diary=entries('diary')
reviews=entries('reviews')
likes=films('likes/films')
liked={r['filmUrl'] for r in likes}
ratings={r['Letterboxd URI']:r for r in rows('ratings.csv')}
movies=films('watched')
for m in movies:
    url=m['filmUrl']
    rating=ratings.get(url,{})
    def match(e): return e['name']==m['name'] and e['year']==m['year']
    logs=sorted(filter(match,diary),key=lambda e:e['watchedDate'],reverse=True)
    last=logs[0] if logs else {}
    review=next(filter(match,reviews),{})
    old=cache.get(url,{})
    m.update(addedDate=m.pop('date'),rating=float(rating.get('Rating',0)) or None,ratingDate=rating.get('Date'),liked=url in liked,watchCount=len(logs),lastWatchedDate=last.get('watchedDate'),lastDiaryDate=last.get('date'),rewatched=any(e['rewatch'] for e in logs),tags=last.get('tags',''),review=review.get('review'),reviewDate=review.get('date'),reviewWatchedDate=review.get('watchedDate'),poster=old.get('poster'),tmdbId=old.get('tmdbId'))
lists={}
for file in sorted((root/'lists').glob('*.csv')):
    with file.open(encoding='utf-8-sig',newline='') as f:
        next(f)
        meta=next(csv.DictReader(f))
        next(f)
        items=[dict(**film(r),position=int(r['Position']),url=r['URL'],description=r['Description'],poster=cache.get(r['URL'],{}).get('poster')) for r in csv.DictReader(f)]
        lists[meta['Name']]=dict(items=items,**{k.lower():v for k,v in meta.items()})
stamp=datetime.strptime(root.name[-20:],'%Y-%m-%d-%H-%M-utc').strftime('%Y-%m-%dT%H:%M:00Z')
data=dict(schemaVersion=1,exportedAt=stamp,profile=profile,movies=movies,diary=diary,reviews=reviews,watchlist=films('watchlist'),likedFilms=likes,lists=lists,yearLists={})
print(len(movies),len(diary),len(reviews),len(ratings),sum(bool(m['rating']) for m in movies),sum(bool(m['poster']) for m in movies),{k:len(v['items']) for k,v in lists.items()})
target.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
