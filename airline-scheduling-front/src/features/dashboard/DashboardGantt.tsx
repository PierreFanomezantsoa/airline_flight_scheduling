// src/features/dashboard/DashboardGantt.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CalendarDays, CheckCircle2,
  Clock, CloudLightning, CloudRain, Gauge,
  Plane, PlaneLanding, PlaneTakeoff, RefreshCw, Search, Sun,
  X, XCircle, Filter,
} from 'lucide-react';
import { FlightDetailsModal } from './FlightDetailsModal';
import {
  UNASSIGNED_AIRCRAFT,
  normalizeFlightStatus as normalizeFlightStatusValue,
  type Flight,
  type FlightStatus,
  type StatusStyle,
  type WeatherIndicator,
} from './PlannificationVol';

import { ApiError, pythonRequestJson } from '../Api/apiService';

/* ============================================================================
 * TYPES
 * ========================================================================== */

interface Analytics {
  metrics: {
    totalFlights: number;
    otpRate: number;
    onTimeCount: number;
    delayedCount: number;
    cancelledCount: number;
    inFlightCount: number;
    effectueCount: number;
  };
  distributions: Record<string, number>;
}

/* ============================================================================
 * DESIGN TOKENS
 * ========================================================================== */

/* ============================================================================
 * HELPERS
 * ========================================================================== */
const normalizeSeverity = (value?: number | null) =>
  Math.min(1, Math.max(0, Number(value ?? 0)));

/**
 * ✅ Détecte un AbortError quel que soit son format :
 *   - DOMException avec name === 'AbortError'
 *   - Error avec name === 'AbortError'
 *   - Objet quelconque avec name === 'AbortError'
 *
 * Nécessaire car les helpers de fetch rejettent maintenant l'AbortError brut
 * (sans le wrapper dans ApiError), et React StrictMode provoque
 * des annulations volontaires au montage/démontage.
 */
function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (error instanceof DOMException) {
    return error.name === 'AbortError';
  }
  return (error as { name?: string }).name === 'AbortError';
}

/**
 * Transforme une erreur quelconque en message utilisateur lisible.
 * Adapté aux deux environnements dev / prod (via ApiError).
 */
function getFriendlyError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 0:
        return 'Impossible de contacter le serveur. Vérifiez votre connexion.';
      case 401:
        return 'Votre session a expiré. Veuillez vous reconnecter.';
      case 403:
        return "Vous n'avez pas l'autorisation d'accéder à ces données.";
      case 404:
        return 'Ressource introuvable.';
      case 500:
      case 502:
      case 503:
        return 'Le serveur rencontre un problème. Veuillez réessayer plus tard.';
      default:
        return error.message || fallback;
    }
  }
  if (error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
}

/* ============================================================================
 * FALLBACK ANALYTICS
 * ========================================================================== */
const normalizeFlightStatus = (status?: FlightStatus | null): string => {
  const normalized = String(status ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[_-]/g, ' ');
  if (['SCHEDULED', 'PLANIFIE', 'ON TIME', 'PONCTUEL'].includes(normalized)) {
    return 'PLANIFIE';
  }
  if (['DELAYED', 'RETARDE', 'SHIFTED'].includes(normalized)) return 'RETARDE';
  if (['IN FLIGHT', 'EN VOL'].includes(normalized)) return 'EN VOL';
  if (['COMPLETED', 'DONE', 'LANDED', 'EFFECTUE'].includes(normalized)) {
    return 'EFFECTUE';
  }
  if (['CANCELLED', 'CANCELED', 'ANNULE'].includes(normalized)) return 'ANNULE';
  return normalized;
};

/**
 * Ponctualité locale : (planifiés + effectués) / (planifiés + effectués + retardés) × 100.
 * Les annulés et les vols en cours sont exclus du calcul.
 * `rate` vaut null lorsqu'aucun vol n'est évaluable (dénominateur nul).
 */
const computePunctuality = (flights: Flight[]) => {
  const count = (status: string) =>
    flights.filter(flight => normalizeFlightStatus(flight.flightStatus) === status).length;
  const plannedCount = count('PLANIFIE');
  const completedCount = count('EFFECTUE');
  const delayedCount = count('RETARDE');
  const cancelledCount = count('ANNULE');
  const onTimeCount = plannedCount + completedCount;
  const evaluatedCount = onTimeCount + delayedCount;
  const rate =
    evaluatedCount > 0 ? Number(((onTimeCount / evaluatedCount) * 100).toFixed(1)) : null;
  return { onTimeCount, evaluatedCount, delayedCount, cancelledCount, rate };
};

const buildFallbackAnalytics = (flights: Flight[]): Analytics => {
  const totalFlights = flights.length;
  const count = (status: string) =>
    flights.filter(flight => normalizeFlightStatus(flight.flightStatus) === status).length;
  const onTimeCount = count('PLANIFIE');
  const delayedCount = count('RETARDE');
  const cancelledCount = count('ANNULE');
  const inFlightCount = count('EN VOL');
  const effectueCount = count('EFFECTUE');
  // Indicateur simple de ponctualité pour le tableau de bord.
  // Le calcul serveur reste prioritaire lorsqu'il est disponible.
  const otpRate = computePunctuality(flights).rate ?? 0;
  return {
    metrics: {
      totalFlights,
      otpRate,
      onTimeCount,
      delayedCount,
      cancelledCount,
      inFlightCount,
      effectueCount,
    },
    distributions: {},
  };
};

/* ============================================================================
 * STATUS STYLES
 * ========================================================================== */

const STATUS_STYLES: Record<FlightStatus, StatusStyle> = {
  Scheduled: {
    label: 'Planifié',
    dot: 'bg-blue-500',
    badge: 'border-blue-200 bg-blue-50 text-blue-800',
    border: 'border-l-blue-500',
    card: 'hover:border-blue-200',
  },
  Delayed: {
    label: 'Retardé',
    dot: 'bg-amber-500',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    border: 'border-l-amber-500',
    card: 'hover:border-amber-200',
  },
  Cancelled: {
    label: 'Annulé',
    dot: 'bg-rose-500',
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
    border: 'border-l-rose-500',
    card: 'hover:border-rose-200',
  },
  'In-Flight': {
    label: 'En vol',
    dot: 'bg-white',
    badge: 'border-blue-700 bg-blue-700 text-white',
    border: 'border-l-emerald-600',
    card: 'hover:border-emerald-300',
  },
  Effectué: {
    label: 'Effectué',
    dot: 'bg-green-500',
    badge: 'border-green-200 bg-green-50 text-green-700',
    border: 'border-l-green-500',
    card: 'hover:border-green-200',
  },
  Planifié: {
    label: 'Planifié',
    dot: 'bg-blue-500',
    badge: 'border-blue-200 bg-blue-50 text-blue-800',
    border: 'border-l-emerald-500',
    card: 'hover:border-emerald-200',
  },
  Ponctuel: {
    label: 'Ponctuel',
    dot: 'bg-emerald-500',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    border: 'border-l-emerald-500',
    card: 'hover:border-emerald-200',
  },
  'On-Time': {
    label: 'Ponctuel',
    dot: 'bg-emerald-500',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    border: 'border-l-emerald-500',
    card: 'hover:border-emerald-200',
  },
  Retardé: {
    label: 'Retardé',
    dot: 'bg-amber-500',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    border: 'border-l-amber-500',
    card: 'hover:border-amber-200',
  },
  Annulé: {
    label: 'Annulé',
    dot: 'bg-rose-500',
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
    border: 'border-l-rose-500',
    card: 'hover:border-rose-200',
  },
  'En Vol': {
    label: 'En vol',
    dot: 'bg-white',
    badge: 'border-blue-700 bg-blue-700 text-white',
    border: 'border-l-emerald-600',
    card: 'hover:border-emerald-300',
  },
  Completed: {
    label: 'Effectué',
    dot: 'bg-green-500',
    badge: 'border-green-200 bg-green-50 text-green-700',
    border: 'border-l-green-500',
    card: 'hover:border-green-200',
  },
};

/* ============================================================================
 * WEATHER CONFIG
 * ========================================================================== */

const WEATHER_CONFIG = {
  extreme: {
    label: 'Extrême',
    icon: <CloudLightning className="h-3.5 w-3.5" />,
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
    recommendation:
      'Risque météo extrême. Vérification opérationnelle immédiate requise.',
  },
  critical: {
    label: 'Critique',
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
    badge: 'border-orange-200 bg-orange-50 text-orange-700',
    recommendation:
      'Risque élevé. Une adaptation de l’horaire ou de la route doit être envisagée.',
  },
  unstable: {
    label: 'Instable',
    icon: <CloudRain className="h-3.5 w-3.5" />,
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    recommendation:
      'Risque modéré de perturbation. Surveillance météo recommandée.',
  },
  favorable: {
    label: 'Favorable',
    icon: <Sun className="h-3.5 w-3.5" />,
    badge: 'border-green-200 bg-green-50 text-green-700',
    recommendation:
      'Conditions favorables. Aucune contrainte météo majeure détectée.',
  },
};

/* ============================================================================
 * PONCTUALITÉ — seuils d'affichage (repères visuels, pas une règle métier)
 * ========================================================================== */

const PUNCTUALITY_THRESHOLDS = { target: 90, watch: 75 } as const;

const getPunctualityLevel = (rate: number) => {
  if (rate >= PUNCTUALITY_THRESHOLDS.target) {
    return {
      label: 'Objectif atteint',
      icon: <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />,
      badge: 'border-blue-200 bg-blue-50 text-blue-800',
      bar: 'bg-blue-700',
    };
  }
  if (rate >= PUNCTUALITY_THRESHOLDS.watch) {
    return {
      label: 'À surveiller',
      icon: <Clock aria-hidden="true" className="h-3.5 w-3.5" />,
      badge: 'border-amber-200 bg-amber-50 text-amber-800',
      bar: 'bg-amber-500',
    };
  }
  return {
    label: 'Critique',
    icon: <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />,
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
    bar: 'bg-rose-600',
  };
};

const formatPercent = (value: number) =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value)} %`;

/** Part d'un effectif dans le total, ex. « 97,3 % du programme ». */
const formatShare = (value: number, total: number) =>
  total > 0 ? `${formatPercent((value / total) * 100)} du programme` : 'Aucun vol enregistré';

/** Sépare « jj/mm/aaaa hh:mm » en date et heure pour la mise en avant de l'heure. */
const splitDateTime = (value: string) => {
  const [date = '--/--/----', time = '--:--'] = value.split(' ');
  return { date, time };
};

/* ============================================================================
 * COMPOSANT PRINCIPAL
 * ========================================================================== */

export const DashboardGantt: React.FC = () => {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [selectedFlight, setSelectedFlight] = useState<Flight | null>(null);
  const [isFetching, setIsFetching] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('TOUS');
  const [page, setPage] = useState(1);
  // Horodatage du dernier chargement réussi : référence pour « prochains départs » et feedback « Mis à jour le ».
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const PAGE_SIZE = 10;

  /* ===========================================================================
   * FORMATTERS
   * =========================================================================== */
  const formatDateTime = useCallback((dateString?: string | null) => {
    if (!dateString) return '--/--/---- --:--';
    if (/^\d{2}:\d{2}$/.test(dateString)) return dateString;
    const parsedDate = new Date(dateString);
    if (Number.isNaN(parsedDate.getTime())) return dateString;
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(parsedDate).replace(',', '');
  }, []);
  const formatLocalIso = useCallback(
    (dateString?: string | null) => {
      if (!dateString) return '--/--/---- --:--';
      // Conserve l'heure locale fournie par l'API sans conversion de fuseau.
      const match = dateString.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
      if (!match) return formatDateTime(dateString);
      const [, year, month, day, hour, minute] = match;
      return `${day}/${month}/${year} ${hour}:${minute}`;
    },
    [formatDateTime],
  );
  const formatDuration = useCallback((minutes?: number | null) => {
    if (minutes == null || !Number.isFinite(minutes)) return '--';
    const total = Math.max(0, Math.round(minutes));
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    if (hours === 0) return `${rest} min`;
    if (rest === 0) return `${hours} h`;
    return `${hours} h ${rest.toString().padStart(2, '0')}`;
  }, []);
  const displayRoute = useCallback((flight: Flight) => {
    if (flight.route?.trim()) return flight.route;
    const stopovers = Array.isArray(flight.stopover)
      ? flight.stopover
      : typeof flight.stopover === 'string'
        ? flight.stopover
            .split(',')
            .map(value => value.trim())
            .filter(Boolean)
        : [];
    return [flight.origin, ...stopovers, flight.destination]
      .filter(Boolean)
      .join(' → ');
  }, []);

  /* ===========================================================================
   * CHARGEMENT
   * ===========================================================================
   * ✅ Backend Python (Flask, port 5000) :
   *      /flights           → pythonRequestJson
   *      /flights/analytics → pythonRequestJson
   *
   * =========================================================================== */
  const loadData = useCallback(async (signal?: AbortSignal) => {
    setIsFetching(true);
    setGlobalError(null);
    try {
      // ✅ VOLS — Python (Flask)
      const flightsList = await pythonRequestJson<Flight[]>('/flights', {
        method: 'GET',
        signal,
      });
      const normalizedFlights = Array.isArray(flightsList)
        ? flightsList.map(flight => ({
            ...flight,
            flightStatus: normalizeFlightStatusValue(
              flight.flight_status ?? flight.status ?? flight.flightStatus ?? '',
            ),
          }))
        : [];
      if (signal?.aborted) return;
      setFlights(normalizedFlights);
      // ✅ Analytics — Python (Flask)
      const [analyticsResult] = await Promise.allSettled([
        pythonRequestJson<Analytics>('/flights/analytics', { signal }),
      ]);
      // Analytics (Python)
      const fallbackAnalytics = buildFallbackAnalytics(normalizedFlights);
      if (signal?.aborted) return;
      if (analyticsResult.status === 'fulfilled' && analyticsResult.value) {
        const payload = analyticsResult.value;
        setAnalytics({
          ...payload,
          metrics: {
            ...fallbackAnalytics.metrics,
            ...(payload.metrics ?? {}),
          },
          distributions: payload.distributions ?? {},
        });
      } else {
        setAnalytics(fallbackAnalytics);
      }
      setLoadedAt(Date.now());
    } catch (error: unknown) {
      // ✅ AbortError ignoré silencieusement
      if (isAbortError(error)) return;
      console.error("Erreur d'appel API :", error);
      setGlobalError(
        getFriendlyError(error, 'Impossible de se connecter au serveur central.'),
      );
    } finally {
      if (!signal?.aborted) setIsFetching(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    // Appel différé d’une micro-tâche : évite un setState synchrone dans l’effet.
    void Promise.resolve().then(() => loadData(controller.signal));
    return () => controller.abort();
  }, [loadData]);

  /* ===========================================================================
   * MÉTÉO
   * =========================================================================== */
  const getWeatherIndicator = useCallback(
    (severity: number): WeatherIndicator => {
      const value = normalizeSeverity(severity);
      if (value >= 0.8) return WEATHER_CONFIG.extreme;
      if (value >= 0.7) return WEATHER_CONFIG.critical;
      if (value >= 0.4) return WEATHER_CONFIG.unstable;
      return WEATHER_CONFIG.favorable;
    },
    [],
  );

  /* ===========================================================================
   * DERIVED
   * =========================================================================== */
  const effectiveAnalytics = useMemo(
    () => analytics ?? buildFallbackAnalytics(flights),
    [analytics, flights],
  );
  const { metrics } = effectiveAnalytics;
  const operationalSummary = useMemo(() => {
    const unassignedFlights = flights.filter(
      flight => !flight.aircraft || flight.aircraft === UNASSIGNED_AIRCRAFT,
    ).length;
    const weatherAlerts = flights.filter(
      flight => normalizeSeverity(flight.weatherSeverity) >= 0.7,
    ).length;
    const aircraftInProgram = new Set(
      flights
        .map(flight => flight.aircraft)
        .filter(aircraft => aircraft && aircraft !== UNASSIGNED_AIRCRAFT),
    ).size;
    return { unassignedFlights, weatherAlerts, aircraftInProgram };
  }, [flights]);
  const sortedFlights = useMemo(
    () =>
      [...flights].sort(
        (first, second) =>
          new Date(first.departure).getTime() -
          new Date(second.departure).getTime(),
      ),
    [flights],
  );
  // Indicateurs dérivés affichés une seule fois sur l'écran (pas de doublon).
  const weatherVigilanceCount = useMemo(
    () => flights.filter(flight => normalizeSeverity(flight.weatherSeverity) >= 0.4).length,
    [flights],
  );
  /*
   * Ponctualité : l'endpoint Flask /flights/analytics renvoie otpRate =
   * part des vols encore « Scheduled » sur le total (≈ 1 % lorsque presque
   * tous les vols sont effectués), ce qui n'est pas un taux de ponctualité.
   * On affiche donc le calcul local, déjà utilisé en repli :
   * (planifiés + effectués) / (planifiés + effectués + retardés).
   */
  const punctuality = useMemo(() => computePunctuality(flights), [flights]);
  const punctualityRate = punctuality.rate;
  const punctualityLevel = getPunctualityLevel(punctualityRate ?? 0);
  const punctualityBasis = punctualityRate === null
    ? 'Aucun vol à évaluer'
    : `${punctuality.onTimeCount} vol${punctuality.onTimeCount > 1 ? 's' : ''} sans retard sur ${punctuality.evaluatedCount}`
      + ` · ${punctuality.delayedCount} retardé${punctuality.delayedCount > 1 ? 's' : ''}`
      + (punctuality.cancelledCount > 0
        ? ` · ${punctuality.cancelledCount} annulé${punctuality.cancelledCount > 1 ? 's' : ''} exclu${punctuality.cancelledCount > 1 ? 's' : ''}`
        : ' · annulés exclus');
  const punctualityFormula =
    'Taux de ponctualité = (vols planifiés + vols effectués) ÷ (planifiés + effectués + retardés) × 100. '
    + 'Les vols annulés et en cours sont exclus.';
  const isInitialLoading = isFetching && !flights.length;

  const filteredFlights = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('fr');
    return sortedFlights.filter(flight => {
      const matchesStatus = statusFilter === 'TOUS' ||
        normalizeFlightStatus(flight.flightStatus) === statusFilter;
      const matchesSearch = !needle || [
        flight.flightNumber, flight.origin, flight.destination,
        flight.route, flight.aircraft, flight.aircraftModel,
      ].some(value => String(value ?? '').toLocaleLowerCase('fr').includes(needle));
      return matchesStatus && matchesSearch;
    });
  }, [sortedFlights, search, statusFilter]);

  // Pagination appliquée après recherche et filtres.
  const totalPages = Math.max(1, Math.ceil(filteredFlights.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedFlights = useMemo(
    () => filteredFlights.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredFlights, currentPage],
  );

  // Ne jamais afficher une référence technique (UUID) sous l'aéronef.
  const getAircraftDisplay = (flight: Flight): string => {
    const isUUID = (text: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text.trim());
    const label = [flight.aircraftModel, flight.aircraft]
      .find(value => value && !isUUID(value) && value !== UNASSIGNED_AIRCRAFT);
    return label || 'Non affecté';
  };

  const upcomingFlights = useMemo(() => {
    if (loadedAt == null) return [];
    const now = loadedAt;
    return sortedFlights.filter(flight => {
      const time = Date.parse(flight.departure);
      return Number.isFinite(time) && time >= now &&
        !['ANNULE', 'EFFECTUE'].includes(normalizeFlightStatus(flight.flightStatus));
    }).slice(0, 3);
  }, [sortedFlights, loadedAt]);

  const criticalWeather = useMemo(() =>
    [...flights]
      .filter(flight => normalizeSeverity(flight.weatherSeverity) >= 0.4)
      .sort((a, b) => normalizeSeverity(b.weatherSeverity) - normalizeSeverity(a.weatherSeverity))
      .slice(0, 3), [flights]);

  const statusFilters = [
    { value: 'TOUS', label: 'Tous' },
    { value: 'PLANIFIE', label: 'Planifiés' },
    { value: 'EN VOL', label: 'En vol' },
    { value: 'RETARDE', label: 'Retardés' },
    { value: 'EFFECTUE', label: 'Effectués' },
    { value: 'ANNULE', label: 'Annulés' },
  ];

  const applyStatusFilter = (value: string) => {
    setStatusFilter(value);
    setPage(1);
    document.getElementById('flights-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const shareOfTotal = (value: number) => formatShare(value, metrics.totalFlights);

  return (
    <main className="mx-auto w-full max-w-[1640px] min-w-0 space-y-4 bg-white p-3 sm:bg-slate-50/70 sm:p-4 lg:p-5">
      {globalError && (
        <AlertMessage title="Erreur de chargement" message={globalError} onClose={() => setGlobalError(null)} />
      )}

      {/*
        Grille : sur grand écran, colonne principale + colonne de priorités (sticky).
        En dessous de xl, l'ordre du DOM place les priorités juste après les KPI,
        avant les cartes secondaires et le tableau.
      */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* 1. Indicateurs clés — cliquables pour filtrer le tableau. */}
        <section aria-label="Indicateurs clés du programme" className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4 xl:col-start-1 xl:row-start-1">
          <KpiCard tone="blue" label="Vols enregistrés" value={metrics.totalFlights} sub="Programme global" icon={<CalendarDays className="h-4 w-4" />} loading={isInitialLoading} active={statusFilter === 'TOUS'} onClick={() => applyStatusFilter('TOUS')} />
          <KpiCard tone="green" label="Vols effectués" value={metrics.effectueCount} sub={shareOfTotal(metrics.effectueCount)} icon={<CheckCircle2 className="h-4 w-4" />} loading={isInitialLoading} active={statusFilter === 'EFFECTUE'} onClick={() => applyStatusFilter('EFFECTUE')} />
          <KpiCard tone="amber" label="Vols retardés" value={metrics.delayedCount} sub={metrics.delayedCount > 0 ? `${shareOfTotal(metrics.delayedCount)} · suivi requis` : 'Aucun retard'} icon={<Clock className="h-4 w-4" />} loading={isInitialLoading} active={statusFilter === 'RETARDE'} onClick={() => applyStatusFilter('RETARDE')} />
          <KpiCard tone="rose" label="Vols annulés" value={metrics.cancelledCount} sub={shareOfTotal(metrics.cancelledCount)} icon={<XCircle className="h-4 w-4" />} loading={isInitialLoading} active={statusFilter === 'ANNULE'} onClick={() => applyStatusFilter('ANNULE')} />
        </section>

        {/* 2. Priorités opérateur OCC : points d'attention + prochains départs. */}
        <aside aria-label="Priorités opérationnelles" className="grid min-w-0 gap-4 md:grid-cols-2 xl:sticky xl:top-4 xl:col-start-2 xl:row-span-3 xl:row-start-1 xl:grid-cols-1">
          <article className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
            <CardHeader eyebrow="À traiter" title="Points d'attention" icon={<AlertTriangle className="h-4 w-4" />} />
            <ul className="divide-y divide-slate-100">
              <AttentionItem
                icon={<Plane className="h-4 w-4" />}
                label="Vols à affecter"
                description="Sans aéronef attribué"
                value={operationalSummary.unassignedFlights}
                tone="amber"
                loading={isInitialLoading}
              />
              <AttentionItem
                icon={<CloudLightning className="h-4 w-4" />}
                label="Risque météo critique"
                description="Indice critique ou extrême"
                value={operationalSummary.weatherAlerts}
                tone="rose"
                loading={isInitialLoading}
              />
            </ul>
          </article>

          <article className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
            <CardHeader eyebrow="Départs à venir" title="Prochains départs" icon={<PlaneTakeoff className="h-4 w-4" />} />
            <div className="p-3">
              {isInitialLoading ? (
                <div className="space-y-2" aria-busy="true" aria-label="Chargement des départs">
                  {[0, 1].map(i => <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100" />)}
                </div>
              ) : upcomingFlights.length ? (
                <ol className="space-y-2">
                  {upcomingFlights.map(flight => {
                    const status = STATUS_STYLES[String(flight.flightStatus)] ?? STATUS_STYLES.Scheduled;
                    const { date, time } = splitDateTime(formatLocalIso(flight.localDeparture || flight.departure));
                    return (
                      <li key={flight.refFlight}>
                        <button
                          type="button"
                          onClick={() => setSelectedFlight(flight)}
                          aria-label={`Vol ${flight.flightNumber}, ${flight.origin} vers ${flight.destination}, départ le ${date} à ${time}, ${status.label}. Voir les détails`}
                          className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-2.5 text-left transition hover:border-blue-300 hover:bg-blue-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                        >
                          <span className="flex w-16 shrink-0 flex-col items-center rounded-md bg-blue-50 py-1.5 text-blue-900">
                            <span className="text-base font-bold leading-5 tabular-nums">{time}</span>
                            <span className="text-[11px] tabular-nums text-blue-700">{date.slice(0, 5)}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-900">{flight.origin} → {flight.destination}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-xs font-semibold text-blue-800">{flight.flightNumber}</span>
                              <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${status.badge}`}>
                                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                                {status.label}
                              </span>
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <EmptyState icon={<CalendarDays className="h-4 w-4" />} title="Aucun départ à venir" text="Aucun vol planifié après l'heure actuelle dans les données chargées." />
              )}
            </div>
          </article>
        </aside>

        {/* 3. Cartes de contexte : état du programme + météo. */}
        <section aria-label="État du programme et météo" className="grid min-w-0 gap-4 lg:grid-cols-2 xl:col-start-1 xl:row-start-2">
          <article className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
            <CardHeader eyebrow="Centre des opérations" title="État du programme" icon={<Gauge className="h-4 w-4" />} />
            <div className="flex flex-1 flex-col gap-3 p-4">
              <dl className="grid grid-cols-3 gap-2">
                <StatTile icon={<PlaneTakeoff className="h-4 w-4" />} label="Programmés" value={metrics.onTimeCount} />
                <StatTile icon={<Plane className="h-4 w-4" />} label="En vol" value={metrics.inFlightCount} />
                <StatTile icon={<PlaneLanding className="h-4 w-4" />} label="Aéronefs mobilisés" value={operationalSummary.aircraftInProgram} />
              </dl>
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-600">Ponctualité</p>
                  {punctualityRate !== null && (
                    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${punctualityLevel.badge}`}>
                      {punctualityLevel.icon}{punctualityLevel.label}
                    </span>
                  )}
                </div>
                <p
                  className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900"
                  title={punctualityFormula}
                >
                  {punctualityRate === null ? '—' : formatPercent(punctualityRate)}
                </p>
                <div
                  role="meter"
                  aria-label="Taux de ponctualité"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(punctualityRate ?? 0)}
                  aria-valuetext={punctualityRate === null
                    ? punctualityBasis
                    : `${formatPercent(punctualityRate)}, ${punctualityLevel.label}, ${punctualityBasis}`}
                  className="relative mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
                >
                  <div className={`h-full rounded-full ${punctualityLevel.bar}`} style={{ width: `${Math.min(100, Math.max(0, punctualityRate ?? 0))}%` }} />
                </div>
                <p className="mt-2 text-[11px] leading-4 text-slate-500 tabular-nums" title={punctualityFormula}>
                  {punctualityBasis}
                </p>
              </div>
            </div>
          </article>

          <article className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
            <CardHeader
              eyebrow="Surveillance des risques"
              title="Conditions météo"
              icon={<CloudRain className="h-4 w-4" />}
              action={
                <span className={`inline-flex shrink-0 items-center rounded-md border px-2 py-1 text-[11px] font-semibold ${weatherVigilanceCount ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                  {weatherVigilanceCount} en vigilance
                </span>
              }
            />
            <div className="flex flex-1 flex-col gap-3 p-4">
              {criticalWeather.length ? (
                <ul className="space-y-2">
                  {criticalWeather.map(flight => {
                    const weather = getWeatherIndicator(flight.weatherSeverity);
                    return (
                      <li key={flight.refFlight}>
                        <button type="button" onClick={() => setSelectedFlight(flight)} title={weather.recommendation} aria-label={`Vol ${flight.flightNumber}, ${flight.origin} vers ${flight.destination}, météo ${weather.label}. Voir les détails`} className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-left transition hover:border-blue-300 hover:bg-blue-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-900">{flight.flightNumber}</span>
                            <span className="mt-0.5 block truncate text-xs text-slate-500">{flight.origin} → {flight.destination}</span>
                          </span>
                          <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${weather.badge}`}>{weather.icon}{weather.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState
                  tone="ok"
                  icon={<Sun className="h-4 w-4" />}
                  title="Aucune alerte météo"
                  text={isInitialLoading ? 'Chargement des données météo…' : 'Conditions favorables sur l’ensemble des vols chargés.'}
                />
              )}
              {/* Légende des niveaux : guidage, l'information n'est pas portée que par la couleur. */}
              <div className="mt-auto border-t border-slate-100 pt-3">
                <p className="text-[11px] font-semibold text-slate-500">Niveaux de risque</p>
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Légende des niveaux de risque météo">
                  {[WEATHER_CONFIG.favorable, WEATHER_CONFIG.unstable, WEATHER_CONFIG.critical, WEATHER_CONFIG.extreme].map(level => (
                    <li key={level.label} title={level.recommendation} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${level.badge}`}>{level.icon}{level.label}</li>
                  ))}
                </ul>
              </div>
            </div>
          </article>
        </section>

        {/* 4. Tableau paginé du programme. */}
        <section id="flights-section" aria-labelledby="flights-heading" className="min-w-0 scroll-mt-4 overflow-hidden rounded-xl border-0 bg-white shadow-sm md:border md:border-slate-200 xl:col-start-1 xl:row-start-3">
          <CardHeader
            eyebrow="Programme"
            title="Programmation des vols"
            titleId="flights-heading"
            icon={<CalendarDays className="h-4 w-4" />}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-500" aria-live="polite">
                  {isFetching ? 'Actualisation…' : loadedAt ? `Mis à jour le ${formatDateTime(new Date(loadedAt).toISOString())}` : ''}
                </span>
                <button type="button" onClick={() => void loadData()} disabled={isFetching} aria-busy={isFetching} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-800 px-3 text-xs font-semibold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"><RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}/>Actualiser</button>
              </div>
            }
          />
          <div className="border-b border-slate-100 px-4 pb-4 sm:px-5">
            <p className="text-xs text-slate-500">{filteredFlights.length} résultat{filteredFlights.length !== 1 ? 's' : ''} · {PAGE_SIZE} vols/page · Cliquez sur un numéro de vol pour les détails</p>
            <div className="mt-3 flex flex-col gap-3">
              <label className="relative block"><span className="sr-only">Rechercher un vol, aéroport ou appareil</span><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e => {setSearch(e.target.value); setPage(1);}} placeholder="Rechercher : vol, aéroport, aéronef…" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"/>{search && <button type="button" onClick={() => {setSearch('');setPage(1);}} aria-label="Effacer la recherche" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"><X className="h-4 w-4"/></button>}</label>
              <div className="flex flex-wrap items-center gap-2"><Filter aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400"/><div role="group" aria-label="Filtrer les vols par statut" className="flex min-w-0 flex-wrap gap-1.5">
                {statusFilters.map(filter => <button key={filter.value} type="button" onClick={() => {setStatusFilter(filter.value); setPage(1);}} aria-pressed={statusFilter === filter.value} className="ui-filter-chip">{filter.label}</button>)}
              </div></div>
            </div>
          </div>

          {isFetching && flights.length === 0 ? (
            <div className="space-y-2 p-4" aria-label="Chargement des vols" aria-busy="true">{[0,1,2,3].map(i=><div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100"/>)}</div>
          ) : !filteredFlights.length ? (
            <div className="py-12 text-center"><Search aria-hidden="true" className="mx-auto h-8 w-8 text-slate-300"/><p className="mt-2 text-sm font-semibold text-slate-800">Aucun vol trouvé</p><p className="mt-1 text-xs text-slate-500">Modifiez les critères de recherche.</p><button type="button" onClick={() => {setSearch('');setStatusFilter('TOUS');setPage(1);}} className="mt-4 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2">Réinitialiser les filtres</button></div>
          ) : (
            <>
              {/* Lignes accessibles sur ordinateur, tableau adapté à la largeur de la colonne gauche. */}
              <div className="hidden min-w-0 xl:block">
                <table className="w-full table-fixed border-collapse text-left text-[11px] 2xl:text-xs">
                  <caption className="sr-only">Vols, itinéraires, horaires, météo, statuts et détails</caption>
                  <colgroup><col style={{width:'12%'}}/><col style={{width:'20%'}}/><col style={{width:'20%'}}/><col style={{width:'9%'}}/><col style={{width:'14%'}}/><col style={{width:'12%'}}/><col style={{width:'13%'}}/></colgroup>
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-600"><tr>{['Vol', 'Départ', 'Arrivée', 'Durée', 'Aéronef', 'Météo', 'Statut'].map(label=><th scope="col" key={label} className="px-2.5 py-3 font-semibold">{label}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedFlights.map(flight => {
                      const status = STATUS_STYLES[String(flight.flightStatus)] ?? STATUS_STYLES.Scheduled;
                      const weather = getWeatherIndicator(flight.weatherSeverity);
                      return (
                        <tr key={flight.refFlight} className="transition-colors hover:bg-blue-50/60">
                          <td className="px-2.5 py-3.5 align-middle"><button type="button" onClick={() => setSelectedFlight(flight)} title={`Détails du vol ${flight.flightNumber}`} className="inline-flex max-w-full items-center gap-1 rounded font-bold text-blue-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"><Plane aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/><span className="min-w-0 break-words underline-offset-2">{flight.flightNumber || '—'}</span></button></td>
                          <td className="px-2.5 py-3.5 align-middle"><p className="font-bold text-slate-900">{flight.origin || '—'}</p><p className="mt-1 leading-4 tabular-nums text-slate-600">{formatLocalIso(flight.localDeparture || flight.departure)}</p></td>
                          <td className="px-2.5 py-3.5 align-middle"><p className="font-bold text-slate-900">{flight.destination || '—'}</p><p className="mt-1 leading-4 tabular-nums text-slate-600">{formatLocalIso(flight.localArrival || flight.arrival)}</p></td>
                          <td className="px-2.5 py-3.5 align-middle font-medium tabular-nums text-slate-700">{formatDuration(flight.durationMinutes)}</td>
                          <td className="break-words px-2.5 py-3.5 align-middle font-medium text-slate-800">{getAircraftDisplay(flight)}</td>
                          <td className="px-2.5 py-3.5 align-middle"><span title={weather.recommendation} className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-semibold ${weather.badge}`}>{weather.icon}<span className="min-w-0 break-words">{weather.label}</span></span></td>
                          <td className="px-2.5 py-3.5 align-middle"><span className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-semibold ${status.badge}`}><span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`}/><span className="min-w-0 break-words">{status.label}</span></span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Mobile : cartes compactes cliquables avec toutes les informations. */}
              <div className="divide-y divide-slate-100 xl:hidden">
                {paginatedFlights.map(flight => {
                  const status = STATUS_STYLES[String(flight.flightStatus)] ?? STATUS_STYLES.Scheduled;
                  const weather = getWeatherIndicator(flight.weatherSeverity);
                  return <button key={flight.refFlight} type="button" onClick={() => setSelectedFlight(flight)} className="block w-full p-4 text-left transition hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400">
                    <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-sm font-bold text-blue-900"><Plane aria-hidden="true" className="h-4 w-4"/>{flight.flightNumber}</span><span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${status.badge}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${status.dot}`}/>{status.label}</span></div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><p className="text-slate-500">Départ</p><p className="font-bold text-slate-900">{flight.origin}</p><p className="tabular-nums text-slate-600">{formatLocalIso(flight.localDeparture || flight.departure)}</p></div><div><p className="text-slate-500">Arrivée</p><p className="font-bold text-slate-900">{flight.destination}</p><p className="tabular-nums text-slate-600">{formatLocalIso(flight.localArrival || flight.arrival)}</p></div><div><p className="text-slate-500">Aéronef</p><p className="font-semibold text-slate-900">{getAircraftDisplay(flight)}</p></div><div><p className="text-slate-500">Durée · Météo</p><p className="font-semibold text-slate-900">{formatDuration(flight.durationMinutes)} · {weather.label}</p></div></div>
                    <p className="mt-3 text-right text-xs font-semibold text-blue-800">Voir les détails →</p>
                  </button>;
                })}
              </div>
            </>
          )}
          {totalPages > 1 && <nav aria-label="Pagination des vols" className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] font-medium text-slate-500">{(currentPage-1)*PAGE_SIZE+1}–{Math.min(currentPage*PAGE_SIZE,filteredFlights.length)} sur {filteredFlights.length} vols</p>
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)} className={PAGER_BUTTON}>Précédent</button>
              {Array.from({length:totalPages},(_,i)=>i+1).filter(n=>n===1||n===totalPages||Math.abs(n-currentPage)<=1).map((n,i,arr)=><React.Fragment key={n}>{i>0&&n-arr[i-1]>1&&<span aria-hidden="true" className="px-1 text-slate-400">…</span>}<button type="button" onClick={()=>setPage(n)} aria-current={n===currentPage?'page':undefined} aria-label={`Page ${n}`} className={n===currentPage ? `${PAGER_BUTTON} min-w-8 border-blue-800 bg-blue-800 text-white hover:bg-blue-900` : `${PAGER_BUTTON} min-w-8`}>{n}</button></React.Fragment>)}
              <button type="button" disabled={currentPage===totalPages} onClick={()=>setPage(currentPage+1)} className={PAGER_BUTTON}>Suivant</button>
            </div>
          </nav>}
        </section>
      </div>
      <FlightDetailsModal selectedFlight={selectedFlight} onClose={()=>setSelectedFlight(null)} statusStyles={STATUS_STYLES} formatDateTime={formatDateTime} formatLocalIso={formatLocalIso} formatDuration={formatDuration} displayRoute={displayRoute} getWeatherIndicator={getWeatherIndicator}/>
    </main>
  );
};

/* ============================================================================
 * SOUS-COMPOSANTS DE PRÉSENTATION
 * ========================================================================== */

const PAGER_BUTTON =
  'rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400';

/** En-tête de carte homogène : icône à gauche, sur-titre en capitales, titre, action à droite. */
const CardHeader: React.FC<{
  eyebrow: string;
  title: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  titleId?: string;
}> = ({ eyebrow, title, icon, action, titleId }) => (
  <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-800">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">{eyebrow}</p>
        <h2 id={titleId} className="truncate text-base font-bold leading-6 text-slate-900">{title}</h2>
      </div>
    </div>
    {action}
  </header>
);

const StatTile: React.FC<{ icon: React.ReactNode; label: string; value: number }> = ({ icon, label, value }) => (
  <div className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-slate-50/60 p-3">
    <dt className="flex items-center gap-1.5 text-[11px] font-semibold leading-4 text-slate-600">
      <span aria-hidden="true" className="shrink-0 text-blue-700">{icon}</span>
      <span className="min-w-0">{label}</span>
    </dt>
    <dd className="mt-auto pt-1.5 text-xl font-bold tabular-nums text-slate-900">{value}</dd>
  </div>
);

const ATTENTION_TONES = {
  amber: { chip: 'bg-amber-50 text-amber-700', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  rose: { chip: 'bg-rose-50 text-rose-700', badge: 'border-rose-200 bg-rose-50 text-rose-700' },
} as const;

/** Ligne de priorité : la valeur et le libellé d'état (« À traiter » / « Rien à signaler ») ne reposent pas que sur la couleur. */
const AttentionItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  description: string;
  value: number;
  tone: keyof typeof ATTENTION_TONES;
  loading?: boolean;
}> = ({ icon, label, description, value, tone, loading = false }) => {
  const hasIssue = value > 0;
  const styles = ATTENTION_TONES[tone];
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${hasIssue ? styles.chip : 'bg-slate-100 text-slate-500'}`}>
        {hasIssue ? icon : <CheckCircle2 className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {loading ? (
          <span className="h-6 w-8 animate-pulse rounded bg-slate-100" />
        ) : (
          <>
            <span className={`text-xl font-bold leading-6 tabular-nums ${hasIssue ? 'text-slate-900' : 'text-slate-500'}`}>{value}</span>
            <span className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${hasIssue ? styles.badge : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
              {hasIssue ? 'À traiter' : 'Rien à signaler'}
            </span>
          </>
        )}
      </div>
    </li>
  );
};

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text: string; tone?: 'ok' | 'neutral' }> = ({ icon, title, text, tone = 'neutral' }) => (
  <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-3">
    <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone === 'ok' ? 'bg-blue-50 text-blue-700' : 'bg-white text-slate-500'}`}>{icon}</span>
    <div className="min-w-0">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="text-xs text-slate-500">{text}</p>
    </div>
  </div>
);

const KPI_TONES = {
  blue: { accent: 'border-t-blue-700', icon: 'bg-blue-50 text-blue-800', skeleton: 'bg-blue-50', ring: 'ring-blue-400' },
  green: { accent: 'border-t-green-600', icon: 'bg-green-50 text-green-700', skeleton: 'bg-green-50', ring: 'ring-green-500' },
  amber: { accent: 'border-t-amber-500', icon: 'bg-amber-50 text-amber-700', skeleton: 'bg-amber-50', ring: 'ring-amber-400' },
  rose: { accent: 'border-t-rose-600', icon: 'bg-rose-50 text-rose-700', skeleton: 'bg-rose-50', ring: 'ring-rose-400' },
} as const;

/** Carte KPI : libellé + icône en haut, chiffre dominant, contexte en dessous. Cliquable pour filtrer le tableau. */
const KpiCard: React.FC<{
  tone: keyof typeof KPI_TONES;
  label: string;
  value: number | string;
  sub: string;
  icon: React.ReactNode;
  loading?: boolean;
  active?: boolean;
  onClick?: () => void;
}> = ({ tone, label, value, sub, icon, loading = false, active = false, onClick }) => {
  const styles = KPI_TONES[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`Filtrer le tableau : ${label.toLocaleLowerCase('fr')}`}
      className={`flex min-w-0 flex-col rounded-xl border border-t-[3px] border-slate-200 bg-white p-3.5 text-left shadow-sm transition hover:bg-slate-50/60 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 sm:p-4 ${styles.accent} ${active ? `ring-1 ${styles.ring}` : ''}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="min-w-0 text-xs font-semibold leading-4 text-slate-600">{label}</span>
        <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${styles.icon}`}>{icon}</span>
      </span>
      {loading
        ? <span className={`mt-2 block h-8 w-14 animate-pulse rounded ${styles.skeleton}`} />
        : <span className="mt-1.5 block text-[28px] font-bold leading-9 tabular-nums tracking-tight text-slate-950">{value}</span>}
      <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{sub}</span>
    </button>
  );
};

const AlertMessage: React.FC<{
  title: string;
  message: string;
  onClose: () => void;
}> = ({ title, message, onClose }) => (
  <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-white px-4 py-3.5 shadow-sm" role="alert">
    <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
    <div className="min-w-0 flex-1"><p className="text-sm font-bold text-red-800">{title}</p><p className="mt-0.5 text-sm text-slate-600">{message}</p></div>
    <button type="button" onClick={onClose} aria-label="Fermer l’alerte" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
  </div>
);

export default DashboardGantt;
