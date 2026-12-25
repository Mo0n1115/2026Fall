import { loadPanel, storePanel, type Detent } from './components/sheetSnap';
import { useSheetDrag } from './hooks/useSheetDrag';
import { TopSlotContext } from './components/TopSlot';
import { signalReasons } from './data/realtime/signals';
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { GuidePanel } from './components/GuidePanel';
import { Notice } from './components/Notice';
import { TripBar } from './components/TripBar';
import { MapView, type MapEngine } from './components/MapView';
import type { Insets } from './components/mapTypes';
import { RouteDetail } from './components/RouteDetail';
import { RouteList } from './components/RouteList';
import type { Preference } from './components/PreferenceToggle';
import { SearchForm } from './components/SearchForm';
import { SavedRoutes, type Tab } from './components/SavedRoutes';
import { findSaved, toSaved } from './domain/savedRoute';
import { rememberNames, usePlaceNames } from './hooks/usePlaceNames';
import { loadRecent, loadStart, loadUnfinished, placesKey, placesLabel, routeKey, storeRecent, storeUnfinished, withRecent, type Recent, type Unfinished } from './domain/recent';
import { useBackLevel } from './hooks/useBackLevel';
import { useWakeLock } from './hooks/useWakeLock';
import { mins } from './components/format';
import { createDemoProvider } from './data/demo/demoProvider';
import { createOdsayProvider, TRANSIT_API } from './data/odsay/odsayProvider';
import { isTransit } from './domain/types';
import { currentLocationPlace } from './data/provider';
import { buildSteps, initialTracker, movesOn, trackFix, type Suggestion, type Tracker } from './domain/guidance';
import { isLater } from './domain/departure';
import { recommend } from './domain/recommend';
import type { Place, Route, TransitLeg } from './domain/types';
import { useGeolocation } from './hooks/useGeolocation';
import { diagnoseKakao, loadKakao, searchKakaoPlaces } from './map/kakao';
import { kakaoTransitLink } from './map/links';
import { alertsOn, useRideAlert } from './hooks/useRideAlert';
import { remainingSeconds } from './domain/eta';
import { useBusMatch } from './hooks/useBusMatch';
import { gpsStop } from './domain/stopProgress';
import { afterRide, alightRide, ARRIVE, boardRide, nearStop, secondsLeft, type AlertRide, isTimed, timedLead, timedRide } from './domain/rideAlert';
import { RideAlertRow } from './components/RideAlertRow';
import { useNow } from './hooks/useNow';
import { useSignals } from './hooks/useSignals';
import { useTrainTracking } from './hooks/useTrainTracking';
import { useTransitData } from './hooks/useTransitData';
import { useWalkPaths } from './hooks/useWalkPaths';
import { useCrosswalks } from './hooks/useCrosswalks';
import { lightsNear, litCrossings } from './domain/crosswalkSignal';
import { useLaneShapes } from './hooks/useLaneShapes';
import { signalPoints, withWalkPaths } from './domain/walk';

type Search = { origin: Place; destination: Place; vias: Place[]; departAt: number; /** The departure was chosen, not "now". */ planned?: boolean };
const NO_VIAS: Place[] = [];
type Load =
  | { state: 'idle' }
  /** `here`: the search waits for the current location. */
  | { state: 'loading'; here?: boolean }
  /** `here`: the current location could not be read, so there is no new search to repeat. */
  | { state: 'error'; message: string; here?: boolean }
  | { state: 'done'; routes: Route[]; real: boolean; notice?: string };

const provider = createDemoProvider();
// Real routes through the 틈 server API when enabled; demo provider still supplies crowding/arrivals/seating.
const routeProvider = TRANSIT_API ? createOdsayProvider() : null;

const NO_ROUTES: Route[] = [];

const TABS: [Tab, string, string][] = [
  ['route', '홈', 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-5.500h4V20'],
  ['result', '경로', 'M6 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18.500h6.500a3.250 3.250 0 0 0 0-6.500h-5a3.250 3.250 0 0 1 0-6.500H16'],
  ['saved', '저장', 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z'],
  ['account', '로그인', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0'],
];

export function App() {
  const now = useNow();
  const geo = useGeolocation();
  const [engine, setEngine] = useState<MapEngine>({ kind: 'loading' });
  const [search, setSearch] = useState<Search | null>(null);
  // Prefilled destination. Nothing is searched until 경로 찾기: each search spends the ODsay quota.
  const [defaultTo, setDefaultTo] = useState<Place | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'idle' });
  const [preference, setPreference] = useState<Preference>('comfort');
  const [extraMinutes, setExtraMinutes] = useState(15);
  /** Chosen departure time; null leaves now. */
  const [leaveAt, setLeaveAt] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [guideStep, setGuideStep] = useState<number | null>(null);
  const [hint, setHint] = useState<Omit<Suggestion, 'tracker'>>({});
  const preferred = useRef(preference);
  preferred.current = preference;
  const tracker = useRef<Tracker>(initialTracker);
  const [follow, setFollow] = useState(false);
  const [detent, setDetent] = useState<Detent>('mid');
  const collapsed = detent === 'folded';
  const [tab, setTab] = useState<Tab>('route');
  const [wantOrigin, setWantOrigin] = useState(false);
  const [origin, setOrigin] = useState<Place | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const [saveSlot, setSaveSlot] = useState<HTMLElement | null>(null);
  const [recent, setRecent] = useState(loadRecent);
  const [unfinished, setUnfinished] = useState(() => loadUnfinished(Date.now()));
  const [opening, setOpening] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);
  /** Guidance to go back into once the search for it is done. */
  const resuming = useRef<Unfinished | null>(null);
  const [stopped, setStopped] = useState<{ id: string; step: number } | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  const [topSlot, setTopSlot] = useState<HTMLDivElement | null>(null);
  /** Enough map above the panel for the notices to open by themselves. */
  const [noticeRoom, setNoticeRoom] = useState(true);
  const [insets, setInsets] = useState<Insets>({ top: 0, right: 0, bottom: 0, left: 0 });

  const routes = load.state === 'done' ? load.routes : NO_ROUTES;
  const rec = useMemo(() => recommend(routes, extraMinutes), [routes, extraMinutes]);
  const roles = useMemo(() => {
    const m = new Map<string, 'comfort' | 'fast'>();
    if (rec.fastest) m.set(rec.fastest.id, 'fast');
    if (rec.comfortable) m.set(rec.comfortable.id, 'comfort'); // comfort wins when both are the same route
    return m;
  }, [rec]);
  const selected = routes.find((r) => r.id === selectedId) ?? null;
  const steps = useMemo(() => (selected ? buildSteps(selected) : []), [selected]);
  // Arrivals/seating come from the provider that produced the routes (real routes → real subway arrivals).
  const dataProvider = load.state === 'done' && load.real && routeProvider ? routeProvider : provider;
  const guiding = guideStep !== null && !!selected;
  /** The open heights the user set, as shares of the screen; null follows the content. */
  const [ownHeights, setOwnHeights] = useState(() => ({ browse: loadPanel('browse'), guide: loadPanel('guide') }));
  const use = guiding ? 'guide' : 'browse';
  const ownHeight = ownHeights[use];

  // The train the user says they boarded.
  const [trainLock, setTrainLock] = useState<{ legIndex: number; trainNo: string } | null>(null);
  const currentStep = guiding ? steps[guideStep] : undefined;
  const [busLock, setBusLock] = useState<{ key: string; vehId: string; routeId?: string } | null>(null);
  const busKey = `${selected?.id}:${currentStep?.legIndex}`;
  const rideLeg = currentStep?.kind === 'ride' ? selected?.legs[currentStep.legIndex] : undefined;
  const lockedTrain = trainLock && trainLock.legIndex === currentStep?.legIndex ? trainLock.trainNo : null;
  // While guiding, ask only for what the screen shows: the boarding step's arrivals, and on a subway
  // ride the trains to choose from. `null` asks for nothing; before guidance, every ride is listed.
  const later = isLater(search?.departAt ?? 0, now);
  // Near the stop, already on the way to it, the next vehicles are looked up for the boarding alert.
  const nextLeg = currentStep && (currentStep.kind === 'walk' || currentStep.kind === 'transfer') ? selected?.legs[currentStep.legIndex + 1] : undefined;
  const closeTo = nextLeg && isTransit(nextLeg) && nearStop(nextLeg, geo.fix) ? `${selected?.id}:${guideStep}` : null;
  const [arrivedNear, setArrivedNear] = useState<string | null>(null);
  if (closeTo && closeTo !== arrivedNear) setArrivedNear(closeTo); // stays so for this step: positions jump
  const boardAt = currentStep?.kind === 'board' ? currentStep.legIndex : nextLeg && arrivedNear === `${selected?.id}:${guideStep}` ? currentStep!.legIndex + 1 : null;
  const boardLeg = boardAt !== null && selected ? (selected.legs[boardAt] as TransitLeg) : null;
  const shownLeg = !currentStep
    ? later ? null : undefined
    : currentStep.kind === 'board' || (rideLeg?.mode === 'SUBWAY' && !lockedTrain)
      ? currentStep.legIndex
      : alertsOn() ? boardAt : null;
  const { arrivals, seating } = useTransitData(dataProvider, selected, now, shownLeg);
  const tracking = useTrainTracking(
    load.state === 'done' && load.real ? TRANSIT_API : '',
    rideLeg && isTransit(rideLeg) ? rideLeg : null,
    lockedTrain,
  );
  // Real walking geometry for the selected route (real routes only).
  const walk = useWalkPaths(load.state === 'done' && load.real ? TRANSIT_API : '', selected, search?.departAt ?? 0);
  const guideRoute = useMemo(() => (selected ? withWalkPaths(selected, walk.paths) : null), [selected, walk.paths]);
  // Stable array: the clock re-renders every second and the map redraws when this changes.
  const guideRoutes = useMemo(() => (guideRoute ? [guideRoute] : []), [guideRoute]);
  const listed = useMemo(() => routes.map((r) => (r.id === guideRoute?.id ? guideRoute : r)), [routes, guideRoute]);
  // Real track / road shapes for the lines on screen (drawing only).
  const shaped = useLaneShapes(load.state === 'done' && load.real ? TRANSIT_API : '', guiding && guideRoute ? guideRoutes : listed, [selectedId ?? '', ...roles.keys()]);
  /** The selected route along its real roads and paths, for finding the user on it. */
  const onRoads = shaped.find((r) => r.id === selected?.id) ?? guideRoute;
  const roadOf = (step: number | null) => {
    const leg = step === null ? undefined : onRoads?.legs[steps[step]?.legIndex ?? -1];
    return leg && isTransit(leg) ? leg.shape : undefined;
  };


  const crossings = useMemo(() => [...walk.paths.values()].flatMap((w) => w.crossings), [walk.paths]);
  const survey = useCrosswalks(crossings.length > 0);
  const pathLights = useMemo(() => (survey ? lightsNear(crossings, survey.lit) : null), [survey, crossings]);
  // Dots and signal queries only for crosswalks with a light; all of them if the survey cannot be read.
  const signalled = useMemo(() => (survey ? litCrossings(crossings, survey) : survey === null ? crossings : []), [survey, crossings]);
  // Pedestrian signals near the user while walking during guidance (real routes only, reference information).
  const walking = currentStep?.kind === 'walk' || currentStep?.kind === 'transfer' || currentStep?.kind === 'arrive';
  // Only the crosswalks of the walking step being shown are asked about (the daily limit is small).
  const stepAll = walking && currentStep ? walk.paths.get(currentStep.legIndex)?.crossings : undefined;
  const stepCrossings = useMemo(() => stepAll?.filter((c) => signalled.includes(c)), [stepAll, signalled]);
  const askedPoints = signalPoints(stepCrossings, geo.fix?.position);
  const signalData = useSignals(load.state === 'done' && load.real ? TRANSIT_API : '', askedPoints, guiding && walking);
  const showSignals = guiding && walking && signalData.intersections.length > 0;

  // Said on screen when a crosswalk shows "–", so the cause can be seen without a developer.
  const signalWhy =
    guiding && walking && stepCrossings && !signalData.limited && load.state === 'done' && load.real
      ? signalReasons(askedPoints, { ...signalData, asked: stepCrossings, lights: pathLights, now }, signalData.failed)
      : [];

  // How far along a bus ride the user is.
  const busAt = rideLeg?.mode === 'BUS' && rideLeg.stopList && geo.active && geo.fix ? gpsStop(rideLeg.stopList, geo.fix, now, -1, undefined, roadOf(guideStep)) : null;
  // The bus the user is on, found by riding along with it. Only when an alert needs it, and not again after it was refused.
  const [busFound, setBusFound] = useState<{ key: string; plate: string } | null>(null);
  const [busRefused, setBusRefused] = useState('');
  const findBus = rideLeg?.mode === 'BUS' && alertsOn() && busLock?.key !== busKey && busRefused !== busKey && alightRide(rideLeg, '0') ? busKey : null;
  const findingBus = useBusMatch(load.state === 'done' && load.real ? TRANSIT_API : '', guiding, findBus, rideLeg as TransitLeg | undefined, busAt, roadOf(guideStep), geo.active ? geo.fix : null, (bus) => {
    setBusLock({ key: busKey, vehId: bus.vehId, routeId: bus.routeId });
    setBusFound({ key: busKey, plate: bus.plate });
  });

  // Alerts that also arrive with the screen off: for the vehicle the user is on, or the next one at the stop.
  const vehicle = lockedTrain ?? (rideLeg?.mode === 'BUS' && busLock?.key === busKey ? busLock.vehId : null);
  const busRoute = rideLeg?.mode === 'BUS' && busLock?.key === busKey ? busLock.routeId : undefined;
  const reached = lockedTrain && tracking.state === 'ok' && 'reached' in tracking.progress ? tracking.progress.reached : (busAt?.reached ?? null);
  const awaited = useRef<{ leg: TransitLeg; ride: AlertRide } | null>(null);
  const before = awaited.current?.leg === boardLeg ? (awaited.current?.ride ?? null) : null;
  // A failed refresh says nothing about the vehicle: it is still awaited.
  const coming = !boardLeg ? null : arrivals.get(boardAt!) ? boardRide(boardLeg, arrivals.get(boardAt!), before?.vehicle ?? null, now) : before;
  if (boardLeg && coming) awaited.current = { leg: boardLeg, ride: coming };
  const comingAt = coming ? arrivals.get(boardAt!)?.vehicles.find((v) => (v.trainNo ?? v.vehId) === coming.vehicle)?.arrivalAt : undefined;
  // A vehicle nobody could tell: the time of getting off, from the last stop seen or from when the ride began.
  const clockRide = useRef({ key: '', reached: null as number | null, off: 0 });
  if (rideLeg && isTransit(rideLeg) && (clockRide.current.key !== busKey || (reached !== null && clockRide.current.reached !== reached)))
    clockRide.current = { key: busKey, reached, off: now + secondsLeft(rideLeg, reached) * 1000 };
  const offIn = Math.round((clockRide.current.off - now) / 1000);
  // By the last stop seen, so that a position lost there does not call for a second alert.
  const stopsLeft = rideLeg?.mode === 'BUS' && rideLeg.stopList && clockRide.current.reached !== null ? rideLeg.stopList.length - 1 - clockRide.current.reached : null;
  // On foot to the destination: by the clock on the server, by position here while the page is open.
  const lastWalk = currentStep?.kind === 'walk' && currentStep.legIndex === selected!.legs.length - 1;
  const [arrivedAt, setArrivedAt] = useState<string | null>(null);
  if (lastWalk && hint.arrived && arrivedAt !== selected!.id) setArrivedAt(selected!.id);
  if (!guiding && arrivedAt) setArrivedAt(null);
  const arrived = !!arrivedAt && arrivedAt === selected?.id;
  const rideAhead = (leg: TransitLeg) => {
    const next = afterRide(selected!, currentStep!.legIndex);
    const followed = vehicle ? alightRide(leg, vehicle, next, busRoute) : null;
    // One stop before, the phone has said it already.
    return followed ?? (stopsLeft !== null && stopsLeft <= 1 ? null : timedRide(leg, next.walk));
  };
  const alertFor =
    rideLeg && isTransit(rideLeg) ? rideAhead(rideLeg)
    : lastWalk && !arrived ? ARRIVE
    : coming;
  const walkLeft = lastWalk ? remainingSeconds(selected!, { legIndex: currentStep.legIndex, kind: 'walk', left: null, stops: 0, position: geo.fix?.position ?? null, elapsed: 0 }) : null;
  const rideAlert = useRideAlert({
    apiBase: TRANSIT_API,
    ready: load.state === 'done' && load.real,
    ride: alertFor,
    seconds: walkLeft ? Math.round(walkLeft.seconds) : rideLeg && isTransit(rideLeg) ? (isTimed(alertFor) ? offIn - (busAt ? 30 : timedLead(rideLeg)) : secondsLeft(rideLeg, reached)) : Math.max(0, Math.round(((comingAt || now) - now) / 1000)),
    away: rideLeg && isTransit(rideLeg) && isTimed(alertFor) ? offIn - timedLead(rideLeg) : undefined,
    better: (reached !== null && !isTimed(alertFor)) || !!walkLeft?.byPosition,
    arrived,
    hold: !!unfinished,
  });

  // Buzz once when it is time to get off (where the browser supports vibration).
  const buzzed = useRef<string | null>(null);
  useEffect(() => {
    if (tracking.state !== 'ok' || (tracking.progress.kind !== 'alight-next' && tracking.progress.kind !== 'alight-now')) return;
    const key = `${lockedTrain}:${tracking.progress.kind}`;
    if (buzzed.current === key) return;
    buzzed.current = key;
    navigator.vibrate?.(tracking.progress.kind === 'alight-now' ? [200, 100, 200] : 200);
  }, [tracking, lockedTrain]);

  useEffect(() => {
    loadKakao()
      .then((kakao) => setEngine({ kind: 'kakao', kakao }))
      .catch(async (e: unknown) => {
        setEngine({ kind: 'fallback', reason: '확인 중…' });
        setEngine({ kind: 'fallback', reason: await diagnoseKakao(e) });
      });
  }, []);

  // Real place search when Kakao is available, demo stations otherwise.
  const kakao = engine.kind === 'kakao' ? engine.kakao : null;
  const waiting = engine.kind === 'loading';
  // Read when searching: a new function for each position would search again with every step the user takes.
  const near = useRef(geo.fix?.position);
  near.current = geo.fix?.position;
  const searchPlaces = useCallback(
    async (q: string) => {
      // A place chosen in the first seconds has to be a real one too.
      const k = kakao ?? (waiting ? await loadKakao().catch(() => null) : null);
      return k ? searchKakaoPlaces(k, q, near.current) : provider.searchPlaces(q);
    },
    [kakao, waiting],
  );

  useEffect(() => {
    if (routeProvider) return; // real use starts empty: from the current location, to a place typed in
    void provider.searchPlaces('').then((p) => {
      const o = p.find((x) => x.id === 'seoul');
      const d = p.find((x) => x.id === 'jamsil');
      if (o && d) {
        setOrigin(o);
        setDefaultTo(d);
      }
    });
  }, []);

  /** Drops the search under way, so its routes cannot show up under a newer one. */
  const cancel = useRef(() => {});
  useEffect(() => {
    if (!search) return;
    let live = true;
    cancel.current = () => (live = false);
    setLoad({ state: 'loading' });
    const { origin, destination, vias, departAt } = search;
    rememberNames([origin, ...vias, destination]);
    const demo = () => provider.findRoutes(origin, destination, departAt, vias);
    (async () => {
      // With a real route source, a failure is shown as a failure: made-up routes look real.
      if (!routeProvider) return { routes: await demo(), real: false };
      const routes = await routeProvider.findRoutes(origin, destination, departAt, vias);
      if (!routes.length) throw new Error('이 구간의 대중교통 경로를 찾지 못했습니다');
      return { routes, real: true };
    })()
      .then((r) => {
        if (!live) return;
        setLoad({ state: 'done', ...r });
        setRecent((list) => withRecent(list, { places: [origin, ...vias, destination].map(toSaved), preference: preferred.current }));
      })
      .catch((e) => live && setLoad({ state: 'error', message: e instanceof Error ? e.message : '경로를 불러오지 못했습니다' }));
    return () => {
      live = false;
    };
  }, [search]);

  const here = () =>
    new Promise<Place | null>((done) => {
      if (geo.active && geo.fix && Date.now() - geo.fix.timestamp < 30_000) return done(currentLocationPlace(geo.fix.position));
      if (!navigator.geolocation) return done(null);
      navigator.geolocation.getCurrentPosition(
        (p) => done(currentLocationPlace([p.coords.latitude, p.coords.longitude])),
        () => done(null),
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
      );
    });

  /** Searches; the current location is read again each time, as an earlier one may be far away by now. */
  const started = useRef(0);
  /** `start` is waiting for the location. */
  const locating = useRef(false);
  const start = async (o: Place | null, d: Place, vias: Place[]) => {
    const n = ++started.current;
    cancel.current();
    setDetent('mid');
    setOpenError(null);
    setLoad({ state: 'loading', here: true });
    const places = [o, ...vias, d];
    locating.current = true;
    const at = places.some((p) => !p || p.id === 'current') ? await here() : null;
    if (n !== started.current) return; // another search was started meanwhile
    locating.current = false;
    const found = places.map((p) => (!p || p.id === 'current' ? at && { ...at, ...(p?.stay ? { stay: p.stay } : {}) } : p));
    // The earlier search stays: the form would otherwise lose what was typed.
    if (found.some((p) => !p)) return setLoad({ state: 'error', here: true, message: '현재 위치를 확인하지 못했습니다. 위치 권한을 켜거나 출발지를 골라 주세요.' });
    const all = found as Place[];
    setOrigin(all[0]!);
    setTab((t) => (t === 'route' ? 'result' : t)); // unless another tab was opened while locating
    setSearch({ origin: all[0]!, destination: all.at(-1)!, vias: all.slice(1, -1), departAt: Math.max(leaveAt ?? 0, Date.now()), planned: !!leaveAt && leaveAt > Date.now() });
  };

  /** `resume` goes back into that guidance once its route is found again. */
  const openSaved = async (saved: Recent, resume?: Unfinished): Promise<string | null> => {
    const n = ++started.current;
    resuming.current = null;
    if (locating.current) {
      // A search that was still waiting for the location is given up for this one.
      locating.current = false;
      setLoad({ state: 'idle' });
    }
    const from = resume && loadStart();
    const at = from ? () => Promise.resolve(currentLocationPlace(from)) : here;
    const found = await Promise.all(saved.places.map((p) => findSaved(p, searchPlaces, at)));
    if (n !== started.current) return null;
    if (found.some((p, i) => !p && 'current' in saved.places[i]!)) return '현재 위치를 확인하지 못했습니다. 위치 권한을 켜거나 출발지를 골라 주세요.';
    if (found.some((p) => !p)) return '찾지 못한 장소가 있습니다. 다시 검색해 주세요.';
    const places = found as Place[];
    const o = places[0]!;
    // A trip opened from a list, or gone on with, leaves now unless the time chosen is still to come.
    const at0 = !resume && leaveAt && leaveAt > Date.now() ? leaveAt : null;
    setLeaveAt(at0);
    cancel.current();
    resuming.current = resume ?? null;
    // Together with the preference: the routes on screen must not be taken for the resumed ones.
    setLoad({ state: 'loading' });
    setPreference(saved.preference);
    setDetent('mid');
    setTab('result');
    setOpenError(null);
    setOrigin(o);
    setSearch({ origin: o, destination: places.at(-1)!, vias: places.slice(1, -1), departAt: at0 ?? Date.now(), planned: !!at0 });
    return null;
  };
  const searchedPlaces = useMemo(() => (search ? [search.origin, ...search.vias, search.destination] : null), [search]);

  // Keep the selection on the preferred recommendation whenever inputs change.
  useEffect(() => {
    const back = resuming.current;
    if (back && routes.length) {
      resuming.current = null;
      const same = routes.find((r) => routeKey(r) === back.route);
      if (same) {
        setSelectedId(same.id);
        const list = buildSteps(same), step = Math.min(back.step, list.length - 1), { kind, legIndex } = list[step]!;
        if (kind === 'ride' && typeof back.vehicle === 'string') {
          if (same.legs[legIndex]!.mode === 'SUBWAY') setTrainLock({ legIndex, trainNo: back.vehicle });
          else setBusLock({ key: `${same.id}:${legIndex}`, vehId: back.vehicle, routeId: typeof back.busRoute === 'string' ? back.busRoute : undefined });
        }
        return startGuide(step);
      }
      setUnfinished(null);
      storeUnfinished(null);
      setLoad((l) => (l.state === 'done' ? { ...l, notice: '안내하던 경로가 지금은 없어 새로 찾은 경로를 표시합니다' } : l));
    }
    const pick = preference === 'fast' ? rec.fastest : rec.comfortable ?? rec.fastest;
    setSelectedId(pick?.id ?? null);
  }, [rec, preference]); // eslint-disable-line

  // "현재 위치" as origin: wait for the first fix.
  useEffect(() => {
    if (wantOrigin && geo.fix) {
      setWantOrigin(false);
      setOrigin(currentLocationPlace(geo.fix.position));
    }
    if (wantOrigin && (geo.status === 'denied' || geo.status === 'unsupported')) setWantOrigin(false);
  }, [wantOrigin, geo.fix, geo.status]);

  // GPS-driven step suggestions during guidance.
  useEffect(() => {
    if (!guiding || !geo.fix || !selected) return;
    // With the real roads: buses rarely follow the straight line between two stops.
    const s = trackFix(onRoads ?? selected, steps, guideStep, tracker.current, geo.fix);
    tracker.current = s.tracker;
    if (!s.offRoute && !s.arrived && guideStep >= furthest.current && movesOn(selected, steps, guideStep, s, geo.fix)) return moveOn(s.advanceTo);
    setHint({ advanceTo: s.advanceTo, offRoute: s.offRoute, arrived: s.arrived });
  }, [geo.fix]); // eslint-disable-line

  // Underground the train tells instead: it has left the station to get off at.
  const trainGone = tracking.state === 'ok' && tracking.progress.kind === 'elsewhere' && !!tracking.progress.passed;
  useEffect(() => {
    if (trainGone && rideLeg && guideStep !== null && guideStep >= furthest.current) moveOn();
  }, [trainGone]); // eslint-disable-line

  // Map padding follows the panel so routes are never hidden under it.
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el || !topSlot) return;
    const measure = () => {
      // Always: a card that grows while the panel is full would cover its handle.
      const top = Math.round(topSlot.getBoundingClientRect().bottom);
      el.parentElement!.style.setProperty('--top-h', `${top}px`);
      // A panel being dragged or covering the screen says nothing about the map's visible area.
      if (el.dataset.dragging || el.dataset.detent === 'full') return;
      const r = el.getBoundingClientRect();
      const desktop = window.matchMedia('(min-width: 900px)').matches;
      // Hardly any map left above the panel: no room for the floating button, or to frame a route in.
      // Routes are framed below the notice button, where there is one.
      const clear = !guiding && el.parentElement!.querySelector('.notice-button') ? 48 : 0;
      const covered = !desktop && r.top - top - clear < 100;
      el.parentElement!.toggleAttribute('data-covered', covered);
      // The stylesheet places the floating buttons from this.
      el.parentElement!.style.setProperty('--sheet-h', `${desktop ? 0 : Math.round(window.innerHeight - r.top)}px`);
      setNoticeRoom(desktop || r.top - top >= 180);
      if (!covered) setInsets(desktop ? { top: clear, right: 0, bottom: 0, left: Math.round(r.right) } : { top: top + clear, right: 0, bottom: Math.round(window.innerHeight - r.top), left: 0 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(topSlot);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [guiding, topSlot]);

  const { handlers: dragHandlers, go: goDetent } = useSheetDrag(sheet, setDetent, (share) => {
    setOwnHeights((h) => ({ ...h, [use]: share }));
    storePanel(use, share);
  });

  // Steps change by themselves only ahead of the furthest one shown: going back by hand stays so.
  const furthest = useRef(0);
  const [movedFrom, setMovedFrom] = useState<number | null>(null);
  const moveOn = (to = guideStep! + 1) => {
    goStep(to);
    setMovedFrom(guideStep);
    navigator.vibrate?.(60);
  };
  const startGuide = (at = 0) => {
    furthest.current = at;
    setMovedFrom(null);
    tracker.current = initialTracker;
    setHint({});
    setGuideStep(at);
    setStopped(null);
    setUnfinished(null);
    setDetent('mid');
    geo.start();
  };
  const endGuide = useCallback(() => {
    // Ended before the last step: the route offers to go on from there.
    if (selected && guideStep !== null) setStopped(guideStep < steps.length - 1 ? { id: selected.id, step: guideStep } : null);
    storeUnfinished(null);
    setGuideStep(null);
    setTrainLock(null);
    setBusLock(null);
    setBusFound(null);
    setBusRefused('');
    setHint({});
    setFollow(false);
    geo.stop();
  }, [geo, selected, guideStep, steps]);
  const goStep = (i: number) => {
    const target = Math.max(0, Math.min(steps.length - 1, i));
    setGuideStep(target);
    furthest.current = Math.max(furthest.current, target);
    setMovedFrom(null);
    tracker.current = initialTracker;
    setHint({});
    setFollow(false);
  };
  const reroute = () => {
    if (!geo.fix || !search) return;
    const here = currentLocationPlace(geo.fix.position);
    endGuide();
    setLeaveAt(null);
    setTab('result');
    setOrigin(here);
    // Waypoints already passed are not searched again.
    const at = currentStep?.legIndex ?? 0;
    const vias = search.vias.filter((v) => (selected?.legs.findIndex((l) => l.to === v) ?? -1) >= at);
    setSearch({ origin: here, destination: search.destination, vias, departAt: Date.now() });
  };

  useWakeLock(guiding);
  useEffect(() => storeRecent(recent), [recent]);
  useEffect(() => {
    if (!guiding || !search || !selected) return;
    const places = [search.origin, ...search.vias, search.destination];
    storeUnfinished(
      { places: places.map(toSaved), preference, route: routeKey(selected), step: guideStep, steps: steps.length, at: Date.now(), ...(vehicle ? { vehicle } : {}), ...(busRoute ? { busRoute } : {}) },
      places.find((p) => p.id === 'current')?.position,
    );
  }, [guiding, search, selected, guideStep, steps, preference, vehicle, busRoute]);

  const showing = load.state === 'done';
  // A new screen or step starts at its top.
  useEffect(() => {
    sheet.current?.querySelector('.sheet-body')?.scrollTo(0, 0);
  }, [guideStep, search, tab]);
  // Back: guidance → results → search; the other tabs → results when there are some.
  const other = tab === 'saved' || tab === 'account';
  useBackLevel(guiding || (other && search) ? 2 : tab !== 'route' ? 1 : 0, () => {
    if (guiding) endGuide();
    else setTab(other && search ? 'result' : 'route');
  });
  // Not the demo search: it does not know Kakao's ids.
  const nameSearch = engine.kind === 'loading' ? undefined : kakao && searchPlaces;
  // Only what is on this screen.
  const names = usePlaceNames(tab === 'route' && !guiding ? [...(unfinished?.places ?? []), ...recent.flatMap((r) => r.places)] : [], nameSearch);
  const goOnAt = stopped && stopped.id === selected?.id ? stopped.step : 0;
  const openRecent = async (r: Recent, resume?: Unfinished) => {
    setOpenError(null);
    setOpening(placesKey(r.places));
    const failed = await openSaved(r, resume).catch(() => '장소를 찾지 못했습니다. 다시 검색해 주세요.');
    setOpening('');
    if (failed) setOpenError(failed);
  };

  const focusLeg = guiding ? steps[guideStep]?.legIndex ?? null : null;
  const departAt = search?.departAt ?? now;
  const realRoutes = load.state === 'done' && load.real;

  const about = (
      <details className="about">
      <summary>데이터 안내</summary>
      <ul>
        <li>
          {load.state !== 'done'
            ? '경로를 검색하면 어떤 데이터가 실제이고 예시인지 여기에 표시합니다.'
            : realRoutes
            ? '경로는 ODsay의 실제 데이터이고, 걸리는 시간은 예상입니다. 도착 정보는 서울시 지하철과 서울·경기 버스의 실시간 정보입니다. 혼잡도는 지하철은 서울교통공사 통계(1~8호선, 요일·30분 단위, 34%면 좌석이 거의 다 참), 곧 탈 버스는 실시간 정보입니다. 정보가 없는 구간은 비교에서 빼고 "일부 구간"으로 표시합니다. 칸별 혼잡도는 서울교통공사가 2026년 8~10월에 4호선 진접~사당에서 잰 값의 구간별, 평일/주말별, 시간대별 평균입니다. 다른 노선은 공개된 칸별 자료가 없어 표시하지 않습니다. 하차역의 계단, 에스컬레이터, 엘리베이터 앞 문(1~8호선)은 서울교통공사 빠른하차정보를 씁니다. 지하철 시간표는 1~9호선은 서울교통공사(2026-09-01 기준), 나머지 노선과 여기에 없는 역은 국토교통부(TAGO) 자료입니다. 조회한 역만 저장해 다시 씁니다. 버스 첫차, 막차, 배차 간격은 서울특별시 자료입니다. 서울의 신호 있는 횡단보도 위치와 보행등 유무는 서울특별시 자치구 횡단보도 정보(2026-03-20)를 씁니다. 버스 도착 정보는 서울특별시와 경기도 자료이고, 인천은 제공하지 않습니다. 도착 정보를 받지 못하면 "정보 없음"으로 표시합니다.'
            : '경로, 혼잡도, 도착, 칸별 좌석은 모두 만들어 낸 예시이고 실제 노선이 아닙니다.'}
        </li>
        <li>
          {engine.kind === 'kakao'
            ? '지도와 장소 검색은 카카오맵의 실제 데이터입니다.'
            : `지도는 OpenStreetMap을 쓰고, 장소 검색은 예시 역 19곳만 지원합니다. (카카오맵 ${engine.kind === 'fallback' ? `연결 실패: ${engine.reason}` : '미연결'})`}
        </li>
        <li>지도의 도보 점선은 고른 경로만 표시합니다. ODsay 보행 경로로 실제 길을 그리고, 횡단보도 구간은 지도의 횡단보도가 보이게 선을 비웁니다. 받지 못한 구간은 직선으로 그립니다.</li>
        <li>실제 대중교통 경로는 ‘카카오맵에서 실제 경로 보기’에서 확인해 주세요.</li>
        <li>혼잡도 정보가 없는 경로는 ‘편하게’ 추천에서 빠집니다.</li>
        <li>좌석은 노약자석과 임산부석을 뺀 일반석 기준입니다. 앉을 수 있다고 보장하지는 않습니다.</li>
        <li>현재 위치에서 출발하면, 끊긴 안내를 이어갈 수 있도록 출발한 위치를 안내하는 동안에만 이 탭에 보관합니다. 안내를 끝내거나 탭을 닫으면 지웁니다. 그 밖의 위치는 저장하지 않습니다. 4호선 칸 추천(베타)은 추천이 한 칸에 몰리지 않도록, 타는 역과 방향, 10분 단위 시각별로 칸마다 안내한 횟수만 서버에 기록합니다. 누가 어디로 가는지는 저장하지 않고, 기록한 횟수는 탑승 시각 한 시간 뒤부터 지웁니다. 길 안내 알림을 켜면 알림을 받을 브라우저 주소와 탈 차량 또는 탄 차량, 타거나 내릴 정류장 이름, 내린 뒤 걸을 방향을 서버에 저장하고, 알림을 보내거나 안내를 마치면 지웁니다. 알림은 Google, Apple, Mozilla, Microsoft의 알림 서비스를 거쳐 암호화해 보냅니다. 최근 검색과 하던 안내(검색어, 장소 ID, 단계)는 이 기기에만 저장합니다. ‘모두 지우기’와 ‘안내 종료’로 지울 수 있습니다. 최근 검색과 저장한 경로의 장소 이름은 저장하지 않아서, 화면에 보일 때 검색어로 다시 찾습니다. 회원가입하면 아이디와 비밀번호(복원할 수 없게 변환한 값), 연결한 카카오 회원번호와 Google 계정 번호를 저장합니다. 비밀번호 찾기용 이메일을 넣으면 그 주소도 저장하고, 메일은 Resend를 통해 보냅니다. 경로를 저장하면 경로 이름과 장소 검색어, 장소 ID를 저장합니다. 모두 ‘계정 삭제’로 지울 수 있습니다. 경로와 보행 길을 찾을 때는 출발지와 도착지 좌표를, 안내 중 걷는 단계에서는 신호를 조회하려고 앞쪽 횡단보도 좌표를 서버로 보냅니다. 지도와 장소 검색을 쓰면 보이는 영역과 검색 기준점이 카카오에 전달됩니다. 카카오맵을 쓸 수 없을 때는 OpenStreetMap에 전달됩니다.</li>
      </ul>
    </details>
  );

  const flag = load.state === 'done' && !realRoutes && (
    <span className="demo-flag" title="경로, 혼잡도, 도착, 좌석은 모두 만들어 낸 예시입니다">
      예시 데이터
    </span>
  );

  return (
    <TopSlotContext.Provider value={topSlot}>
    <div className={`app ${guiding ? 'guiding' : ''} ${collapsed ? 'collapsed' : ''} ${detent === 'full' ? 'full' : ''}`}>
      <MapView
        engine={engine}
        routes={shaped}
        crossings={crossings}
        signalCrossings={signalled}
        walkPending={walk.status === 'loading'}
        selectedId={selectedId}
        roles={roles}
        focusLeg={focusLeg}
        origin={search?.origin ?? null}
        destination={search?.destination ?? null}
        vias={search?.vias ?? NO_VIAS}
        fix={geo.fix}
        follow={follow}
        insets={insets}
        onSelect={(id) => {
          if (guiding) return;
          setSelectedId(id);
          setTab('result');
        }}
        signals={stepCrossings ? { ...signalData, asked: stepCrossings, lights: pathLights, now } : undefined}
        onFollowChange={setFollow}
      />

      <div ref={setTopSlot} className="top-slot" />
      {/* Kept while guiding, only out of sight, so that what was closed stays closed. */}
      {TRANSIT_API && (
        <div hidden={guiding}>
          <Notice apiBase={TRANSIT_API} auto={!guiding && tab === 'route' && noticeRoom} />
        </div>
      )}

      <button
        className={`locate ${follow ? 'on' : ''}`}
        aria-pressed={follow}
        aria-label="내 위치 따라가기"
        onClick={() => {
          if (!geo.active) geo.start();
          setFollow(true);
        }}
      >
        <Icon name="locate" size={24} />
      </button>

      <main
        ref={sheet}
        data-detent={detent}
        data-own={ownHeight === null ? undefined : ''}
        style={{ '--own-h': ownHeight ?? undefined } as CSSProperties}
        onFocus={(e) => {
          // Typing a place needs room for the suggestions and the keyboard.
          if (e.target instanceof HTMLInputElement && !window.matchMedia('(min-width: 900px)').matches) setDetent('full');
        }}
        className="sheet" aria-label={guiding ? '길 안내' : '경로 찾기'}>
        <div className="sheet-top" {...dragHandlers}>
        {guiding ? (
          <header ref={setHeadSlot} className="topbar" />
        ) : (
          <header className="topbar">
            <span className="brand">
              <img src="/icon.svg" alt="" width="26" height="26" />
              틈<small>TEUM</small>
            </span>
            {flag}
          </header>
        )}
        <button
          className="sheet-handle"
          aria-expanded={!collapsed}
          aria-controls="sheet-body"
          onClick={() => goDetent(collapsed ? 'mid' : 'folded')}
        >
          <span aria-hidden="true" />
          <span className="sr-only">{collapsed ? '패널 펼치기' : '패널 접기'}</span>
          {collapsed && !guiding && tab === 'result' && selected && (
            <span className="collapsed-summary">
              {mins(selected.duration)}분 · {roles.get(selected.id) === 'fast' ? '가장 빠르게' : roles.get(selected.id) === 'comfort' ? '편하게' : '다른 경로'}
            </span>
          )}
        </button>
        {guiding && (
          <button className="ghost small guide-end" onClick={endGuide}>
            안내 종료
          </button>
        )}
        </div>
        <div id="sheet-body" className="sheet-body" hidden={collapsed}>
          {guiding && selected ? (
            <GuidePanel
              headSlot={headSlot}
              flag={flag}
              route={selected}
              road={roadOf(guideStep)}
              steps={steps}
              step={guideStep}
              arrivals={arrivals}
              seating={seating}
              now={now}
              geo={geo}
              hint={hint}
              signalsShown={showSignals}
              signalsLimited={signalData.limited}
              signalWhy={signalWhy}
              walk={{
                loading: walk.status === 'loading',
                path: currentStep ? walk.paths.get(currentStep.legIndex) : undefined,
              }}
              train={{
                tracking,
                trainNo: lockedTrain,
              }}
              apiBase={realRoutes ? TRANSIT_API : ''}
              onPickTrain={(trainNo) => {
                if (!currentStep) return;
                // From the boarding step, choosing a train also moves on to the ride.
                if (currentStep.kind === 'board') goStep(guideStep! + 1);
                setTrainLock({ legIndex: currentStep.legIndex, trainNo });
              }}
              onForgetTrain={() => setTrainLock(null)}
              busId={busLock?.key === busKey ? busLock.vehId : null}
              onForgetBus={() => {
                setBusLock(null);
                setBusRefused(busKey);
              }}
              busFound={busFound?.key === busKey ? busFound.plate : null}
              findingBus={findingBus}
              onPickBus={(vehId, routeId) => {
                if (!currentStep) return;
                setBusFound(null);
                setBusLock({ key: busKey, vehId, routeId });
                if (currentStep.kind === 'board') goStep(guideStep! + 1);
              }}
              onStep={goStep}
              movedFrom={movedFrom}
              alert={realRoutes ? rideAlert : null}
              waitingFor={coming?.label ?? null}
              nearBoarding={boardAt !== null}
              onToggleGps={() => (geo.active ? geo.stop() : geo.start())}
              onReroute={reroute}
              onEnd={endGuide}
            />
          ) : (
            <>
              {TRANSIT_API && <SavedRoutes apiBase={TRANSIT_API} tab={tab} onTab={setTab} places={searchedPlaces} preference={preference} saveSlot={saveSlot} onOpen={openSaved} search={nameSearch} />}
              {/* Hidden, not removed: what was typed stays while another tab is open. */}
              <div className="tab-pane" hidden={tab !== 'route'}>
              {/* It stays until the guidance is back, so a failed try can be repeated. */}
              {unfinished && (
                <section className="unfinished" aria-label="하던 안내">
                  <p>
                    <strong>안내가 중간에 끊겼습니다</strong>
                    <small>
                      {placesLabel(unfinished.places, names)} · {unfinished.step + 1}/{unfinished.steps}단계
                    </small>
                  </p>
                  <button
                    className="primary small"
                    disabled={!!opening}
                    onClick={() => void openRecent(unfinished, unfinished)}
                  >
                    {opening === placesKey(unfinished.places) ? '찾는 중…' : '이어서 안내'}
                  </button>
                  <button
                    className="icon-button"
                    aria-label="하던 안내 지우기"
                    onClick={() => {
                      storeUnfinished(null);
                      setUnfinished(null);
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </section>
              )}
              <SearchForm
                search={searchPlaces}
                origin={origin}
                destination={search?.destination ?? defaultTo}
                vias={search?.vias ?? NO_VIAS}
                preference={preference}
                leaveAt={leaveAt}
                onLeaveAt={setLeaveAt}
                locating={wantOrigin}
                onSearch={(o, d, vias) => {
                  (document.activeElement as HTMLElement | null)?.blur();
                  resuming.current = null;
                  setUnfinished(null);
                  storeUnfinished(null);
                  void start(o, d, vias);
                }}
                onUseLocation={() => {
                  setWantOrigin(true);
                  geo.start();
                }}
                onPreference={setPreference}
              />
              {(geo.status === 'denied' || geo.status === 'unsupported') && (
                <p className="note">현재 위치를 쓸 수 없습니다. 출발지를 직접 골라 주세요.</p>
              )}
              {openError && <p className="error" role="alert">{openError}</p>}
              {recent.length > 0 && (
                <section className="recent" aria-label="최근 검색">
                  <header>
                    <h2>최근 검색</h2>
                    <button type="button" className="link-small" onClick={() => setRecent([])}>
                      모두 지우기
                    </button>
                  </header>
                  <ul>
                    {recent.map((r) => (
                      <li key={placesKey(r.places)}>
                        <button type="button" disabled={!!opening} onClick={() => void openRecent(r)}>
                          <Icon name="history" />
                          <span>{opening === placesKey(r.places) ? '장소를 다시 찾는 중…' : placesLabel(r.places, names)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {load.state === 'idle' && !recent.length && <p className="note">목적지만 넣으면 현재 위치에서 편한 길과 빠른 길을 비교합니다</p>}
              {/* Still here only while the current location is read, or when it was not found. */}
              {load.state === 'loading' && load.here && <p className="loading">현재 위치를 확인하는 중…</p>}
              {load.state === 'error' && load.here && <p className="error" role="alert">{load.message}</p>}
              {about}
              </div>
              <div className="tab-pane" hidden={tab !== 'result'}>
              {search && searchedPlaces ? (
                <TripBar
                  places={searchedPlaces}
                  leaveAt={search.planned ? search.departAt : null}
                  preference={preference}
                  extraMinutes={extraMinutes}
                  asideRef={setSaveSlot}
                  onEdit={() => setTab('route')}
                  onPreference={setPreference}
                  onExtraMinutes={setExtraMinutes}
                />
              ) : (
                <section className="no-result">
                  <p>아직 찾은 경로가 없습니다</p>
                  <button type="button" className="primary" onClick={() => setTab('route')}>
                    홈으로 가기
                  </button>
                </section>
              )}
              {search && load.state === 'loading' && <p className="loading">경로를 찾는 중…</p>}
              {load.state === 'error' && (
                <p className="error" role="alert">
                  {load.message}
                  {search && !load.here && (
                    <>
                      <br />
                      <button type="button" className="link-small" onClick={() => setSearch({ ...search, departAt: Math.max(search.departAt, Date.now()) })}>
                        다시 시도
                      </button>
                      {' · '}
                      <a href={kakaoTransitLink(search.origin, search.destination)} target="_blank" rel="noreferrer">
                        카카오맵에서 길찾기
                      </a>
                    </>
                  )}
                </p>
              )}
              {showing && later && <p className="note">고른 시각의 통계와 평소 배차 간격으로 계산했습니다. 첫차와 막차는 안내의 시간표에서 확인해 주세요.</p>}
              {showing && load.notice && <p className="note">{load.notice}</p>}
              {showing && (
                <RouteList
                  routes={routes}
                  extraMinutes={extraMinutes}
                  selectedId={selectedId}
                  departAt={departAt}
                  arrivals={arrivals}
                  now={now}
                  later={later}
                  onSelect={setSelectedId}
                />
              )}
              {selected && showing && realRoutes && <RideAlertRow alert={rideAlert} />}
              {selected && showing && walk.missing && (
                <p className="note"><Icon name="alert" size={16} /> 도보 경로 일부를 받지 못해 점선을 직선으로 그렸습니다. 실제 길과 횡단보도로 걸어 주세요.</p>
              )}
              {selected && showing && (
                <RouteDetail
                  route={selected}
                  arrivals={arrivals}
                  seating={seating}
                  now={now}
                  later={later}
                  apiBase={realRoutes ? TRANSIT_API : null}
                  realRouteLink={search ? kakaoTransitLink(search.origin, search.destination) : null}
                />
              )}
              {showing && realRoutes && (
                <p className="odsay">
                  powered by{' '}
                  <a href="https://www.odsay.com" target="_blank" rel="noreferrer">
                    www.ODsay.com
                  </a>
                </p>
              )}
              {about}
              {tab === 'result' && selected && showing && (
                <div className="start-bar">
                  <button className="primary wide" onClick={() => startGuide(goOnAt)}>
                    {goOnAt > 0 ? `안내 이어가기 · ${goOnAt + 1}단계부터` : `${mins(selected.duration)}분 경로로 안내 시작`}
                  </button>
                </div>
              )}
              </div>
            </>
          )}
        </div>
        {!guiding && (
          <nav className="sheet-tabs" aria-label="메뉴">
            {TABS.filter(([id]) => TRANSIT_API || id === 'route' || id === 'result').map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => {
                  setTab(id);
                  if (collapsed) setDetent('mid');
                }}
              >
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d={icon} />
                </svg>
                {label}
              </button>
            ))}
          </nav>
        )}
      </main>
    </div>
    </TopSlotContext.Provider>
  );
}
