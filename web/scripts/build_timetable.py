"""Seoul Metro timetable CSV (data.go.kr 15098251) -> CSV for the Supabase table `subway_times`.

Usage: python3 scripts/build_timetable.py <source.csv> <out.csv>
Each row holds one station's departures as `HHMM,destination[,1 for express];...`.
"""
import collections, csv, re, sys

DAYS = {'DAY': '01', 'SAT': '02', 'END': '03'}
# Checked against TAGO at 왕십리 (line 2) and 서울역 (line 4).
DIRS = {'UP': 'U', 'OUT': 'U', 'DOWN': 'D', 'IN': 'D'}


def key(name):
    """Same as searchName in src/domain/timetable.ts."""
    return re.sub(r'(.)역$', r'\1', re.sub(r'\(.*?\)', '', name).strip())


def main(source, out):
    stations = collections.defaultdict(list)
    for r in csv.DictReader(open(source, encoding='cp949')):
        time, start, end, name = r['열차출발시간'], r['출발역'], r['도착역'], r['역사명']
        # No departure, a train that ends here, or one passing without stopping (arrival 00:00:00).
        if time in ('', '00:00:00') or r['열차도착시간'] == '00:00:00' or (key(end) == key(name) and key(start) != key(name)):
            continue
        entry = time[:2] + time[3:5] + ',' + end + (',1' if r['급행여부'] == '1' else '')
        stations[(r['호선'], key(name), DAYS[r['주중주말']], DIRS[r['방향']])].append(entry)
    with open(out, 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f)
        w.writerow(['line', 'station', 'day', 'dir', 'times'])
        for k in sorted(stations):
            w.writerow([*k, ';'.join(sorted(set(stations[k])))])
    print(len(stations), 'rows', sum(len(v) for v in stations.values()), 'departures')


main(sys.argv[1], sys.argv[2])
