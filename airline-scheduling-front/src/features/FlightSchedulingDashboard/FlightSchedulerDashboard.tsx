import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FC, FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  WandSparkles,
  X,
} from 'lucide-react';
import FlightSchedulerGantt, {
  type AutoScheduleAssignment,
  type GanttPayload,
  type GanttRow,
} from './FlightSchedulerGantt';
import FlightSchedulerDetails, {
  type AnalyticsMetrics,
  type AutoScheduleResponse,
  type Flight,
} from './FlightSchedulerDetails';
import { authFetch, getAuthSession } from '../Api/apiService';

/* ============================================================================
 * CONFIGURATION API — Python (port 5000 en dev, /python en prod via Nginx)
 * ============================================================================
 *
 * Toutes les routes appelées ici (/flights/*, /flights/analytics,
 * /flights/auto-schedule/*) sont hébergées sur le service Python (Flask).
 * ========================================================================== */

const FALLBACK_PYTHON_URL: string = import.meta.env.PROD
  ? '/python'
  : 'http://localhost:5000';

const RAW_PYTHON_BASE_URL: string =
  import.meta.env.VITE_PYTHON_BASE_URL || FALLBACK_PYTHON_URL;

const API_BASE_URL: string = RAW_PYTHON_BASE_URL.replace(/\/+$/, '');

const AUTO_SCHEDULE_GENERATE_ENDPOINT = '/flights/auto-schedule/generate';
const AUTO_SCHEDULE_GANTT_ENDPOINT = '/flights/auto-schedule/gantt';

const FOCUS_RING =
  'outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10';

/* ============================================================================
 * TYPES
 * ========================================================================== */

interface AutoScheduleOptions {
  horizonDays: number;
  turnaroundMinutes: number;
  shiftStepMinutes: number;
  maxShiftMinutes: number;
}

interface EligibleFlight {
  refFlight: string;
  flightNumber: string;
  origin: string;
  destination: string;
  departure: string;
  arrival: string;
  refAircraft?: string | null;
}

interface MessageState {
  text: string;
  type: 'success' | 'error' | 'info';
}

type FlightStatusAction = 'Cancelled' | 'Suspended';

interface PendingFlightStatusAction {
  flight: Flight;
  status: FlightStatusAction;
}

interface FlightStatusActionResponse {
  statusChanged: boolean;
  notifications: {
    recipients: number;
    notified: number;
    failed: number;
  };
}

interface RawGanttRow extends GanttRow {
  homeBase?: string | null;
  baseAirport?: string | null;
  positionActuelle?: string | null;
  currentAirport?: string | null;
}

/* ============================================================================
 * HELPERS — FETCH
 * ========================================================================== */

/**
 * Construit les headers standard avec token JWT si session active.
 */
function buildHeaders(extra?: HeadersInit): HeadersInit {
  const session = getAuthSession();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((extra as Record<string, string>) || {}),
  };
  if (session?.token) {
    headers.Authorization = `Bearer ${session.token}`;
  }
  return headers;
}

/**
 * Fetch vers l'API Python avec headers standard.
 */
async function fetchPython(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  return fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: buildHeaders(options.headers),
  });
}

/**
 * Transforme une erreur quelconque en message lisible.
 */
function getFriendlyError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (error.message.includes('Failed to fetch')) {
      return 'Impossible de contacter le serveur. Vérifiez votre connexion.';
    }
    return error.message || fallback;
  }
  return fallback;
}

/* ============================================================================
 * CONSTANTES
 * ========================================================================== */

const OPTIONS: AutoScheduleOptions = {
  horizonDays: 7,
  turnaroundMinutes: 45,
  shiftStepMinutes: 15,
  maxShiftMinutes: 360,
};

/* ============================================================================
 * HELPERS MÉTIER
 * ========================================================================== */

const normalizeFlightStatus = (value?: string | null): string => {
  const normalized = String(value ?? '').trim().toUpperCase().replace(/_/g, ' ');
  if (['IN-FLIGHT', 'IN FLIGHT', 'EN VOL'].includes(normalized)) return 'En Vol';
  if (['DELAYED', 'RETARDÉ', 'RETARDE', 'SHIFTED'].includes(normalized)) return 'Retardé';
  if (['CANCELLED', 'CANCELED', 'ANNULÉ', 'ANNULE'].includes(normalized)) return 'Annulé';
  if (['SUSPENDED', 'SUSPENDU', 'SUSPENDUE'].includes(normalized)) return 'Suspendu';
  if (['EFFECTUÉ', 'EFFECTUE', 'DONE', 'COMPLETED', 'LANDED'].includes(normalized)) return 'Effectué';
  return 'Planifié';
};

const safeDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const flightBelongsToAircraft = (flight: Flight, row: GanttRow): boolean => {
  const refAircraft = String(flight.aircraft ?? '').trim().toUpperCase();
  const registration = String(flight.aircraftModel ?? '').trim().toUpperCase();
  const aircraftRef = String(row.refAircraft ?? '').trim().toUpperCase();
  const rowRegistration = String(row.aircraftRegistration ?? '').trim().toUpperCase();
  return Boolean(
    (refAircraft && aircraftRef && refAircraft === aircraftRef) ||
      (registration && rowRegistration && registration === rowRegistration),
  );
};

const inferAircraftPosition = (row: GanttRow, flights: Flight[]): string | null => {
  if (row.refAircraft === 'UNASSIGNED') return null;
  const aircraftFlights = flights.filter((flight) => flightBelongsToAircraft(flight, row));
  const now = Date.now();

  const inFlight = aircraftFlights.find(
    (flight) => normalizeFlightStatus(flight.flightStatus) === 'En Vol',
  );
  if (inFlight?.destination) return inFlight.destination;

  const completed = aircraftFlights
    .filter((flight) => {
      const arrival = safeDate(flight.arrival);
      return (
        normalizeFlightStatus(flight.flightStatus) === 'Effectué' ||
        Boolean(arrival && arrival.getTime() <= now)
      );
    })
    .sort((a, b) => (safeDate(b.arrival)?.getTime() ?? 0) - (safeDate(a.arrival)?.getTime() ?? 0))[0];
  if (completed?.destination) return completed.destination;

  const next = aircraftFlights
    .filter((flight) => {
      const departure = safeDate(flight.departure);
      return Boolean(departure && departure.getTime() > now);
    })
    .sort(
      (a, b) =>
        (safeDate(a.departure)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (safeDate(b.departure)?.getTime() ?? Number.MAX_SAFE_INTEGER),
    )[0];
  return next?.origin ?? null;
};

const normalizeGanttPayload = (payload: unknown, flights: Flight[]): GanttPayload => {
  const raw = (payload ?? {}) as {
    gantt?: { rows?: RawGanttRow[]; items?: unknown[]; timezone?: string };
    rows?: RawGanttRow[];
    items?: unknown[];
    timezone?: string;
  };
  const gantt = raw.gantt ?? raw;
  const rows: RawGanttRow[] = Array.isArray(gantt.rows) ? gantt.rows : [];
  const flightById = new Map(flights.map((flight) => [flight.refFlight, flight]));
  const items = Array.isArray(gantt.items) ? (gantt.items as GanttPayload['items']) : [];

  return {
    timezone: gantt.timezone ?? 'UTC',
    items: items.map((item) => {
      const flight = flightById.get(item.refFlight);
      const rawStops = item.stopovers ?? flight?.stops ?? flight?.stopover;
      const stopovers = (Array.isArray(rawStops) ? rawStops : [rawStops])
        .map((stop) => String(stop ?? '').trim().toUpperCase())
        .filter(Boolean);
      const start = safeDate(item.start);
      const end = safeDate(item.end);
      const durationMinutes =
        item.durationMinutes ??
        flight?.durationMinutes ??
        (start && end ? Math.round((end.getTime() - start.getTime()) / 60000) : null);

      return {
        ...item,
        stopovers,
        stopoverMins:
          item.stopoverMins ?? flight?.stopoverMins ?? null,
        durationMinutes,
      };
    }),
    rows: rows.map((row) => {
      const base = row.base || row.homeBase || row.homeBase || row.baseAirport || null;
      const currentPosition =
        row.currentPosition || row.positionActuelle || row.currentAirport || null;

      const normalized: GanttRow = {
        refAircraft: row.refAircraft,
        aircraftRegistration: row.aircraftRegistration,
        capacity: row.capacity ?? null,
        base,
        currentPosition,
        aircraftStatus: row.aircraftStatus ?? null,
      };

      if (!normalized.currentPosition) {
        normalized.currentPosition = inferAircraftPosition(normalized, flights);
      }

      return normalized;
    }),
  };
};

const buildFallbackAnalytics = (flights: Flight[]): AnalyticsMetrics => {
  const statuses = flights.map((flight) => normalizeFlightStatus(flight.flightStatus));
  const count = (status: string) => statuses.filter((c) => c === status).length;
  const onTimeCount = count('Planifié');
  const delayedCount = count('Retardé');
  const inFlightCount = count('En Vol');
  const cancelledCount = count('Annulé');
  const completedCount = count('Effectué');
  const denominator = Math.max(0, flights.length - cancelledCount - inFlightCount);

  return {
    totalFlights: flights.length,
    otpRate:
      denominator > 0 ? Number(((onTimeCount / denominator) * 100).toFixed(1)) : 0,
    onTimeCount,
    delayedCount,
    inFlightCount,
    cancelledCount,
    completedCount,
  };
};

const getErrorMessage = async (
  response: Response,
  fallback: string,
): Promise<string> => {
  try {
    const payload = await response.json();
    if (Array.isArray(payload?.message)) return payload.message.join(' | ');
    return payload?.message || payload?.error || fallback;
  } catch {
    return fallback;
  }
};

/* ============================================================================
 * COMPOSANT PRINCIPAL
 * ========================================================================== */

export const FlightSchedulerDashboard: FC = () => {
  const canManageSchedule = ['Planificateur', 'Regulator'].includes(
    String(getAuthSession()?.user.role ?? ''),
  );
  const [flights, setFlights] = useState<Flight[]>([]);
  const [selectedFlightRefs, setSelectedFlightRefs] = useState<string[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsMetrics | null>(null);
  const [currentGantt, setCurrentGantt] = useState<GanttPayload>({
    rows: [],
    items: [],
    timezone: 'UTC',
  });
  const [previewScenario, setPreviewScenario] =
    useState<AutoScheduleResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState<MessageState | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('TOUS');
  const [pendingStatusAction, setPendingStatusAction] =
    useState<PendingFlightStatusAction | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  /* -------------------------------------------------------------------------
   * CHARGEMENT
   * ----------------------------------------------------------------------- */

  const fetchData = useCallback(async () => {
    setLoading(true);
    setMessage(null);

    try {
      const flightsResponse = await fetchPython('/flights', { method: 'GET' });
      if (!flightsResponse.ok) {
        throw new Error('Impossible de charger les vols.');
      }
      const flightPayload = await flightsResponse.json();
      const flightList: Flight[] = Array.isArray(flightPayload) ? flightPayload : [];
      setFlights(flightList);

      const ganttUrl = `${AUTO_SCHEDULE_GANTT_ENDPOINT}?horizonDays=${OPTIONS.horizonDays}&includeTerminal=1`;
      const [analyticsResponse, ganttResponse, eligibleResponse] = await Promise.all([
        fetchPython('/flights/analytics', { method: 'GET' }),
        fetchPython(ganttUrl, { method: 'GET' }),
        fetchPython(
          `/flights/auto-schedule/eligible?horizonDays=${OPTIONS.horizonDays}`,
          { method: 'GET' },
        ),
      ]);

      if (!eligibleResponse.ok) {
        throw new Error('Impossible de charger les vols éligibles.');
      }
      const eligiblePayload = await eligibleResponse.json();
      const eligibleList: EligibleFlight[] = Array.isArray(eligiblePayload?.flights)
        ? eligiblePayload.flights
        : [];
      setSelectedFlightRefs(eligibleList.map((flight) => flight.refFlight));
      setPreviewScenario(null);

      if (analyticsResponse.ok) {
        const payload = await analyticsResponse.json();
        const metrics = payload?.metrics ?? {};
        setAnalytics({
          totalFlights: Number(metrics.totalFlights) || flightList.length,
          otpRate: Number(metrics.otpRate) || 0,
          onTimeCount: Number(metrics.onTimeCount) || 0,
          delayedCount: Number(metrics.delayedCount) || 0,
          inFlightCount: Number(metrics.inFlightCount) || 0,
          cancelledCount: Number(metrics.cancelledCount) || 0,
          completedCount:
            Number(metrics.completedCount ?? metrics.effectueCount) || 0,
        });
      } else {
        setAnalytics(buildFallbackAnalytics(flightList));
      }

      if (ganttResponse.ok) {
        const payload = await ganttResponse.json();
        const gantt = normalizeGanttPayload(payload, flightList);
        setCurrentGantt(gantt);
      }
    } catch (error: unknown) {
      setMessage({
        type: 'error',
        text: getFriendlyError(error, 'Erreur lors du chargement.'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  /* -------------------------------------------------------------------------
   * GÉNÉRATION / APPLICATION
   * ----------------------------------------------------------------------- */

  const runAutomaticGeneration = async (apply: boolean) => {
    if (!canManageSchedule || generating || applying) return;
    if (!apply && selectedFlightRefs.length === 0) {
      setMessage({ type: 'info', text: 'Sélectionnez au moins un vol éligible.' });
      return;
    }

    if (apply) setApplying(true);
    else setGenerating(true);
    setMessage(null);

    try {
      const response = await fetchPython(AUTO_SCHEDULE_GENERATE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...OPTIONS,
          apply,
          selectedFlightRefs,
          ...(apply
            ? { scenarioSignature: previewScenario?.scenarioSignature }
            : {}),
        }),
      });

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, 'Impossible de générer le programme de vols.'),
        );
      }

      const rawResult = await response.json();
      const result = {
        ...rawResult,
        gantt: normalizeGanttPayload(rawResult, flights),
      } as AutoScheduleResponse;

      if (apply) {
        setPreviewScenario(null);
        setMessage({
          type: 'success',
          text: result.message || 'La programmation a été appliquée.',
        });
        await fetchData();
        return;
      }

      setPreviewScenario(result);
      const unassigned = result.metrics.unassignedFlights ?? 0;
      setMessage({
        type: unassigned > 0 ? 'info' : 'success',
        text:
          unassigned > 0
            ? `Scénario : ${result.metrics.assignedFlights}/${result.metrics.totalFlights} vols affectés.`
            : 'Scénario généré avec succès.',
      });
    } catch (error: unknown) {
      setMessage({
        type: 'error',
        text: getFriendlyError(error, 'Erreur de génération.'),
      });
    } finally {
      setGenerating(false);
      setApplying(false);
    }
  };

  /* -------------------------------------------------------------------------
   * DONNÉES DÉRIVÉES
   * ----------------------------------------------------------------------- */

  const normalizedFlights = useMemo(
    () =>
      flights.map((flight) => ({
        ...flight,
        flightStatus: normalizeFlightStatus(flight.flightStatus),
      })),
    [flights],
  );

  const filteredFlights = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const result = normalizedFlights.filter((flight) => {
      const matchesSearch =
        !term ||
        [flight.flightNumber, flight.origin, flight.destination, flight.aircraft, flight.aircraftModel]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term));
      const matchesStatus =
        selectedStatus === 'TOUS' || flight.flightStatus === selectedStatus;
      return matchesSearch && matchesStatus;
    });

    result.sort((a, b) => {
      const da = safeDate(a.departure)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const db = safeDate(b.departure)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return String(a.flightNumber ?? '').localeCompare(String(b.flightNumber ?? ''));
    });

    return result;
  }, [normalizedFlights, searchTerm, selectedStatus]);

  const effectiveAnalytics = analytics ?? buildFallbackAnalytics(flights);

  const activeSchedule = useMemo<GanttPayload>(() => {
    const previewGantt = previewScenario?.gantt as GanttPayload | undefined;
    if (previewGantt?.rows && previewGantt?.items) return previewGantt;
    return currentGantt;
  }, [previewScenario, currentGantt]);

  const isPreview = Boolean(previewScenario);

  const assignmentLookup = useMemo(() => {
    const map = new Map<string, AutoScheduleAssignment>();
    const assignments = previewScenario?.assignments as
      | AutoScheduleAssignment[]
      | undefined;
    assignments?.forEach((assignment) => map.set(assignment.refFlight, assignment));
    return map;
  }, [previewScenario]);

  const tabs = [
    { id: 'TOUS', label: 'Tous' },
    { id: 'Planifié', label: 'Planifiés' },
    { id: 'En Vol', label: 'En Vol' },
    { id: 'Retardé', label: 'Retardés' },
    { id: 'Effectué', label: 'Effectués' },
    { id: 'Annulé', label: 'Annulés' },
    { id: 'Suspendu', label: 'Suspendus' },
  ];

  const openFlightStatusAction = (
    refFlight: string,
    status: FlightStatusAction,
  ) => {
    const flight = flights.find((item) => item.refFlight === refFlight);
    if (!flight) {
      setMessage({ type: 'error', text: 'Ce vol est introuvable. Actualisez le programme.' });
      return;
    }

    setStatusReason('');
    setPendingStatusAction({ flight, status });
  };

  const submitFlightStatusAction = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!pendingStatusAction || savingStatus) return;

    const reason = statusReason.trim();
    if (reason.length < 3) {
      setMessage({ type: 'info', text: 'Saisissez un motif d’au moins 3 caractères.' });
      return;
    }

    setSavingStatus(true);
    setMessage(null);
    try {
      const response = await authFetch(
        `/flights/${pendingStatusAction.flight.refFlight}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: pendingStatusAction.status,
            reason,
          }),
        },
      );
      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, 'Impossible de modifier le statut du vol.'),
        );
      }

      const result =
        (await response.json()) as FlightStatusActionResponse;
      const { flight, status } = pendingStatusAction;
      setPendingStatusAction(null);
      setStatusReason('');
      await fetchData();

      const statusLabel = status === 'Cancelled' ? 'annulé' : 'suspendu';
      const notificationMessage =
        result.notifications.recipients === 0
          ? 'Aucun membre d’équipage n’est affecté à ce vol.'
          : result.notifications.notified > 0
            ? `${result.notifications.notified}/${result.notifications.recipients} membre(s) d’équipage informé(s).`
            : `Le vol est modifié, mais aucun membre d’équipage n’a pu être informé (${result.notifications.failed} échec(s)).`;
      setMessage({
        type:
          result.notifications.failed > 0 ||
          result.notifications.recipients === 0
            ? 'info'
            : 'success',
        text: `Le vol ${flight.flightNumber} a été ${statusLabel}. ${notificationMessage}`,
      });
    } catch (error: unknown) {
      setMessage({
        type: 'error',
        text: getFriendlyError(error, 'Impossible de modifier le statut du vol.'),
      });
    } finally {
      setSavingStatus(false);
    }
  };

  /* -------------------------------------------------------------------------
   * RENDER
   * ----------------------------------------------------------------------- */

  return (
    <div className="min-h-screen bg-white p-4 sm:bg-slate-50 sm:p-6">
      <div className="mx-auto max-w-[1500px] min-w-0 space-y-5">
        {/* ═══════════════ HEADER ═══════════════ */}
        <header className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading || generating || applying}
            aria-label="Actualiser la programmation des vols"
            title="Actualiser"
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:w-auto sm:gap-2 sm:px-4 ${FOCUS_RING}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>

          {previewScenario ? (
            <button
              type="button"
              onClick={() => void runAutomaticGeneration(true)}
              disabled={!canManageSchedule || applying || !previewScenario.scenarioSignature || (previewScenario.metrics.assignedFlights ?? 0) === 0}
              title={!canManageSchedule ? "Votre rôle ne permet pas de modifier le programme." : undefined}
              className={`inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg bg-blue-800 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm ${FOCUS_RING}`}
            >
              <Play className={`h-4 w-4 ${applying ? 'animate-pulse' : ''}`} />
              <span className="sm:hidden">{applying ? 'Application…' : 'Appliquer'}</span>
              <span className="hidden sm:inline">
                {applying ? 'Application...' : 'Appliquer le scénario'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void runAutomaticGeneration(false)}
              disabled={!canManageSchedule || generating || applying}
              title={!canManageSchedule ? "Votre rôle ne permet pas de générer un scénario." : undefined}
              className={`inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg bg-blue-800 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm ${FOCUS_RING}`}
            >
              <WandSparkles className={`h-4 w-4 ${generating ? 'animate-pulse' : ''}`} />
              <span className="sm:hidden">{generating ? 'En cours…' : 'Générer'}</span>
              <span className="hidden sm:inline">
                {generating ? 'Génération...' : 'Générer le scénario'}
              </span>
            </button>
          )}
        </header>

        {message && (
          <AlertBanner
            type={message.type}
            message={message.text}
            onClose={() => setMessage(null)}
          />
        )}

        {/* La sélection des vols éligibles reste gérée en interne :
            aucun encart de sélection n'est affiché dans l'interface. */}

        {!loading && filteredFlights.length === 0 && flights.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-100">
              <AlertCircle className="h-5 w-5 text-amber-600" />
            </div>
            <p className="mt-3 text-sm font-medium text-amber-900">
              Aucun vol ne correspond à vos filtres
            </p>
            <p className="mt-1 text-xs text-amber-700">
              Ajustez la recherche ou le statut pour élargir les résultats.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setSelectedStatus('TOUS');
              }}
              className="mt-3 inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
            >
              <RotateCcw className="h-3 w-3" />
              Réinitialiser
            </button>
          </div>
        )}

        {/* ═══════════════ SEARCH + GANTT ═══════════════ */}
        <section className="rounded-xl border-0 bg-white md:border md:border-slate-200">
          <div className="border-b border-slate-100 p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-[320px]">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Rechercher un vol, appareil..."
                  className={`h-10 w-full rounded-lg border border-slate-200 bg-transparent pl-10 pr-9 text-sm text-slate-700 placeholder:text-slate-400 ${FOCUS_RING}`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Effacer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="hidden items-center gap-1.5 text-xs font-medium text-slate-500 sm:inline-flex">
                  Filtrer :
                </span>
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedStatus(tab.id)}
                    className={`h-8 shrink-0 rounded-full border px-4 text-xs font-medium transition ${
                      selectedStatus === tab.id
                        ? 'border-blue-700 text-blue-800'
                        : 'border-slate-200 text-slate-600 hover:border-blue-300 hover:text-blue-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <FlightSchedulerGantt
            schedule={activeSchedule}
            searchTerm={searchTerm}
            selectedStatus={selectedStatus}
            isPreview={isPreview}
            assignmentLookup={assignmentLookup}
            canManageSchedule={canManageSchedule}
            onChangeFlightStatus={openFlightStatusAction}
          />
        </section>

        {/* ═══════════════ TABLEAU ═══════════════ */}
        {previewScenario && <section className="rounded-xl border-0 bg-white md:border md:border-slate-200">
          <FlightSchedulerDetails
            flights={filteredFlights}
            analytics={effectiveAnalytics}
            previewScenario={previewScenario}
          />
        </section>}
      </div>
      {pendingStatusAction && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target && !savingStatus) {
              setPendingStatusAction(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="flight-status-action-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="flight-status-action-title" className="text-base font-bold text-slate-900">
                  {pendingStatusAction.status === 'Cancelled'
                    ? 'Annuler le vol'
                    : 'Suspendre le vol'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {pendingStatusAction.flight.flightNumber} ·{' '}
                  {pendingStatusAction.flight.origin} →{' '}
                  {pendingStatusAction.flight.destination}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingStatusAction(null)}
                disabled={savingStatus}
                aria-label="Fermer"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <form onSubmit={submitFlightStatusAction}>
              <div className="space-y-3 p-5">
                <p className="text-sm leading-5 text-slate-600">
                  {pendingStatusAction.status === 'Cancelled'
                    ? 'Les membres d’équipage affectés seront informés par notification et e-mail.'
                    : 'Les membres d’équipage affectés seront informés de la suspension par notification et e-mail.'}
                </p>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">
                    Motif <span className="text-rose-600">*</span>
                  </span>
                  <textarea
                    autoFocus
                    required
                    minLength={3}
                    maxLength={500}
                    rows={4}
                    value={statusReason}
                    onChange={(event) => setStatusReason(event.target.value)}
                    placeholder="Précisez la raison de cette décision…"
                    className={`w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 ${FOCUS_RING}`}
                  />
                  <span className="mt-1 block text-right text-xs text-slate-400">
                    {statusReason.length}/500
                  </span>
                </label>
              </div>
              <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPendingStatusAction(null)}
                  disabled={savingStatus}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={savingStatus || statusReason.trim().length < 3}
                  className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    pendingStatusAction.status === 'Cancelled'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-violet-700 hover:bg-violet-800'
                  }`}
                >
                  {savingStatus ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
                  {savingStatus ? 'Enregistrement…' : 'Confirmer'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * ALERT BANNER
 * ========================================================================== */

interface AlertBannerProps {
  type: 'success' | 'error' | 'info';
  message: string;
  onClose: () => void;
}

const AlertBanner: FC<AlertBannerProps> = ({ type, message, onClose }) => {
  const config = {
    success: {
      ring: 'border-emerald-200 bg-emerald-50/60',
      icon: 'bg-emerald-100 text-emerald-700',
      title: 'text-emerald-800',
      text: 'text-emerald-700',
      Icon: CheckCircle2,
      label: 'Opération réussie',
    },
    error: {
      ring: 'border-rose-200 bg-rose-50/60',
      icon: 'bg-rose-100 text-rose-700',
      title: 'text-rose-800',
      text: 'text-rose-700',
      Icon: AlertCircle,
      label: 'Erreur',
    },
    info: {
      ring: 'border-sky-200 bg-sky-50/60',
      icon: 'bg-sky-100 text-sky-700',
      title: 'text-sky-800',
      text: 'text-sky-700',
      Icon: Info,
      label: 'Information',
    },
  }[type];

  const Icon = config.Icon;

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 ${config.ring}`}
      role="alert"
    >
      <div
        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${config.icon}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${config.title}`}>{config.label}</p>
        <p className={`mt-0.5 text-xs leading-5 ${config.text}`}>{message}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
          type === 'success'
            ? 'text-emerald-600 hover:bg-emerald-100'
            : type === 'error'
              ? 'text-rose-500 hover:bg-rose-100'
              : 'text-sky-600 hover:bg-sky-100'
        }`}
        aria-label="Fermer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

export default FlightSchedulerDashboard;