// ==========================================
// CONFIGURATION
// ==========================================
const FIREBASE_DB_URL = 'https://kill-tracker-e3083-default-rtdb.firebaseio.com';
const FIREBASE_API_KEY = 'AIzaSyCs65B8IwKAqLxbTuDGPjV_-uX9bVUJeTM';
const FIREBASE_AUTH_BASE = 'https://identitytoolkit.googleapis.com/v1';
const FIREBASE_TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
const DEBUG_GAME_EVENTS = true;

let firebaseAuthState = null;
let firebaseAuthPromise = null;
const FIREBASE_TOKEN_STORAGE_KEY = 'overwolf_firebase_anonymous_refresh_token';

function readStoredFirebaseRefreshToken() {
    try { return localStorage.getItem(FIREBASE_TOKEN_STORAGE_KEY); }
    catch (_) { return null; }
}

function storeFirebaseRefreshToken(token) {
    try { if (token) localStorage.setItem(FIREBASE_TOKEN_STORAGE_KEY, token); } catch (_) {}
}

function clearStoredFirebaseRefreshToken() {
    try { localStorage.removeItem(FIREBASE_TOKEN_STORAGE_KEY); } catch (_) {}
}

function summarizeFirebasePath(url) {
    try {
        const parsed = new URL(url);
        return parsed.pathname.replace(/\.json$/, '');
    } catch (_) {
        return String(url);
    }
}

async function createAnonymousFirebaseSession() {
    clearStoredFirebaseRefreshToken();
    const response = await fetch(`${FIREBASE_AUTH_BASE}/accounts:signUp?key=${FIREBASE_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnSecureToken: true })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.idToken || !data.refreshToken) {
        throw new Error(data.error?.message || `Anonymous Firebase sign-in failed (${response.status})`);
    }
    storeFirebaseRefreshToken(data.refreshToken);
    firebaseAuthState = {
        idToken: data.idToken,
        refreshToken: data.refreshToken,
        localId: data.localId || null,
        expiresAt: Date.now() + (Number(data.expiresIn) || 3600) * 1000
    };
    return firebaseAuthState.idToken;
}

async function refreshAnonymousFirebaseSession(refreshToken) {
    const response = await fetch(`${FIREBASE_TOKEN_URL}?key=${FIREBASE_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }).toString()
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id_token || !data.refresh_token) {
        throw new Error(data.error?.message || `Firebase token refresh failed (${response.status})`);
    }
    storeFirebaseRefreshToken(data.refresh_token);
    firebaseAuthState = {
        idToken: data.id_token,
        refreshToken: data.refresh_token,
        localId: data.user_id || firebaseAuthState?.localId || null,
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000
    };
    return firebaseAuthState.idToken;
}

async function getFirebaseIdToken(forceRefresh = false) {
    if (!forceRefresh && firebaseAuthState?.idToken && firebaseAuthState.expiresAt > Date.now() + 60_000) {
        return firebaseAuthState.idToken;
    }
    if (firebaseAuthPromise && !forceRefresh) return firebaseAuthPromise;

    firebaseAuthPromise = (async () => {
        const refreshToken = firebaseAuthState?.refreshToken || readStoredFirebaseRefreshToken();
        if (refreshToken && !forceRefresh) {
            try {
                return await refreshAnonymousFirebaseSession(refreshToken);
            } catch (error) {
                clearStoredFirebaseRefreshToken();
                firebaseAuthState = null;
            }
        }
        return await createAnonymousFirebaseSession();
    })();
    try {
        return await firebaseAuthPromise;
    } finally {
        firebaseAuthPromise = null;
    }
}

async function firebaseFetch(url, options = {}) {
    let token = await getFirebaseIdToken();
    const makeRequest = (idToken) => {
        const authedUrl = new URL(url);
        authedUrl.searchParams.set('auth', idToken);
        return fetch(authedUrl.toString(), options);
    };

    let response = await makeRequest(token);
    if (response.status === 401) {
        clearStoredFirebaseRefreshToken();
        firebaseAuthState = null;
        token = await getFirebaseIdToken(true);
        response = await makeRequest(token);
    }

    if (!response.ok) {
        let errorBody = '';
        try { errorBody = await response.clone().text(); } catch (_) {}
        console.error('[Firebase] Request failed:', {
            status: response.status,
            method: options.method || 'GET',
            url,
            error: errorBody.slice(0, 1500) || '(empty response body)'
        });
    } else {
        const method = (options.method || 'GET').toUpperCase();
        if (DEBUG_GAME_EVENTS && method !== 'GET') {
            let parsedBody = options.body;
            if (typeof options.body === 'string') {
                try { parsedBody = JSON.parse(options.body); } catch (_) {}
            }
            console.log(`[Firebase Write] ${method} ${summarizeFirebasePath(url)}`, parsedBody);
        }
    }
    return response;
}

const GAME_IDS = {
    ROCKET_LEAGUE: 10798,
    RAINBOW_SIX_SIEGE: 10826,
    MARVEL_RIVALS: 24890,
    OVERWATCH: 10844,
    VALORANT: 21640,
    COUNTER_STRIKE_2: 22730,
    FORTNITE: 21216,
    APEX_LEGENDS: 21566,
    DEADLOCK: 24482
};

const GAME_DISPLAY_NAMES = {
    [GAME_IDS.ROCKET_LEAGUE]: 'Rocket League',
    [GAME_IDS.RAINBOW_SIX_SIEGE]: 'Rainbow Six Siege',
    [GAME_IDS.MARVEL_RIVALS]: 'Marvel Rivals',
    [GAME_IDS.OVERWATCH]: 'Overwatch',
    [GAME_IDS.VALORANT]: 'VALORANT',
    [GAME_IDS.COUNTER_STRIKE_2]: 'Counter-Strike 2',
    [GAME_IDS.FORTNITE]: 'Fortnite',
    [GAME_IDS.APEX_LEGENDS]: 'Apex Legends',
    [GAME_IDS.DEADLOCK]: 'Deadlock'
};

const GAME_LEADERBOARD_KEYS = {
    [GAME_IDS.ROCKET_LEAGUE]: '1795835003256',
    [GAME_IDS.RAINBOW_SIX_SIEGE]: '1795834922680',
    [GAME_IDS.MARVEL_RIVALS]: '302447573',
    [GAME_IDS.OVERWATCH]: '1924424556',
    [GAME_IDS.VALORANT]: '2087886850',
    [GAME_IDS.COUNTER_STRIKE_2]: '2059673656',
    [GAME_IDS.DEADLOCK]: '1814926670',
    [GAME_IDS.FORTNITE]: '1405013164',
    [GAME_IDS.APEX_LEGENDS]: '897121551'
};

const GAME_NAME_ALIASES = {
    'rocket league': 'rocket league',
    'rainbow six siege': 'rainbow six siege',
    'rainbow 6 siege': 'rainbow six siege',
    'rainbox 6 siege': 'rainbow six siege',
    'r6': 'rainbow six siege',
    'r6 siege': 'rainbow six siege',
    'marvel rivals': 'marvel rivals',
    'overwatch': 'overwatch',
    'overwatch 2': 'overwatch',
    'valorant': 'valorant',
    'counter-strike 2': 'counter-strike 2',
    'counter strike 2': 'counter-strike 2',
    'cs2': 'counter-strike 2',
    'fortnite': 'fortnite',
    'apex legends': 'apex legends',
    'deadlock': 'deadlock'
};

function normalizeGameTitle(title) {
    const cleaned = String(title || '').trim().toLowerCase();
    return GAME_NAME_ALIASES[cleaned] || cleaned;
}

const VALORANT_AGENT_NAMES = {
    clay: 'Raze', pandemic: 'Viper', wraith: 'Omen', hunter: 'Sova', thorne: 'Sage',
    phoenix: 'Phoenix', wushu: 'Jett', gumshoe: 'Cypher', sarge: 'Brimstone', breach: 'Breach',
    vampire: 'Reyna', killjoy: 'Killjoy', guide: 'Skye', stealth: 'Yoru', rift: 'Astra',
    grenadier: 'KAY/O', deadeye: 'Chamber', sprinter: 'Neon', bountyhunter: 'Fade',
    mage: 'Harbor', aggrobot: 'Gekko', cable: 'Deadlock', sequoia: 'Iso', smonk: 'Clove',
    nox: 'Vyse', cashew: 'Tejo', iris: 'Miks', terra: 'Waylay', pine: 'Veto', paprika: 'Hush'
};

const IGNORED_CHARACTER_PLACEHOLDERS = new Set(['unknown', 'none', 'null', 'unselected', 'n/a', 'tbd', 'undefined']);

function isValidCharacterName(value) {
    const clean = String(value || '').trim();
    if (!clean) return false;
    return !IGNORED_CHARACTER_PLACEHOLDERS.has(clean.toLowerCase());
}

function safeParseJson(raw) {
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch (_) { return raw; }
}

function toFiniteNumber(val, fallback = null) {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(String(val).replace(/,/g, '').trim());
    return Number.isFinite(n) ? n : fallback;
}

let currentLeaderboardKey = '302447573';
let registeredGameId = null;

let userAccountCache = {};
let userCacheLoaded = false;

let isPracticeMode = false;
let isMatchActive = false;
let isMatchEnded = false;
let matchResultRecorded = false;
let latestTeamScore = null;
let latestEnemyScore = null;
let latestLocalTeam = null;

let previousKills = {};
let previousGoals = {};
let previousDemolishes = {};
let previousCharacters = {};
let previousMVPs = {};
let rlStatsCache = {};
let fortnitePlayerName = null;
let previousFortniteKills = 0;
let fortniteTeammates = new Set();
let fortniteRoster = new Map();

let rlLocalPlayerName = null;
let r6LocalPlayerName = null;
let r6CurrentRound = 1;
let r6PendingHeadshot = false;
let r6QualifyingElimsByPlayer = {};
let r6PlayerStats = {};

let activeRoster = new Set();
let rosterCheckTimer = null;
let challengeEvalQueue = Promise.resolve();

async function cacheUserGameAccounts(forceReload = false) {
    if (userCacheLoaded && !forceReload) return;
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/users.json`);
        if (!res.ok) return;
        const users = await res.json();
        if (!users) return;

        const nextCache = {};
        for (const userObj of Object.values(users)) {
            if (!userObj || !userObj.leaderboardName) continue;
            const leaderboardName = String(userObj.leaderboardName).trim();
            const accounts = userObj.gameAccounts || {};

            for (const [gameTitle, gameUsername] of Object.entries(accounts)) {
                if (gameUsername && String(gameUsername).trim() !== '') {
                    const normalizedGame = normalizeGameTitle(gameTitle);
                    const key = `${normalizedGame}_${String(gameUsername).trim().toLowerCase()}`;
                    nextCache[key] = leaderboardName;
                }
            }
        }
        userAccountCache = nextCache;
        userCacheLoaded = true;
    } catch (err) {
        console.warn('[Cache] Could not load user accounts mapping:', err);
    }
}

function resolveLeaderboardName(rawName) {
    if (!rawName) return null;
    const cleanName = String(rawName).trim();
    const lowerName = cleanName.toLowerCase();

    const currentGameName = GAME_DISPLAY_NAMES[Number(registeredGameId)] || '';
    if (currentGameName) {
        const gameSpecificKey = `${normalizeGameTitle(currentGameName)}_${lowerName}`;
        if (userAccountCache[gameSpecificKey]) {
            return userAccountCache[gameSpecificKey];
        }
    }
    return cleanName;
}

function rowMatchesPlayer(row, rawOrResolvedName) {
    if (!row || !rawOrResolvedName) return false;
    const raw = String(rawOrResolvedName).trim().toLowerCase();
    const gameUsername = String(row[3] || '').trim().toLowerCase();
    if (gameUsername && gameUsername === raw) return true;

    const resolved = String(resolveLeaderboardName(rawOrResolvedName) || '').trim().toLowerCase();
    const leaderboardName = String(row[2] || '').trim().toLowerCase();
    return Boolean(resolved && leaderboardName && resolved === leaderboardName);
}

let sessionCounterQueue = Promise.resolve();

function incrementSessionCounter(fieldPath, incrementAmount = 1) {
    sessionCounterQueue = sessionCounterQueue.then(async () => {
        try {
            const res = await firebaseFetch(`${FIREBASE_DB_URL}/session/${fieldPath}.json`);
            if (!res.ok) throw new Error(`Session read failed: ${res.status}`);
            const currentValue = Number(await res.json()) || 0;
            const newValue = currentValue + incrementAmount;

            await firebaseFetch(`${FIREBASE_DB_URL}/session/${fieldPath}.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newValue)
            });
        } catch (error) {
            console.error(`Error updating session/${fieldPath}:`, error);
        }
    });
    return sessionCounterQueue;
}

async function recordMatchOutcome(outcome) {
    if (isPracticeMode || matchResultRecorded) return;
    if (outcome !== 'win' && outcome !== 'loss') return;
    matchResultRecorded = true;

    const field = outcome === 'win' ? 'wins' : 'losses';
    await incrementSessionCounter(field, 1);
    if (registeredGameId === GAME_IDS.FORTNITE) {
        await incrementSessionCounter(`fortnite/${field}`, 1);
    }
}

function parseOutcomeValue(rawVal) {
    if (rawVal === undefined || rawVal === null || rawVal === '') return null;
    if (typeof rawVal === 'object') {
        const candidate = rawVal.result ?? rawVal.outcome ?? rawVal.status ?? rawVal.match_outcome ?? rawVal.winner ?? rawVal.is_winner;
        if (candidate !== undefined) return parseOutcomeValue(candidate);
        if (rawVal.team_score !== undefined && rawVal.enemy_score !== undefined) {
            const ts = Number(rawVal.team_score);
            const es = Number(rawVal.enemy_score);
            if (Number.isFinite(ts) && Number.isFinite(es) && ts !== es) return ts > es ? 'win' : 'loss';
        }
        return null;
    }
    const str = String(rawVal).trim().toLowerCase();
    if (['win', 'won', 'victory', '1st', 'winner', 'true'].includes(str)) return 'win';
    if (['loss', 'lose', 'lost', 'defeat', 'loser', 'false'].includes(str)) return 'loss';
    return null;
}

async function updateCurrentGameInSessionSheet(gameKey) {
    const gameId = Object.keys(GAME_LEADERBOARD_KEYS).find(id => GAME_LEADERBOARD_KEYS[id] === String(gameKey));
    const gameName = GAME_DISPLAY_NAMES[Number(gameId)] || String(gameKey);
    try {
        await firebaseFetch(`${FIREBASE_DB_URL}/session.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                activeGameId: String(gameKey),
                activeGameName: gameName,
                gameTitle: gameName,
                gameSheetId: String(gameKey)
            })
        });
    } catch (error) {
        console.error('Could not update active game in Firebase:', error);
    }
}

function scheduleChallengeEvaluation() {
    challengeEvalQueue = challengeEvalQueue.then(async () => {
        try {
            const [challengesRes, usersRes, boardsRes, telemRes] = await Promise.all([
                firebaseFetch(`${FIREBASE_DB_URL}/challenges.json`),
                firebaseFetch(`${FIREBASE_DB_URL}/users.json`),
                firebaseFetch(`${FIREBASE_DB_URL}/leaderboards.json`),
                firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry.json`)
            ]);
            if (!challengesRes.ok) return;

            const challenges = (await challengesRes.json()) || {};
            const users = usersRes.ok ? ((await usersRes.json()) || {}) : {};
            const boards = boardsRes.ok ? ((await boardsRes.json()) || {}) : {};
            const telemetryByGame = telemRes.ok ? ((await telemRes.json()) || {}) : {};
            const now = Date.now();

            const computeUserElims = (gameAccounts) => {
                let total = 0;
                for (const [gTitle, uname] of Object.entries(gameAccounts || {})) {
                    if (!uname) continue;
                    const cleanU = String(uname).trim().toLowerCase();
                    const normTitle = normalizeGameTitle(gTitle);
                    const board = Object.values(boards).find(
                        b => normalizeGameTitle(b?.name) === normTitle
                    );
                    const rows = Array.isArray(board?.rows) ? board.rows : [];
                    for (const r of rows) {
                        if (r && String(r[3] || '').trim().toLowerCase() === cleanU) {
                            total += Number(r[1]) || 0;
                        }
                    }
                }
                return total;
            };

            const getUserTelem = (userRec) => {
                let best = null;
                for (const [gTitle, rawU] of Object.entries(userRec?.gameAccounts || {})) {
                    const cleanU = String(rawU || '').trim().toLowerCase();
                    if (!cleanU) continue;
                    const normTitle = normalizeGameTitle(gTitle);
                    const boardEntry = Object.entries(boards).find(
                        ([, b]) => normalizeGameTitle(b?.name) === normTitle
                    );
                    const bId = boardEntry ? boardEntry[0] : null;
                    const safeKey = cleanU.replace(/[.#$\[\]\/]/g, '_');
                    const gTelem = bId && telemetryByGame[bId] ? telemetryByGame[bId] : null;
                    const entry = gTelem?.[safeKey] || Object.values(gTelem || {}).find(
                        t => String(t?.gameUsername || '').trim().toLowerCase() === cleanU
                    );
                    if (entry && (!best || Number(entry.updatedAt || 0) > Number(best.updatedAt || 0))) {
                        best = entry;
                    }
                }
                return best;
            };

            for (const [challengeId, challenge] of Object.entries(challenges)) {
                if (!challenge || ['completed', 'failed', 'denied', 'abandoned', 'expired'].includes(challenge.status)) {
                    continue;
                }

                const participants = challenge.participants || {};
                const updates = {};
                let changed = false;

                const goalElims = Math.max(1, Number(challenge.eliminations) || 1);
                const reqAssists = Math.max(0, Number(challenge.assists) || 0);
                const reqSaves = Math.max(0, Number(challenge.saves) || 0);
                const reqShots = Math.max(0, Number(challenge.shots) || 0);
                const reqWeaponType = String(challenge.weaponType || challenge.weapon_type || '').trim().toLowerCase();
                const reqHeadshot = Boolean(challenge.headshot);
                const maxRounds = challenge.maxRounds !== null && challenge.maxRounds !== undefined && challenge.maxRounds !== ''
                    ? Math.max(1, Number(challenge.maxRounds))
                    : null;

                const maxDeaths = challenge.maxDeaths !== null && challenge.maxDeaths !== undefined && challenge.maxDeaths !== ''
                    ? Number(challenge.maxDeaths)
                    : null;
                const reqChar = challenge.mode === 'individual'
                    ? String(challenge.characterRequirement || '').trim().toLowerCase()
                    : '';

                for (const [pKey, pData] of Object.entries(participants)) {
                    if (!pData || pData.status !== 'active') continue;
                    const userRec = users[pKey] || Object.values(users).find(
                        u => u && (u.uid === pKey || u.recordKey === pKey || `discord_${u.discordId}` === pKey)
                    );
                    if (!userRec) continue;

                    const telem = getUserTelem(userRec);
                    const acceptedAt = Number(pData.acceptedAt || challenge.startedAt || challenge.createdAt || 0);
                    const telemFresh = telem && Number(telem.updatedAt || 0) >= acceptedAt - 2000;

                    let progress = 0;
                    if (reqWeaponType || reqHeadshot) {
                        const qualElims = Number(telemFresh ? (telem.qualifyingElims ?? pData.qualifyingElims ?? 0) : (pData.qualifyingElims ?? 0)) || 0;
                        const startQual = Number(pData.startingQualifyingElims ?? qualElims);
                        progress = Math.max(0, qualElims - startQual);
                    } else {
                        const totalElims = computeUserElims(userRec.gameAccounts);
                        const startElims = Number(pData.startingEliminations ?? totalElims);
                        progress = Math.max(0, totalElims - startElims);
                    }

                    const curAssists = telemFresh ? (Number(telem.assists) || 0) : (Number(pData.assists) || 0);
                    const startAssists = Number(pData.startingAssists ?? curAssists);
                    const assistsProgress = Math.max(0, curAssists - startAssists);

                    const curSaves = telemFresh ? (Number(telem.saves) || 0) : (Number(pData.saves) || 0);
                    const startSaves = Number(pData.startingSaves ?? curSaves);
                    const savesProgress = Math.max(0, curSaves - startSaves);

                    const curShots = telemFresh ? (Number(telem.shots) || 0) : (Number(pData.shots) || 0);
                    const startShots = Number(pData.startingShots ?? curShots);
                    const shotsProgress = Math.max(0, curShots - startShots);

                    const curRound = telemFresh ? (Number(telem.round) || 1) : (Number(pData.currentRound) || 1);
                    const startRound = Number(pData.startingRound ?? curRound);
                    const roundsElapsed = Math.max(1, curRound - startRound + 1);

                    const currentDeaths = telemFresh ? (Number(telem.deaths) || 0) : (Number(pData.deaths) || 0);
                    const startDeaths = Number(pData.startingDeaths ?? (telemFresh ? currentDeaths : 0));
                    const deathsSinceStart = Math.max(0, currentDeaths - startDeaths);

                    if (pData.startingDeaths === undefined && telemFresh) {
                        updates[`participants/${pKey}/startingDeaths`] = startDeaths;
                        changed = true;
                    }
                    if (reqAssists > 0 && pData.startingAssists === undefined && telemFresh) {
                        updates[`participants/${pKey}/startingAssists`] = startAssists;
                        changed = true;
                    }
                    if (reqSaves > 0 && pData.startingSaves === undefined && telemFresh) {
                        updates[`participants/${pKey}/startingSaves`] = startSaves;
                        changed = true;
                    }
                    if (reqShots > 0 && pData.startingShots === undefined && telemFresh) {
                        updates[`participants/${pKey}/startingShots`] = startShots;
                        changed = true;
                    }

                    if (reqAssists > 0 && assistsProgress !== Number(pData.assistsProgress || 0)) {
                        updates[`participants/${pKey}/assistsProgress`] = assistsProgress;
                        updates[`participants/${pKey}/assists`] = assistsProgress;
                        changed = true;
                    }
                    if (reqSaves > 0 && savesProgress !== Number(pData.savesProgress || 0)) {
                        updates[`participants/${pKey}/savesProgress`] = savesProgress;
                        updates[`participants/${pKey}/saves`] = savesProgress;
                        changed = true;
                    }
                    if (reqShots > 0 && shotsProgress !== Number(pData.shotsProgress || 0)) {
                        updates[`participants/${pKey}/shotsProgress`] = shotsProgress;
                        updates[`participants/${pKey}/shots`] = shotsProgress;
                        changed = true;
                    }

                    if (progress !== Number(pData.progress || 0)) {
                        updates[`participants/${pKey}/progress`] = progress;
                        updates[`participants/${pKey}/updatedAt`] = now;
                        changed = true;
                    }

                    if (deathsSinceStart !== Number(pData.deaths || 0)) {
                        updates[`participants/${pKey}/deaths`] = deathsSinceStart;
                        updates[`participants/${pKey}/updatedAt`] = now;
                        changed = true;
                    }

                    let failedReason = null;
                    if (reqChar && telemFresh && isValidCharacterName(telem.character)) {
                        const played = String(telem.character).trim().toLowerCase();
                        if (played !== reqChar) {
                            failedReason = `Played ${telem.character} instead of ${challenge.characterRequirement}`;
                        }
                    }
                    if (!failedReason && maxDeaths !== null && Number.isFinite(maxDeaths) && deathsSinceStart > maxDeaths) {
                        failedReason = `Exceeded max deaths (${deathsSinceStart}/${maxDeaths})`;
                    }
                    if (!failedReason && maxRounds !== null && roundsElapsed > maxRounds && progress < goalElims) {
                        failedReason = `Exceeded round limit (${roundsElapsed}/${maxRounds} rounds)`;
                    }
                    if (!failedReason && Number(pData.deadline) && now > Number(pData.deadline) && progress < goalElims) {
                        failedReason = 'Time limit expired';
                    }

                    const objectivesMet =
                        progress >= goalElims &&
                        assistsProgress >= reqAssists &&
                        savesProgress >= reqSaves &&
                        shotsProgress >= reqShots &&
                        (maxRounds === null || roundsElapsed <= maxRounds);

                    if (!failedReason && challenge.requireMatchEnd && telem && Number(telem.matchEndedAt || 0) > acceptedAt && telem.matchActive === false && !objectivesMet) {
                        failedReason = 'Match ended before completing challenge';
                    }

                    if (failedReason) {
                        updates[`participants/${pKey}/status`] = 'failed';
                        updates[`participants/${pKey}/failReason`] = failedReason;
                        updates[`participants/${pKey}/updatedAt`] = now;
                        changed = true;
                    } else if (objectivesMet) {
                        updates[`participants/${pKey}/status`] = 'completed';
                        updates[`participants/${pKey}/completedAt`] = now;
                        updates[`participants/${pKey}/updatedAt`] = now;
                        changed = true;

                        if (!pData.pointsAwarded) {
                            updates[`participants/${pKey}/pointsAwarded`] = true;
                            const targetUserKey = userRec.recordKey || pKey;
                            const reward = Number(challenge.rewardPoints) || 0;
                            const wagerBonus = challenge.mode === '1v1' && challenge.wagerEscrowed ? (Number(challenge.wagerPoints) || 0) * 2 : 0;
                            const totalAward = reward + wagerBonus;
                            if (totalAward > 0) {
                                const ptsRes = await firebaseFetch(`${FIREBASE_DB_URL}/users/${targetUserKey}/challengePoints.json`);
                                const curPts = ptsRes.ok ? (Number(await ptsRes.json()) || 0) : 0;
                                await firebaseFetch(`${FIREBASE_DB_URL}/users/${targetUserKey}/challengePoints.json`, {
                                    method: 'PUT',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify(curPts + totalAward)
                                });
                            }
                        }
                    }
                }

                const mergedParticipants = { ...participants };
                for (const [k, v] of Object.entries(updates)) {
                    const m = k.match(/^participants\/([^/]+)\/(.+)$/);
                    if (m) mergedParticipants[m[1]] = { ...(mergedParticipants[m[1]] || {}), [m[2]]: v };
                }

                const pValues = Object.values(mergedParticipants);
                const anyCompleted = pValues.some(p => p.status === 'completed');
                const anyPendingOrActive = pValues.some(p => ['pending', 'active', 'waiting'].includes(p.status));

                if (challenge.mode === '1v1' && anyCompleted) {
                    const winnerEntry = Object.entries(mergedParticipants).find(([, p]) => p.status === 'completed');
                    updates.status = 'completed';
                    updates.winnerId = winnerEntry ? winnerEntry[0] : '';
                    updates.completedAt = now;
                    for (const [otherKey, otherP] of Object.entries(mergedParticipants)) {
                        if (otherP.status === 'active') {
                            updates[`participants/${otherKey}/status`] = 'failed';
                            updates[`participants/${otherKey}/failReason`] = 'Opponent finished first';
                            updates[`participants/${otherKey}/updatedAt`] = now;
                        }
                    }
                    changed = true;
                } else if (!anyPendingOrActive && pValues.length > 0) {
                    if (anyCompleted) {
                        updates.status = 'completed';
                        updates.completedAt = now;
                    } else if (pValues.some(p => p.status === 'failed')) {
                        updates.status = 'failed';
                        updates.failedAt = now;
                    }
                    changed = true;
                }

                if (changed) {
                    await firebaseFetch(`${FIREBASE_DB_URL}/challenges/${challengeId}.json`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(updates)
                    });
                }
            }
        } catch (err) {
            console.warn('[Challenges] Evaluation error:', err);
        }
    });
    return challengeEvalQueue;
}

async function markGameTelemetryMatchEnded() {
    try {
        const response = await firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}.json`);
        if (!response.ok) return;
        const telemetry = (await response.json()) || {};
        const endedAt = Date.now();
        if (Object.keys(telemetry).length > 0) {
            await Promise.all(Object.keys(telemetry).map((playerKey) =>
                firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}/${playerKey}.json`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ matchActive: false, matchEndedAt: endedAt })
                })
            ));
        } else {
            await firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}/_matchStatus.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ matchActive: false, matchEndedAt: endedAt, updatedAt: endedAt })
            });
        }
        scheduleChallengeEvaluation();
    } catch (error) {
        console.warn('[Telemetry] Could not mark match as ended:', error);
    }
}

async function markGameTelemetryMatchStarted() {
    try {
        const startedAt = Date.now();
        const response = await firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}.json`);
        const telemetry = response.ok ? ((await response.json()) || {}) : {};
        const playerKeys = Object.keys(telemetry).filter(k => k !== '_matchStatus');
        if (playerKeys.length > 0) {
            await Promise.all(playerKeys.map((playerKey) =>
                firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}/${playerKey}.json`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ matchActive: true, matchStartedAt: startedAt })
                })
            ));
        } else {
            await firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}/_matchStatus.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ matchActive: true, matchStartedAt: startedAt, updatedAt: startedAt })
            });
        }
    } catch (_) {}
}

async function writePlayerTelemetry(playerName, kills, deaths, characterName, mvps, extra = {}) {
    if (!playerName || !currentLeaderboardKey) return;
    await cacheUserGameAccounts();
    try {
        const rowsRes = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = rowsRes.ok ? await rowsRes.json() : null;
        if (!Array.isArray(rows)) {
            if (DEBUG_GAME_EVENTS) {
                console.warn(`[Firebase Skip] Telemetry skipped on lb=${currentLeaderboardKey}: rows is not an array for "${playerName}"`);
            }
            return;
        }
        const matched = rows.find(row => rowMatchesPlayer(row, playerName));
        if (!matched) {
            if (DEBUG_GAME_EVENTS) {
                console.warn(`[Firebase Skip] Telemetry skipped on lb=${currentLeaderboardKey}: no matching row for "${playerName}"`);
            }
            return;
        }
        const username = String(matched[3] || matched[2]).trim();
        const safeName = username.toLowerCase().replace(/[.#$\[\]\/]/g, '_');
        const matchedGameId = Object.keys(GAME_LEADERBOARD_KEYS).find(id => GAME_LEADERBOARD_KEYS[id] === String(currentLeaderboardKey));
        const validCharacter = isValidCharacterName(characterName) ? String(characterName).trim() : '';
        const payload = {
            gameId: String(currentLeaderboardKey),
            gameName: GAME_DISPLAY_NAMES[Number(matchedGameId)] || '',
            gameUsername: username,
            eliminations: Number.isFinite(Number(kills)) ? Number(kills) : 0,
            deaths: Number.isFinite(Number(deaths)) ? Number(deaths) : 0,
            character: validCharacter,
            mvps: Number.isFinite(Number(mvps)) ? Number(mvps) : 0,
            assists: Number.isFinite(Number(extra.assists)) ? Number(extra.assists) : 0,
            saves: Number.isFinite(Number(extra.saves)) ? Number(extra.saves) : 0,
            shots: Number.isFinite(Number(extra.shots)) ? Number(extra.shots) : 0,
            score: Number.isFinite(Number(extra.score)) ? Number(extra.score) : 0,
            round: Number.isFinite(Number(extra.round)) ? Number(extra.round) : r6CurrentRound,
            qualifyingElims: Number.isFinite(Number(extra.qualifyingElims))
                ? Number(extra.qualifyingElims)
                : (r6QualifyingElimsByPlayer[safeName] || 0),
            matchActive: Boolean(isMatchActive || (!isMatchEnded && registeredGameId !== null)),
            updatedAt: Date.now()
        };
        await firebaseFetch(`${FIREBASE_DB_URL}/gameTelemetry/${currentLeaderboardKey}/${safeName}.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        scheduleChallengeEvaluation();
    } catch (error) {
        console.warn(`[Telemetry] Could not write stats for ${playerName}:`, error);
    }
}

async function incrementKillInSheet(playerName, incrementAmount) {
    if (!incrementAmount || incrementAmount <= 0) return;
    await cacheUserGameAccounts();
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = await res.json();
        if (!Array.isArray(rows)) {
            if (DEBUG_GAME_EVENTS) {
                console.warn(`[Firebase Skip] Kill increment skipped on lb=${currentLeaderboardKey}: rows is not an array for "${playerName}"`);
            }
            return;
        }

        let targetRowIndex = -1;
        let currentKills = 0;

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (!row) continue;

            if (rowMatchesPlayer(row, playerName)) {
                targetRowIndex = i;
                currentKills = Number(row[1]) || 0;
                break;
            }
        }

        if (targetRowIndex === -1) {
            if (DEBUG_GAME_EVENTS) {
                console.warn(`[Firebase Skip] Kill increment skipped on lb=${currentLeaderboardKey}: no matching row for "${playerName}"`);
            }
            return;
        }

        const newTotalKills = currentKills + incrementAmount;
        rows[targetRowIndex][1] = newTotalKills;

        await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${targetRowIndex}/1.json`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newTotalKills)
        });

        await updatePlacementsInFirebase(rows);
        await incrementSessionCounter('eliminations', incrementAmount);
        if (registeredGameId === GAME_IDS.FORTNITE) {
            await incrementSessionCounter('fortnite/eliminations', incrementAmount);
        }
        scheduleChallengeEvaluation();
    } catch (error) {
        console.error('Error updating kills in Firebase:', error);
    }
}

async function updatePlacementsInFirebase(rows) {
    if (!rows || rows.length === 0) return;
    try {
        const scoredRows = rows.map((row, idx) => ({
            index: idx,
            name: row ? row[2] : '',
            kills: row ? (Number(row[1]) || 0) : 0
        })).filter(r => r.name && r.name.trim() !== '');

        scoredRows.sort((a, b) => b.kills - a.kills);

        let currentRank = 1;
        for (let i = 0; i < scoredRows.length; i++) {
            if (i > 0 && scoredRows[i].kills < scoredRows[i - 1].kills) {
                currentRank = i + 1;
            }
            const originalIdx = scoredRows[i].index;
            await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${originalIdx}/6.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(currentRank)
            });
        }
    } catch (error) {
        console.error('Error updating placements in Firebase:', error);
    }
}

async function updatePlayerMatchDisplay(playerName, displayValue) {
    if (displayValue === undefined || displayValue === null || displayValue === '') return;
    await cacheUserGameAccounts();
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return;

        let targetRowIndex = -1;
        for (let i = 0; i < rows.length; i++) {
            if (rowMatchesPlayer(rows[i], playerName)) {
                targetRowIndex = i;
                break;
            }
        }

        if (targetRowIndex !== -1) {
            await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${targetRowIndex}/4.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(displayValue)
            });
        }
    } catch (error) {
        console.error('Error updating match display in Firebase:', error);
    }
}

async function clearMatchDisplayInSheet() {
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return;

        for (let i = 0; i < rows.length; i++) {
            if (rows[i] && rows[i][2]) {
                await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${i}/4.json`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify('')
                });
            }
        }
    } catch (error) {
        console.error('Error clearing match display values in Firebase:', error);
    }
}

async function setRecognizedPlayerOnline(playerName) {
    if (!playerName || !currentLeaderboardKey) return;
    await cacheUserGameAccounts();
    const resolved = resolveLeaderboardName(playerName) || playerName;
    activeRoster.add(resolved);
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = res.ok ? await res.json() : null;
        if (!Array.isArray(rows)) return;

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (!row || !row[2]) continue;
            if (rowMatchesPlayer(row, playerName) && row[5] !== true) {
                rows[i][5] = true;
                await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${i}/5.json`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(true)
                });
            }
        }
    } catch (error) {
        console.warn('[Presence] Could not set player online:', error);
    }
}

async function checkRosterPresence(currentRosterSet) {
    await cacheUserGameAccounts();
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return;

        const normalizedRoster = new Set();
        for (const entry of currentRosterSet) {
            if (!entry) continue;
            normalizedRoster.add(String(entry).trim().toLowerCase());
            const resolved = resolveLeaderboardName(entry);
            if (resolved) normalizedRoster.add(String(resolved).trim().toLowerCase());
        }

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            if (!row || !row[2]) continue;

            const lbName = String(row[2] || '').trim().toLowerCase();
            const gameUser = String(row[3] || '').trim().toLowerCase();
            const isInGame = normalizedRoster.has(lbName) || (gameUser && normalizedRoster.has(gameUser));

            await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows/${i}/5.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(isInGame)
            });
        }
    } catch (error) {
        console.error('Error checking roster presence in Firebase:', error);
    }
}

function scheduleRosterCheck() {
    if (rosterCheckTimer) clearTimeout(rosterCheckTimer);
    rosterCheckTimer = setTimeout(() => {
        if (activeRoster.size > 0) {
            checkRosterPresence(activeRoster);
        }
    }, 3000);
}

function extractRocketLeagueStats(obj = {}) {
    const parsed = safeParseJson(obj);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
        goals: toFiniteNumber(parsed.goals ?? parsed.goal, null),
        demolishes: toFiniteNumber(parsed.demolishes ?? parsed.demos ?? parsed.demolition, null),
        assists: toFiniteNumber(parsed.assists ?? parsed.goal_assists ?? parsed.assists_count, null),
        saves: toFiniteNumber(parsed.saves ?? parsed.save ?? parsed.saves_count, null),
        shots: toFiniteNumber(parsed.shots ?? parsed.shots_on_goal ?? parsed.shotsOnGoal ?? parsed.shots_count, null),
        score: toFiniteNumber(parsed.score ?? parsed.points, null)
    };
}

async function applyRocketLeaguePlayerStats(rawPlayerName, rawStats = {}) {
    if (!rawPlayerName) return;
    await cacheUserGameAccounts();
    const resolvedPlayerName = resolveLeaderboardName(rawPlayerName);
    await setRecognizedPlayerOnline(rawPlayerName);

    const parsedStats = extractRocketLeagueStats(rawStats);
    const prev = rlStatsCache[resolvedPlayerName] || {
        goals: 0,
        demolishes: 0,
        assists: 0,
        saves: 0,
        shots: 0,
        score: 0,
        initializedElims: false
    };

    const nextGoals = parsedStats.goals !== null ? parsedStats.goals : prev.goals;
    const nextDemos = parsedStats.demolishes !== null ? parsedStats.demolishes : prev.demolishes;
    const combinedElims = nextGoals + nextDemos;

    if (!prev.initializedElims) {
        prev.initializedElims = true;
        if (previousKills[resolvedPlayerName] === undefined) {
            previousKills[resolvedPlayerName] = combinedElims;
        }
    } else if (combinedElims > (previousKills[resolvedPlayerName] ?? 0)) {
        const delta = combinedElims - (previousKills[resolvedPlayerName] ?? 0);
        previousKills[resolvedPlayerName] = combinedElims;
        await incrementKillInSheet(rawPlayerName, delta);
    } else {
        previousKills[resolvedPlayerName] = combinedElims;
    }

    const nextAssists = parsedStats.assists !== null ? parsedStats.assists : prev.assists;
    const nextSaves = parsedStats.saves !== null ? parsedStats.saves : prev.saves;
    const nextShots = parsedStats.shots !== null ? parsedStats.shots : prev.shots;
    const nextScore = parsedStats.score !== null ? parsedStats.score : prev.score;

    rlStatsCache[resolvedPlayerName] = {
        goals: nextGoals,
        demolishes: nextDemos,
        assists: nextAssists,
        saves: nextSaves,
        shots: nextShots,
        score: nextScore,
        initializedElims: true
    };

    const scoreDisplay = `Score: ${Number(nextScore || 0).toLocaleString()}`;
    if (scoreDisplay !== previousCharacters[resolvedPlayerName]) {
        previousCharacters[resolvedPlayerName] = scoreDisplay;
        await updatePlayerMatchDisplay(rawPlayerName, scoreDisplay);
    }

    await writePlayerTelemetry(rawPlayerName, combinedElims, 0, scoreDisplay, 0, {
        assists: nextAssists,
        saves: nextSaves,
        shots: nextShots,
        score: nextScore
    });
}

function updateFortniteRoster(matchInfo) {
    for (const [key, value] of Object.entries(matchInfo || {})) {
        if (!/^roster_\d+$/.test(key)) continue;
        const player = typeof value === 'string' ? JSON.parse(value) : value;
        if (player && typeof player === 'object') {
            fortniteRoster.set(key, player);
            writePlayerTelemetry(player.player, player.kills, player.deaths, '', 0);
        }
    }
    const rosterPlayers = [...fortniteRoster.values()];
    const localPlayer = rosterPlayers.find(player => [true, 1, '1', 'true'].includes(
        typeof player.is_local === 'string' ? player.is_local.toLowerCase() : player.is_local
    ));
    if (!localPlayer || localPlayer.team_id === undefined) return;

    fortnitePlayerName = localPlayer.player || fortnitePlayerName;
    const localTeamId = String(localPlayer.team_id);
    const teammates = rosterPlayers
        .filter(player => String(player.team_id) === localTeamId && player.player)
        .map(player => player.player);
    fortniteTeammates = new Set(teammates);

    for (const teammate of teammates) {
        activeRoster.add(resolveLeaderboardName(teammate) || teammate);
    }
    scheduleRosterCheck();
}

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function processFortniteMessageFeed(message) {
    if (typeof message !== 'string') return;
    await cacheUserGameAccounts();
    try {
        const res = await firebaseFetch(`${FIREBASE_DB_URL}/leaderboards/${currentLeaderboardKey}/rows.json`);
        const rows = await res.json();
        if (!Array.isArray(rows)) return;

        const gameUsernames = [...new Set(rows.filter(Boolean).map(row => String(row[3] || '').trim()).filter(Boolean))]
            .sort((a, b) => b.length - a.length);
        const leaderboardNames = [...new Set(rows.filter(Boolean).map(row => String(row[2] || '').trim()).filter(Boolean))]
            .sort((a, b) => b.length - a.length);

        const findMentionedName = candidates => candidates.find(username => {
            const startRegex = new RegExp(`^${escapeRegExp(username)}(?:\\b|\\s|$)`, 'i');
            return startRegex.test(message);
        }) || null;
        const matchedUser = findMentionedName(gameUsernames) || findMentionedName(leaderboardNames);
        if (!matchedUser) return;

        const localResolved = resolveLeaderboardName(fortnitePlayerName);
        const matchedResolved = resolveLeaderboardName(matchedUser);
        if (localResolved && matchedResolved.toLowerCase() === localResolved.toLowerCase()) return;
        await incrementKillInSheet(matchedUser, 1);
    } catch (error) {
        console.error('Error processing Fortnite message feed:', error);
    }
}

function processFortniteKillTotal(value) {
    if (value === undefined || value === null || value === '') return;
    const currentKills = Number(value);
    if (!Number.isFinite(currentKills) || currentKills < 0) return;
    if (currentKills < previousFortniteKills) {
        previousFortniteKills = currentKills;
        return;
    }
    const delta = currentKills - previousFortniteKills;
    if (delta === 0 || !fortnitePlayerName) return;
    previousFortniteKills = currentKills;
    incrementKillInSheet(fortnitePlayerName, delta);
}

async function recordSiegeElimination(playerName, eventData = {}) {
    const targetPlayer = playerName || r6LocalPlayerName;
    if (!targetPlayer) {
        if (DEBUG_GAME_EVENTS) {
            console.warn('[Firebase Skip] Siege elimination skipped: no local/target player name captured yet');
        }
        return;
    }
    await incrementKillInSheet(targetPlayer, 1);

    try {
        const [challengesRes] = await Promise.all([
            firebaseFetch(`${FIREBASE_DB_URL}/challenges.json`)
        ]);
        const challenges = challengesRes.ok ? ((await challengesRes.json()) || {}) : {};

        let parsed = eventData;
        if (typeof eventData === 'string') {
            try { parsed = JSON.parse(eventData); } catch (_) { parsed = { raw: eventData }; }
        }
        const evWeapon = String(parsed?.weapon_type || parsed?.weaponType || parsed?.weapon || '').trim().toLowerCase();
        const isHeadshot = Boolean(
            r6PendingHeadshot ||
            parsed?.headshot === true ||
            parsed?.is_headshot === true ||
            String(parsed?.headshot || '').toLowerCase() === 'true'
        );
        r6PendingHeadshot = false;

        const safeKey = String(targetPlayer).trim().toLowerCase().replace(/[.#$\[\]\/]/g, '_');
        let qualifiesForAny = false;

        for (const ch of Object.values(challenges)) {
            if (!ch || ['completed', 'failed', 'denied', 'abandoned', 'expired'].includes(ch.status)) continue;
            const reqWeapon = String(ch.weaponType || ch.weapon_type || '').trim().toLowerCase();
            const reqHs = Boolean(ch.headshot);
            if (!reqWeapon && !reqHs) continue;

            const weaponOk = !reqWeapon || (evWeapon && evWeapon === reqWeapon);
            const hsOk = !reqHs || isHeadshot;
            if (weaponOk && hsOk) {
                qualifiesForAny = true;
            }
        }

        if (qualifiesForAny) {
            r6QualifyingElimsByPlayer[safeKey] = (r6QualifyingElimsByPlayer[safeKey] || 0) + 1;
            const curStats = r6PlayerStats[safeKey] || {};
            writePlayerTelemetry(
                targetPlayer,
                curStats.kills ?? 0,
                curStats.deaths ?? 0,
                curStats.character ?? '',
                curStats.mvps ?? 0,
                { qualifyingElims: r6QualifyingElimsByPlayer[safeKey], round: r6CurrentRound }
            );
        }
    } catch (_) {}
}

async function processMatchInfo(matchInfo) {
    if (isPracticeMode || !matchInfo) return;
    const parsedMatchInfo = safeParseJson(matchInfo);
    if (!parsedMatchInfo || typeof parsedMatchInfo !== 'object') return;
    await cacheUserGameAccounts();
    let newPlayerDiscovered = false;

    const directOutcome = parseOutcomeValue(
        parsedMatchInfo.match_outcome ?? parsedMatchInfo.outcome ?? parsedMatchInfo.result ?? parsedMatchInfo.winner ?? parsedMatchInfo.victory
    );
    if (directOutcome) {
        recordMatchOutcome(directOutcome);
    }

    if (parsedMatchInfo.team_score !== undefined) latestTeamScore = Number(parsedMatchInfo.team_score);
    if (parsedMatchInfo.enemy_score !== undefined) latestEnemyScore = Number(parsedMatchInfo.enemy_score);
    if (parsedMatchInfo.team !== undefined) latestLocalTeam = String(parsedMatchInfo.team).trim();

    if (registeredGameId === GAME_IDS.ROCKET_LEAGUE) {
        if (parsedMatchInfo.team1_score !== undefined) latestTeamScore = Number(parsedMatchInfo.team1_score);
        if (parsedMatchInfo.team2_score !== undefined) latestEnemyScore = Number(parsedMatchInfo.team2_score);

        const maybeLocalName = parsedMatchInfo.player_name || parsedMatchInfo.name || parsedMatchInfo.nickname;
        if (maybeLocalName && typeof maybeLocalName === 'string') {
            rlLocalPlayerName = maybeLocalName.trim();
            await applyRocketLeaguePlayerStats(rlLocalPlayerName, parsedMatchInfo);
        } else if (rlLocalPlayerName) {
            const hasStatKeys = ['goals', 'goal', 'demolishes', 'demos', 'assists', 'goal_assists', 'saves', 'save', 'shots', 'shots_on_goal', 'score']
                .some(k => parsedMatchInfo[k] !== undefined);
            if (hasStatKeys) {
                await applyRocketLeaguePlayerStats(rlLocalPlayerName, parsedMatchInfo);
            }
        }
    }

    for (const key in parsedMatchInfo) {
        if (key.includes('roster') || key.includes('scoreboard') || /^player\d+$/i.test(key)) {
            try {
                const rosterData = safeParseJson(parsedMatchInfo[key]);
                if (!rosterData || typeof rosterData !== 'object' || Array.isArray(rosterData)) continue;

                const rawPlayerName = rosterData.name || rosterData.player_name || rosterData.nickname || rosterData.username || rosterData.user_name || rosterData.player;
                if (!rawPlayerName) continue;
                const resolvedPlayerName = resolveLeaderboardName(rawPlayerName);

                const isLocalRl = rosterData.local === 1 || rosterData.local === true || String(rosterData.local).toLowerCase() === 'true';
                if (registeredGameId === GAME_IDS.ROCKET_LEAGUE && isLocalRl) {
                    rlLocalPlayerName = String(rawPlayerName).trim();
                }

                if (!activeRoster.has(resolvedPlayerName)) {
                    activeRoster.add(resolvedPlayerName);
                    newPlayerDiscovered = true;
                }

                if (registeredGameId === GAME_IDS.ROCKET_LEAGUE) {
                    await applyRocketLeaguePlayerStats(String(rawPlayerName).trim(), rosterData);
                    continue;
                }

                const currentDeaths = Number(rosterData.deaths);
                const currentMVPs = Number(rosterData.mvps ?? rosterData.mvp);
                let characterName = rosterData.hero_name || rosterData.character_name || rosterData.character || rosterData.operator;

                const currentKills = Number(rosterData.kills);
                if (Number.isFinite(currentKills) && previousKills[resolvedPlayerName] !== undefined) {
                    if (currentKills > previousKills[resolvedPlayerName]) {
                        const delta = currentKills - previousKills[resolvedPlayerName];
                        incrementKillInSheet(rawPlayerName, delta);
                    }
                }
                if (Number.isFinite(currentKills)) previousKills[resolvedPlayerName] = currentKills;

                if (currentLeaderboardKey === '2059673656' && Number.isFinite(currentMVPs)) {
                    if (previousMVPs[resolvedPlayerName] !== currentMVPs) {
                        previousMVPs[resolvedPlayerName] = currentMVPs;
                        updatePlayerMatchDisplay(rawPlayerName, `MVPs: ${currentMVPs}`);
                    }
                }

                if (currentLeaderboardKey === '2087886850' && isValidCharacterName(characterName)) {
                    const agentCodename = characterName.replace(/_PC_C$/i, '').toLowerCase();
                    characterName = VALORANT_AGENT_NAMES[agentCodename] || characterName;
                }

                const cleanValidCharacter = isValidCharacterName(characterName) ? String(characterName).trim() : '';
                const safeKey = String(rawPlayerName).trim().toLowerCase().replace(/[.#$\[\]\/]/g, '_');
                r6PlayerStats[safeKey] = {
                    kills: Number.isFinite(currentKills) ? currentKills : 0,
                    deaths: Number.isFinite(currentDeaths) ? currentDeaths : 0,
                    character: cleanValidCharacter,
                    mvps: Number.isFinite(currentMVPs) ? currentMVPs : 0
                };

                writePlayerTelemetry(rawPlayerName, currentKills, currentDeaths, cleanValidCharacter, currentMVPs, {
                    round: r6CurrentRound
                });

                if (cleanValidCharacter && cleanValidCharacter !== previousCharacters[resolvedPlayerName]) {
                    previousCharacters[resolvedPlayerName] = cleanValidCharacter;
                    updatePlayerMatchDisplay(rawPlayerName, cleanValidCharacter);
                }
            } catch (e) {}
        }
    }
    if (newPlayerDiscovered) scheduleRosterCheck();
}

function handleInfoUpdate(update) {
    if (!update) return;
    if (DEBUG_GAME_EVENTS) {
        console.log(`[Game Info] gameId=${registeredGameId} lb=${currentLeaderboardKey} feature="${update.feature || ''}" key="${update.key || ''}"`, {
            value: update.value,
            infoKeys: update.info ? Object.keys(update.info) : []
        });
    }
    const info = safeParseJson(update.info) || {};
    if (registeredGameId === GAME_IDS.FORTNITE) {
        const playerInfo = info.me || {};
        fortnitePlayerName = playerInfo.name || (update.feature === 'me' && update.key === 'name' ? update.value : fortnitePlayerName);
        updateFortniteRoster(info.match_info);
        const killTotal = (info.match_info && info.match_info.kills) ?? (info.kill && info.kill.kills);
        processFortniteKillTotal(killTotal);

        const fnRank = Number(info.rank?.rank ?? info.match_info?.rank ?? (update.feature === 'rank' ? update.value : NaN));
        if (Number.isFinite(fnRank) && fnRank > 0) {
            recordMatchOutcome(fnRank === 1 ? 'win' : 'loss');
        }
    }

    if (registeredGameId === GAME_IDS.ROCKET_LEAGUE) {
        const detectedRlName = info.me?.name || info.game_info?.player_name || info.stats?.player_name || info.stats?.name ||
            (update.key === 'name' || update.key === 'player_name' ? update.value : null);
        if (detectedRlName && typeof detectedRlName === 'string') {
            rlLocalPlayerName = detectedRlName.trim();
            setRecognizedPlayerOnline(rlLocalPlayerName);
        }
        if (update.feature === 'stats' && update.key && rlLocalPlayerName) {
            applyRocketLeaguePlayerStats(rlLocalPlayerName, { [update.key]: update.value });
        }
    }

    if (registeredGameId === GAME_IDS.RAINBOW_SIX_SIEGE) {
        const roundVal = Number(info.match_info?.round_number ?? info.game_info?.round_number ?? (update.key === 'round_number' ? update.value : NaN));
        if (Number.isFinite(roundVal) && roundVal > 0) {
            r6CurrentRound = roundVal;
        }
        const detectedName = info.game_info?.player_name || info.match_info?.player_name;
        if (detectedName) r6LocalPlayerName = detectedName;
    }

    if (info.game_info) {
        const gOutcome = parseOutcomeValue(
            info.game_info.match_outcome ?? info.game_info.outcome ?? info.game_info.result ?? info.game_info.winner
        );
        if (gOutcome) recordMatchOutcome(gOutcome);
    }

    if (update.feature === 'match_info' || update.feature === 'game_info') {
        if (['match_outcome', 'outcome', 'result', 'winner', 'victory'].includes(update.key)) {
            const parsed = parseOutcomeValue(update.value);
            if (parsed) recordMatchOutcome(parsed);
        }
    }

    if (info.match_info) processMatchInfo(info.match_info);
    if (info.match) processMatchInfo(info.match);
    if (info.stats) processMatchInfo(info.stats);
    if (info.roster) processMatchInfo(info.roster);
    if (info.playersInfo) processMatchInfo(info.playersInfo);
    if (info.teamsScore) processMatchInfo(info.teamsScore);
}

function registerFeaturesBatch(featureSets, gameId, index = 0) {
    if (!Array.isArray(featureSets) || index >= featureSets.length) {
        console.error(`[GEP] Could not register any feature set for game ${gameId}`);
        return;
    }

    const features = featureSets[index];
    overwolf.games.events.setRequiredFeatures(features, (info) => {
        console.log(`[GEP] setRequiredFeatures for game ${gameId} (${features.join(', ')}):`, info);
        if (info && info.success) {
            overwolf.games.events.getInfo((infoResult) => {
                if (infoResult && infoResult.res) {
                    if (DEBUG_GAME_EVENTS) {
                        console.log(`[Game Info Initial] gameId=${gameId}`, infoResult.res);
                    }
                    handleInfoUpdate({ info: infoResult.res });
                }
            });
        } else {
            registerFeaturesBatch(featureSets, gameId, index + 1);
        }
    });
}

function registerForGame(gameInfo) {
    if (!gameInfo) return;
    let gameId = Number(gameInfo.classId ?? gameInfo.id);
    if (!GAME_LEADERBOARD_KEYS[gameId] && Number.isFinite(gameId) && gameId > 10) {
        const baseId = Math.floor(gameId / 10);
        if (GAME_LEADERBOARD_KEYS[baseId]) gameId = baseId;
    }
    const leaderboardKey = GAME_LEADERBOARD_KEYS[gameId];
    if (!leaderboardKey) return;
    currentLeaderboardKey = leaderboardKey;
    isMatchEnded = false;

    cacheUserGameAccounts(true);
    updateCurrentGameInSessionSheet(currentLeaderboardKey);

    if (registeredGameId === gameId) return;
    registeredGameId = gameId;

    const featureSets =
    gameId === GAME_IDS.ROCKET_LEAGUE
        ? [
            ['stats', 'match', 'roster', 'training'],
            ['stats', 'match', 'roster'],
            ['game_info']
        ]
        : gameId === GAME_IDS.RAINBOW_SIX_SIEGE
        ? [
            ['game_info', 'match', 'roster', 'kill', 'death'],
            ['game_info', 'match', 'roster'],
            ['game_info']
        ]
        : gameId === GAME_IDS.OVERWATCH
        ? [['match_info', 'roster', 'game_info']]
        : gameId === GAME_IDS.VALORANT
        ? [['match_info', 'game_info']]
        : gameId === GAME_IDS.FORTNITE
        ? [['kill', 'match', 'match_info', 'rank', 'me', 'team', 'message_feed']]
        : [['match_info', 'game_info']];
    registerFeaturesBatch(featureSets, gameId);
}

function handleGameInfoUpdated(update) {
    registerForGame(update && (update.gameInfo || update));
}

async function handleNewEvents(eventsUpdate) {
    if (!eventsUpdate || !eventsUpdate.events) return;
    for (const event of eventsUpdate.events) {
        if (DEBUG_GAME_EVENTS) {
            console.log(`[Game Event] gameId=${registeredGameId} lb=${currentLeaderboardKey} name="${event.name}"`, event.data ?? null);
        }
        const evName = String(event.name || '');
        const evLower = evName.toLowerCase();

        if (evName === 'match_start' || evName === 'matchStart') {
            isMatchActive = true;
            isMatchEnded = false;
            matchResultRecorded = false;
            latestTeamScore = null;
            latestEnemyScore = null;
            previousKills = {};
            previousGoals = {};
            previousDemolishes = {};
            previousCharacters = {};
            previousMVPs = {};
            rlStatsCache = {};
            previousFortniteKills = 0;
            r6CurrentRound = 1;
            r6PendingHeadshot = false;
            r6QualifyingElimsByPlayer = {};
            r6PlayerStats = {};
            activeRoster = new Set();
            cacheUserGameAccounts(true);
            markGameTelemetryMatchStarted();
            if (rlLocalPlayerName) setRecognizedPlayerOnline(rlLocalPlayerName);
        } else if (evName === 'roundStart' || evName === 'round_start') {
            r6CurrentRound += 1;
            r6PendingHeadshot = false;
            scheduleChallengeEvaluation();
        } else if (evLower === 'victory' || evLower === 'match_win' || evLower === 'win') {
            recordMatchOutcome('win');
        } else if (evLower === 'defeat' || evLower === 'match_loss' || evLower === 'loss') {
            recordMatchOutcome('loss');
        } else if (evLower === 'match_outcome' || evLower === 'matchoutcome' || evLower === 'game_end') {
            const parsed = parseOutcomeValue(event.data);
            if (parsed) recordMatchOutcome(parsed);
        } else if (evName === 'match_end' || evName === 'matchEnd') {
            const parsed = parseOutcomeValue(event.data);
            if (parsed) {
                recordMatchOutcome(parsed);
            } else if (Number.isFinite(latestTeamScore) && Number.isFinite(latestEnemyScore) && latestTeamScore !== latestEnemyScore) {
                recordMatchOutcome(latestTeamScore > latestEnemyScore ? 'win' : 'loss');
            }
            isMatchActive = false;
            isMatchEnded = true;
            markGameTelemetryMatchEnded();
            previousKills = {};
            previousGoals = {};
            previousDemolishes = {};
            previousCharacters = {};
            previousMVPs = {};
            rlStatsCache = {};
            previousFortniteKills = 0;
            activeRoster = new Set();
            if (rosterCheckTimer) clearTimeout(rosterCheckTimer);
            clearMatchDisplayInSheet();
        } else if (registeredGameId === GAME_IDS.ROCKET_LEAGUE && evLower === 'goal') {
            const gData = safeParseJson(event.data);
            const scorer = (typeof gData === 'object' ? (gData?.name || gData?.player_name) : null) || rlLocalPlayerName;
            if (scorer) {
                const resolved = resolveLeaderboardName(scorer);
                if (previousKills[resolved] !== undefined) previousKills[resolved] += 1;
                if (rlStatsCache[resolved]) {
                    rlStatsCache[resolved].goals = (rlStatsCache[resolved].goals || 0) + 1;
                    rlStatsCache[resolved].initializedElims = true;
                }
                incrementKillInSheet(scorer, 1);
            }
        } else if (registeredGameId === GAME_IDS.ROCKET_LEAGUE && (evLower === 'demolish' || evLower === 'death')) {
            const dData = safeParseJson(event.data);
            const actor = (typeof dData === 'object' ? (dData?.attacker || dData?.name || dData?.player_name) : null) || rlLocalPlayerName;
            if (actor) {
                const resolved = resolveLeaderboardName(actor);
                if (previousKills[resolved] !== undefined) previousKills[resolved] += 1;
                if (rlStatsCache[resolved]) {
                    rlStatsCache[resolved].demolishes = (rlStatsCache[resolved].demolishes || 0) + 1;
                    rlStatsCache[resolved].initializedElims = true;
                }
                incrementKillInSheet(actor, 1);
            }
        } else if (registeredGameId === GAME_IDS.ROCKET_LEAGUE && (evLower === 'assist' || evLower === 'save' || evLower === 'shot_on_goal' || evLower === 'shot')) {
            const sData = safeParseJson(event.data);
            const actor = (typeof sData === 'object' ? (sData?.name || sData?.player_name) : null) || rlLocalPlayerName;
            if (actor) {
                const resolved = resolveLeaderboardName(actor);
                await setRecognizedPlayerOnline(actor);
                const cur = rlStatsCache[resolved] || { goals: 0, demolishes: 0, assists: 0, saves: 0, shots: 0, score: 0, initializedElims: true };
                if (evLower === 'assist') cur.assists = (cur.assists || 0) + 1;
                if (evLower === 'save') cur.saves = (cur.saves || 0) + 1;
                if (evLower === 'shot_on_goal' || evLower === 'shot') cur.shots = (cur.shots || 0) + 1;
                rlStatsCache[resolved] = cur;
                await writePlayerTelemetry(actor, (cur.goals || 0) + (cur.demolishes || 0), 0, `Score: ${Number(cur.score || 0).toLocaleString()}`, 0, {
                    assists: cur.assists,
                    saves: cur.saves,
                    shots: cur.shots,
                    score: cur.score
                });
            }
        } else if (registeredGameId === GAME_IDS.RAINBOW_SIX_SIEGE && evLower === 'headshot') {
            r6PendingHeadshot = true;
        } else if (registeredGameId === GAME_IDS.RAINBOW_SIX_SIEGE && (evLower === 'kill' || evLower === 'kill_feed')) {
            recordSiegeElimination(r6LocalPlayerName, event.data);
        } else if (registeredGameId === GAME_IDS.FORTNITE && evName === 'kill') {
            processFortniteKillTotal(event.data);
        } else if (registeredGameId === GAME_IDS.FORTNITE && (evName === 'message_feed' || evName === 'messageFeed')) {
            processFortniteMessageFeed(event.data);
        }
    }
}

cacheUserGameAccounts();
scheduleChallengeEvaluation();
overwolf.games.events.onInfoUpdates2.addListener(handleInfoUpdate);
overwolf.games.events.onNewEvents.addListener(handleNewEvents);
overwolf.games.onGameInfoUpdated.addListener(handleGameInfoUpdated);
overwolf.games.getRunningGameInfo((result) => {
    if (result && result.gameInfo) registerForGame(result.gameInfo);
});