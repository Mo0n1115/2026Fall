"""Per-car crowding of line 4 by segment, day type and hour, from Seoul Metro's open file
(서울교통공사_4호선 열차 칸별 혼잡도 정보, data.go.kr 15167486; a zip of zips of CSVs, ~8 GB unpacked).

    python3 scripts/build_car_crowding.py <downloaded.zip> <work dir> public/data/car-crowding.json

1. Each train's pass over a segment becomes one line: the mean of every car, leaving out the first
   30 s, when people are still getting on and off.
2. Every sensor is off by a few points (car 6 reads high, cars 2 and 8 low). The reading of the same
   car while its train is stabled for 20 minutes or more is taken as zero.
3. Passes are averaged per segment, weekday or holiday (weekends included), and hour.
Checked by building it from August and September only: in October the emptiest car named here was
below its train's average in 98.5% of segment-hours, and on 75% of single trains (load of 35% or more).
"""
import json, subprocess, sys, zipfile, shutil
from pathlib import Path

import pandas as pd

AWK = r'''
function flush(t,  i,s){ if(t in S){ s=D[t]","Y[t]","B[t]","t","C[t]","K[t]; for(i=1;i<=10;i++) s=s","(N[t,i]>2?sprintf("%.1f",V[t,i]/N[t,i]):(M[t,i]?sprintf("%.1f",W[t,i]/M[t,i]):"")); print s } }
BEGIN{FS=","}
NR==1{next}
{ t=$4; seg=$6","$7; if(!(t in S)||C[t]!=seg||D[t]!=$1){ flush(t); S[t]=1; K[t]=0; C[t]=seg; D[t]=$1; Y[t]=$2; B[t]=$3; for(i=1;i<=10;i++){V[t,i]=0;N[t,i]=0;W[t,i]=0;M[t,i]=0} }
  c=$5+0; if(c==1)K[t]++; if($8!=""){ if(K[t]<=3){W[t,c]+=$8;M[t,c]++}else{V[t,c]+=$8;N[t,c]++} } }
END{ for(t in S) flush(t) }
'''
CARS = [f'c{i}' for i in range(1, 11)]


def unpack(source: Path, work: Path) -> list[Path]:
    out = []
    with zipfile.ZipFile(source) as top:
        for month in [i for i in top.infolist() if i.filename.endswith('.zip')]:
            with zipfile.ZipFile(top.open(month)) as mid:
                for part in [i for i in mid.infolist() if i.filename.endswith('.zip')]:
                    path = work / f'part{len(out)}.zip'
                    with mid.open(part) as src, open(path, 'wb') as dst:
                        shutil.copyfileobj(src, dst, 1 << 22)
                    out.append(path)
    return out


def passes(parts: list[Path], work: Path) -> pd.DataFrame:
    (work / 'pass.awk').write_text(AWK)
    jobs = [subprocess.Popen(f'unzip -p "{p}" 2>/dev/null | tr -d "\\r" | awk -f "{work}/pass.awk" > "{p}.csv"', shell=True) for p in parts]
    if any(j.wait() for j in jobs):
        raise SystemExit('could not read a part')
    names = ['date', 'day', 'start', 'train', 'cur', 'next', 'n'] + CARS
    return pd.concat([pd.read_csv(f'{p}.csv', header=None, names=names) for p in parts])


def main(source: str, work: str, target: str) -> None:
    Path(work).mkdir(parents=True, exist_ok=True)
    d = passes(unpack(Path(source), Path(work)), Path(work)).dropna(subset=['cur', 'next'])
    zero = d[d.n >= 120].groupby('train')[CARS].median()
    d[CARS] = d[CARS].values - zero.reindex(d.train)[CARS].values
    d = d[(d.n >= 3) & (d.n <= 40) & (d.cur != d.next)].dropna(subset=CARS)
    d['hour'] = d.start.str[:2].astype(int).map(lambda h: h + 24 if h < 3 else h)
    d['day'] = d.day.map({'평일': 'weekday', '휴일': 'holiday'})
    groups = d.groupby(['cur', 'next', 'day', 'hour'])
    mean, count = groups[CARS].mean().clip(lower=0).round().astype(int), groups.size()
    values: dict[str, dict[str, list[int]]] = {}
    for key, row in mean[count >= 20].iterrows():
        cur, nxt, day, hour = key
        values.setdefault(f'{cur}>{nxt}', {})[f'{day}|{hour}'] = row.tolist()
    table = {'line': '4호선', 'basis': '2026년 8~10월', 'values': values}
    Path(target).write_text(json.dumps(table, ensure_ascii=False, separators=(',', ':')))
    print(len(values), 'segments', sum(map(len, values.values())), 'profiles', Path(target).stat().st_size, 'bytes')


if __name__ == '__main__':
    main(*sys.argv[1:4])
