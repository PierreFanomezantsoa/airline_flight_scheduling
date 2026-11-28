import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Info,
  Mail,
  Pencil,
  Plane,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Skeleton } from '../../components/Skeleton';
import { ActionButton } from '../../components/ActionButton';
import { RowActionMenu } from '../../components/RowActionMenu';
import { useToast } from '../../components/ToastProvider';
import {
  ApiError,
  authFetch,
  getAuthSession,
  getCrewMembers,
  type PublicUser,
} from '../Api/apiService';
import { SearchableDropdown } from './SearchableDropdown';

/* ============================================================================
 * ENDPOINTS
 * ========================================================================== */
const CREW_ASSIGNMENTS_ENDPOINT = '/crew-assignments';
const FLIGHTS_ENDPOINT = '/flights';
const ITEMS_PER_PAGE = 10;

/* ============================================================================
 * DESIGN TOKENS
 * ========================================================================== */
const FOCUS_RING =
  'outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10';

/* ============================================================================
 * TYPES
 * ========================================================================== */
type CrewRole =
  | 'Captain'
  | 'First Officer'
  | 'Purser'
  | 'Cabin Crew'
  | 'Other';
type FlightStatus =
  | 'Scheduled'
  | 'Delayed'
  | 'Cancelled'
  | 'In-Flight'
  | 'Effectué'
  | 'Planifié'
  | 'Retardé'
  | 'Annulé'
  | 'En Vol'
  | string;
interface Flight {
  refFlight: string;
  flightNumber?: string;
  depAirportCode?: string;
  arrAirportCode?: string;
  departureTime?: string;
  arrivalTime?: string;
  flightStatus?: FlightStatus;
  refAircraft?: string | null;
}
interface CrewAssignment {
  refCrewAssign: string;
  refFlight?: string;
  flight?: Flight;
  refUser?: string;
  user?: PublicUser;
  crewRole?: CrewRole;
  restBeforeHrs?: number | null;
}
interface CrewForm {
  refFlight: string;
  refUser: string;
  crewRole: CrewRole;
}
interface MessageState {
  type: 'success' | 'error' | 'info';
  title?: string;
  text: string;
}
interface ApiPayload<T> {
  data?: T;
  message?: unknown;
  error?: unknown;
  code?: string;
}

/* ============================================================================
 * ROLES
 * ========================================================================== */
const CREW_ROLES: CrewRole[] = ['Captain', 'First Officer', 'Purser', 'Cabin Crew', 'Other'];
const ROLE_LABELS: Record<CrewRole, string> = {
  Captain: 'Commandant de bord',
  'First Officer': 'Copilote',
  Purser: 'Chef de cabine',
  'Cabin Crew': 'Personnel de cabine',
  Other: 'Autre',
};
const ROLE_STYLES: Record<CrewRole, string> = {
  Captain: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/70',
  'First Officer': 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/70',
  Purser: 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/70',
  'Cabin Crew': 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70',
  Other: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200',
};

/* ============================================================================
 * HELPERS
 * ========================================================================== */

function normalizeArray<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const data = (payload as ApiPayload<T[]>).data;
    if (Array.isArray(data)) return data;
  }
  return [];
}

function formatRole(role?: string | null): string {
  if (!role) return 'Non défini';
  return ROLE_LABELS[role as CrewRole] ?? role;
}

function safeDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateTime(value?: string | null): string {
  const date = safeDate(value);
  if (!date) return '--';
  return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function normalizeStatus(value?: string | null): string {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function isAssignableFlight(flight: Flight): boolean {
  const status = normalizeStatus(flight.flightStatus);
  return ['scheduled', 'planifie', 'delayed', 'retarde'].includes(status);
}

function getAssignmentFlightId(assignment: CrewAssignment): string {
  return assignment.refFlight || assignment.flight?.refFlight || '';
}

function getAssignmentUserId(assignment: CrewAssignment): string {
  return assignment.refUser || assignment.user?.refUser || '';
}

function getFlightStatusStyle(status?: string): string {
  const normalized = normalizeStatus(status);
  if (['delayed', 'retarde'].includes(normalized))
    return 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/70';
  if (['cancelled', 'annule'].includes(normalized))
    return 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/70';
  if (normalized === 'effectue')
    return 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/70';
  if (['in-flight', 'en flight'].includes(normalized))
    return 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70';
  return 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200';
}

async function getErrorPayload(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function extractApiError(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const data = payload as {
    code?: string;
    message?: string | string[] | { code?: string; message?: string };
    error?: string;
  };
  if (Array.isArray(data.message)) return data.message.join(' | ');
  if (data.code === 'CREW_OVERLAP') {
    return typeof data.message === 'string'
      ? data.message
      : 'Ce membre est déjà affecté à un autre flight pendant cette période.';
  }
  if (data.code === 'CREW_REST') {
    return typeof data.message === 'string'
      ? data.message
      : 'Le temps minimal de repos équipage n’est pas respecté.';
  }
  if (typeof data.message === 'object' && data.message !== null) {
    if (data.message.code === 'CREW_OVERLAP') {
      return data.message.message || 'Ce membre est déjà affecté à un autre flight pendant cette période.';
    }
    if (data.message.code === 'CREW_REST') {
      return data.message.message || 'Le temps minimal de repos équipage n’est pas respecté.';
    }
    return data.message.message || fallback;
  }
  if (typeof data.message === 'string') return data.message;
  if (data.error) return String(data.error);
  return fallback;
}

/**
 * Transforme une erreur quelconque (ApiError, Error, inconnu) en message lisible.
 * Adapté aux deux environnements dev / prod.
 */

function getFriendlyError(
  error: unknown,
  fallback = 'Une erreur est survenue.',
): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 0:
        return 'Impossible de contacter le serveur. Vérifiez votre connexion.';
      case 401:
        return 'Votre session a expiré. Veuillez vous reconnecter.';
      case 403:
        return "Mode consultation : cette action est réservée aux utilisateurs autorisés.";
      case 404:
        return 'Ressource introuvable.';
      case 409:
        return error.message || 'Un conflit empêche cette action.';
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


function isForbiddenError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

function getActionMessage(
  error: unknown,
  fallback: string,
  errorTitle = 'Action non réalisée',
): MessageState {
  if (error instanceof ApiError && error.status === 403) {
    return {
      type: 'info',
      title: 'Accès limité',
      text: 'Mode consultation : la gestion des affectations d’équipage est réservée aux utilisateurs autorisés.',
    };
  }

  if (error instanceof ApiError && error.status === 409) {
    const details =
      error.details && typeof error.details === 'object'
        ? (error.details as { code?: unknown; message?: unknown })
        : null;
    const nestedMessage =
      details?.message && typeof details.message === 'object'
        ? (details.message as { code?: unknown })
        : null;
    const code = details?.code ?? nestedMessage?.code;
    const conflictTitle =
      code === 'CREW_OVERLAP'
        ? 'Chevauchement des affectations'
        : code === 'CREW_REST'
          ? 'Temps de repos insuffisant'
          : undefined;

    if (conflictTitle) {
      return {
        type: 'error',
        title: conflictTitle,
        text: getFriendlyError(error, fallback),
      };
    }
  }

  return {
    type: 'error',
    title: errorTitle,
    text: getFriendlyError(error, fallback),
  };
}

/**
 * Requête JSON authentifiée, lève une ApiError en cas d'échec.
 */

async function requestJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await authFetch(path, options);
  if (!response.ok) {
    const payload = await getErrorPayload(response);
    throw new ApiError(
      extractApiError(payload, `Erreur serveur HTTP ${response.status}`),
      response.status,
      payload,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/* ============================================================================
 * SOUS-COMPOSANTS
 * ========================================================================== */

function AlertBanner({
  type,
  title,
  text,
  onClose,
}: {
  type: 'success' | 'error' | 'info';
  title?: string;
  text: string;
  onClose: () => void;
}) {
  const config = {
    success: {
      ring: 'border-emerald-200 bg-emerald-50/70',
      icon: 'bg-emerald-100 text-emerald-700',
      title: 'text-emerald-800',
      body: 'text-emerald-700',
      Icon: CheckCircle2,
      label: 'Confirmation',
    },
    error: {
      ring: 'border-rose-200 bg-rose-50/70',
      icon: 'bg-rose-100 text-rose-700',
      title: 'text-rose-800',
      body: 'text-rose-700',
      Icon: AlertTriangle,
      label: 'Action non réalisée',
    },
    info: {
      ring: 'border-sky-200 bg-sky-50/70',
      icon: 'bg-sky-100 text-sky-700',
      title: 'text-sky-800',
      body: 'text-sky-700',
      Icon: Info,
      label: 'Information',
    },
  }[type];
  const { Icon } = config;
  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 shadow-sm ${config.ring}`}
      role={type === 'error' ? 'alert' : 'status'}
      aria-live={type === 'error' ? 'assertive' : 'polite'}
    >
      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${config.icon}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${config.title}`}>{title ?? config.label}</p>
        <p className={`mt-0.5 text-xs leading-5 ${config.body}`}>{text}</p>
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
}

function RoleBadge({
  role,
  size = 'md',
  uniformWidth = false,
}: {
  role?: CrewRole | string | null;
  size?: 'sm' | 'md';
  uniformWidth?: boolean;
}) {
  const widthClass = uniformWidth ? 'w-36 justify-center text-center whitespace-nowrap' : '';
  if (!role) {
    return (
      <span className={`inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200 ${widthClass}`}>
        Non défini
      </span>
    );
  }
  const style = ROLE_STYLES[role as CrewRole] ?? 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200';
  const sizeClass = size === 'sm' ? 'px-2 py-0.5 text-[9px]' : 'px-2.5 py-1 text-[10px]';
  return (
    <span className={`inline-flex items-center rounded-full font-semibold tracking-wide ${style} ${sizeClass} ${widthClass}`}>
      {formatRole(role)}
    </span>
  );
}

/* ============================================================================
 * COMPOSANT PRINCIPAL
 * ========================================================================== */

export const CrewAssignmentsPage: React.FC = () => {
  const session = useMemo(() => getAuthSession(), []);
  const { notify } = useToast();
  const currentRole = session?.user?.role;

  const canManageCrewAssignments = useMemo(
    () => ['Planificateur', 'Regulator'].includes(String(currentRole ?? '')),
    [currentRole],
  );

  const [assignments, setAssignments] = useState<CrewAssignment[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [assignmentToDelete, setAssignmentToDelete] = useState<CrewAssignment | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFlightId, setSelectedFlightId] = useState('TOUS');
  const [selectedUserId, setSelectedUserId] = useState('TOUS');
  const [currentPage, setCurrentPage] = useState(1);
  const [message, setMessage] = useState<MessageState | null>(null);
  const [form, setForm] = useState<CrewForm>({
    refFlight: '',
    refUser: '',
    crewRole: 'Other',
  });
  // AbortController pour éviter les race conditions sur le polling
  const pollAbortRef = useRef<AbortController | null>(null);

  const showAccessAnnouncement = useCallback(() => {
    setMessage({
      type: 'info',
      title: 'Accès limité',
      text: 'Mode consultation : la gestion des affectations d’équipage est réservée aux utilisateurs autorisés.',
    });
  }, []);

  /* LOAD MEMBERS */
  const loadCrewMembers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const result = await getCrewMembers();
      const members = normalizeArray<PublicUser>(result);
      const filtered = members.filter(
        user => user.role === 'Crew_Member' && user.isActive !== false && user.accountStatus === 'APPROVED',
      );
      setUsers(filtered);
      if (filtered.length === 0) {
        setMessage({
          type: 'info',
          title: 'Aucun membre disponible',
          text: 'Aucun membre d’équipage actif et approuvé n’est actuellement disponible.',
        });
      }
    } catch (error: unknown) {
      setUsers([]);

      // Un accès en lecture seule ne doit pas produire de bannière d'erreur
      // pendant le chargement automatique de la page.
      if (!isForbiddenError(error)) {
        setMessage({
          type: 'error',
          title: 'Membres d’équipage indisponibles',
          text: getFriendlyError(error, 'Impossible de charger les membres d’équipage.'),
        });
      }
    } finally {
      setLoadingUsers(false);
    }
  }, []);
  /* LOAD DATA */
  const loadData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setMessage(null);
    }
    try {
      const [assignmentsResult, flightsResult] = await Promise.allSettled([
        requestJson<unknown>(CREW_ASSIGNMENTS_ENDPOINT),
        requestJson<unknown>(FLIGHTS_ENDPOINT),
      ]);
      if (assignmentsResult.status === 'rejected') throw assignmentsResult.reason;
      setAssignments(normalizeArray<CrewAssignment>(assignmentsResult.value));
      if (flightsResult.status === 'fulfilled') {
        setFlights(normalizeArray<Flight>(flightsResult.value));
      } else {
        setFlights([]);
      }
    } catch (error: unknown) {
      // Ne pas afficher "Erreur" lorsqu'un utilisateur en consultation
      // ouvre simplement l'écran Affectation équipages.
      if (!isForbiddenError(error)) {
        setMessage({
          type: 'error',
          title: 'Affectations indisponibles',
          text: getFriendlyError(error, 'Impossible de charger les affectations équipage.'),
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void Promise.all([loadData(), loadCrewMembers()]);
  }, [loadData, loadCrewMembers]);
  /* POLLING 30s avec AbortController */
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pollAbortRef.current?.abort();
      pollAbortRef.current = new AbortController();
      void loadData(true);
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      pollAbortRef.current?.abort();
    };
  }, [loadData]);
  /* MODAL BODY LOCK + ESCAPE */
  useEffect(() => {
    const hasOpenModal = modalOpen || Boolean(assignmentToDelete);
    if (!hasOpenModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (saving || deletingId) return;
      if (assignmentToDelete) {
        setAssignmentToDelete(null);
        return;
      }
      setModalOpen(false);
      setEditingId(null);
    };
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
    };
  }, [modalOpen, assignmentToDelete, saving, deletingId]);
  /* DERIVED */
  const assignableFlights = useMemo(() => {
    const currentFlightId = editingId ? form.refFlight : null;
    return flights.filter(flight => isAssignableFlight(flight) || flight.refFlight === currentFlightId);
  }, [flights, editingId, form.refFlight]);
  const filteredAssignments = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return assignments.filter(assignment => {
      const flight = assignment.flight;
      const user = assignment.user;
      const refFlight = getAssignmentFlightId(assignment);
      const userId = getAssignmentUserId(assignment);
      const text = [
        flight?.flightNumber,
        flight?.depAirportCode,
        flight?.arrAirportCode,
        user?.userName,
        user?.email,
        assignment.crewRole,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        (!term || text.includes(term)) &&
        (selectedFlightId === 'TOUS' || refFlight === selectedFlightId) &&
        (selectedUserId === 'TOUS' || userId === selectedUserId)
      );
    });
  }, [assignments, searchTerm, selectedFlightId, selectedUserId]);
  const totalPages = Math.max(
    1,
    Math.ceil(filteredAssignments.length / ITEMS_PER_PAGE),
  );
  const paginatedAssignments = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredAssignments.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [filteredAssignments, currentPage]);
  const firstVisibleItem =
    filteredAssignments.length === 0
      ? 0
      : (currentPage - 1) * ITEMS_PER_PAGE + 1;
  const lastVisibleItem = Math.min(
    currentPage * ITEMS_PER_PAGE,
    filteredAssignments.length,
  );
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedFlightId, selectedUserId]);
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);
  const uniqueCrewCount = useMemo(
    () => new Set(assignments.map(getAssignmentUserId).filter(Boolean)).size,
    [assignments],
  );
  const assignedFlightCount = useMemo(
    () => new Set(assignments.map(getAssignmentFlightId).filter(Boolean)).size,
    [assignments],
  );
  const withRestInfo = useMemo(
    () => assignments.filter(item => item.restBeforeHrs !== null && item.restBeforeHrs !== undefined).length,
    [assignments],
  );
  const selectedFlight = useMemo(
    () => flights.find(flight => flight.refFlight === form.refFlight) ?? null,
    [flights, form.refFlight],
  );
  const modalUsers = useMemo(() => {
    if (!editingId) return users;
    const assignment = assignments.find(item => item.refCrewAssign === editingId);
    const currentUser = assignment?.user;
    if (!currentUser || users.some(user => user.refUser === currentUser.refUser)) return users;
    return [currentUser, ...users];
  }, [users, assignments, editingId]);
  const activeFilterCount =
    (searchTerm.trim() ? 1 : 0) +
    (selectedFlightId !== 'TOUS' ? 1 : 0) +
    (selectedUserId !== 'TOUS' ? 1 : 0);
  const resetFilters = () => {
    setSearchTerm('');
    setSelectedFlightId('TOUS');
    setSelectedUserId('TOUS');
  };
  /* MODAL */
  const openCreateModal = () => {
    if (!canManageCrewAssignments) {
      showAccessAnnouncement();
      return;
    }

    setEditingId(null);
    setForm({ refFlight: '', refUser: '', crewRole: 'Other' });
    setMessage(null);
    void loadCrewMembers();
    setModalOpen(true);
  };
  const openEditModal = (assignment: CrewAssignment) => {
    if (!canManageCrewAssignments) {
      showAccessAnnouncement();
      return;
    }

    setEditingId(assignment.refCrewAssign);
    setForm({
      refFlight: getAssignmentFlightId(assignment),
      refUser: getAssignmentUserId(assignment),
      crewRole: assignment.crewRole ?? 'Other',
    });
    setMessage(null);
    void loadCrewMembers();
    setModalOpen(true);
  };
  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditingId(null);
  };
  /* SAVE */
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageCrewAssignments || saving) return;
    if (!form.refFlight || !form.refUser || !form.crewRole) {
      setMessage({
        type: 'info',
        title: 'Informations requises',
        text: 'Veuillez sélectionner un vol, un membre d’équipage et sa fonction à bord.',
      });
      return;
    }
    if (selectedFlight && !isAssignableFlight(selectedFlight) && !editingId) {
      setMessage({
        type: 'info',
        title: 'Affectation indisponible',
        text: 'Ce vol ne peut plus recevoir une nouvelle affectation d’équipage.',
      });
      return;
    }
    const selectedUser = modalUsers.find(user => user.refUser === form.refUser);
    if (!selectedUser) {
      setMessage({
        type: 'info',
        title: 'Membre introuvable',
        text: 'Le membre d’équipage sélectionné est introuvable.',
      });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const isEdit = Boolean(editingId);
      await requestJson<CrewAssignment>(
        isEdit ? `${CREW_ASSIGNMENTS_ENDPOINT}/${editingId}` : CREW_ASSIGNMENTS_ENDPOINT,
        {
          method: isEdit ? 'PATCH' : 'POST',
          body: JSON.stringify({
            refFlight: form.refFlight,
            refUser: form.refUser,
            crewRole: form.crewRole,
          }),
        },
      );
      setModalOpen(false);
      setEditingId(null);
      notify(
        'success',
        isEdit
          ? 'L’affectation équipage a été modifiée avec succès.'
          : 'Le membre d’équipage a été affecté au vol avec succès.',
      );
      await loadData(true);
    } catch (error: unknown) {
      const failure = getActionMessage(
        error,
        'Impossible d’enregistrer l’affectation.',
        editingId ? 'Modification non enregistrée' : 'Affectation non enregistrée',
      );
      notify(
        failure.type,
        failure.title ? `${failure.title} : ${failure.text}` : failure.text,
      );
    } finally {
      setSaving(false);
    }
  };
  /* DELETE */
  const handleDelete = (assignment: CrewAssignment) => {
    if (deletingId) return;

    if (!canManageCrewAssignments) {
      showAccessAnnouncement();
      return;
    }

    setAssignmentToDelete(assignment);
  };
  const closeDeleteModal = () => {
    if (deletingId) return;
    setAssignmentToDelete(null);
  };
  const confirmDelete = async () => {
    if (!canManageCrewAssignments || !assignmentToDelete || deletingId) return;
    const assignment = assignmentToDelete;
    setDeletingId(assignment.refCrewAssign);
    setMessage(null);
    try {
      await requestJson(`${CREW_ASSIGNMENTS_ENDPOINT}/${assignment.refCrewAssign}`, { method: 'DELETE' });
      setAssignmentToDelete(null);
      notify('success', 'L’affectation a été supprimée avec succès.');
      await loadData(true);
    } catch (error: unknown) {
      const failure = getActionMessage(
        error,
        'Impossible de supprimer cette affectation.',
        'Suppression non réalisée',
      );
      notify(
        failure.type,
        failure.title ? `${failure.title} : ${failure.text}` : failure.text,
      );
    } finally {
      setDeletingId(null);
    }
  };
  /* RENDER */
  return (
    <div className="min-h-screen bg-white px-0 py-3 sm:bg-gradient-to-b sm:from-slate-50 sm:to-slate-100/50 sm:p-6">
      <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">
        {/* ═══════════════ HEADER ═══════════════ */}
        <header className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              void loadData();
              void loadCrewMembers();
            }}
            disabled={loading || loadingUsers}
            aria-label="Actualiser les affectations"
            title="Actualiser"
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 sm:w-auto sm:px-4 ${FOCUS_RING}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading || loadingUsers ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={!canManageCrewAssignments}
            title={!canManageCrewAssignments ? "Votre rôle ne permet pas de gérer les affectations." : undefined}
            className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/25 transition hover:from-emerald-600 hover:to-emerald-700 hover:shadow-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 sm:text-sm ${FOCUS_RING}`}
          >
            <UserPlus className="h-4 w-4" />
            Nouvelle affectation
          </button>
        </header>
        {/* ═══════════════ MESSAGE ═══════════════ */}
        {message && (
          <AlertBanner
            type={message.type}
            title={message.title}
            text={message.text}
            onClose={() => setMessage(null)}
          />
        )}
        {/* ═══════════════ TABLEAU ═══════════════ */}
        <section className="overflow-hidden rounded-2xl border-0 bg-white shadow-sm md:border md:border-slate-200/80">
          {/* TOOLBAR */}
          <div className="border-b border-slate-100 bg-slate-50/50 p-2.5 sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-md">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={event => setSearchTerm(event.target.value)}
                  placeholder="Rechercher un vol, un membre ou une fonction..."
                  className={`h-10 w-full rounded-xl border border-slate-200 bg-transparent pl-10 pr-3 text-sm text-slate-700 placeholder:text-slate-400 ${FOCUS_RING}`}
                />
              </div>
              <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                <div className="min-w-0 sm:w-56">
                  <SearchableDropdown
                    id="crew-filter-flight"
                    label="Filtrer par vol"
                    value={selectedFlightId}
                    placeholder="Tous les vols"
                    searchPlaceholder="Rechercher un vol..."
                    onChange={setSelectedFlightId}
                    transparent
                    options={[
                      { value: 'TOUS', label: 'Tous les vols' },
                      ...flights.map(flight => ({
                        value: flight.refFlight,
                        label: flight.flightNumber ?? 'Vol sans numéro',
                        description: `${flight.depAirportCode ?? '?'} → ${flight.arrAirportCode ?? '?'}`,
                        searchText: flight.refFlight,
                      })),
                    ]}
                  />
                </div>
                <div className="min-w-0 sm:w-56">
                  {loadingUsers ? (
                    <div className="space-y-2" aria-busy="true" aria-label="Chargement des membres">
                      <Skeleton className="h-3 w-24" />
                      <Skeleton className="h-10 w-full rounded-xl" />
                    </div>
                  ) : (
                    <SearchableDropdown
                      id="crew-filter-member"
                      label="Filtrer par membre"
                      value={selectedUserId}
                      placeholder="Tous les membres"
                      searchPlaceholder="Rechercher un membre..."
                      onChange={setSelectedUserId}
                      transparent
                      options={[
                        { value: 'TOUS', label: 'Tous les membres' },
                        ...users.map(user => ({
                          value: user.refUser,
                          label: user.userName,
                          description: user.email,
                        })),
                      ]}
                    />
                  )}
                </div>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-[13px] font-medium text-slate-500 transition hover:border-slate-300 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                    Réinitialiser
                  </button>
                )}
              </div>
            </div>
          </div>
          {/* EN-TÊTE LISTE */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3 py-3 sm:px-5 sm:py-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-semibold text-slate-900">Affectations enregistrées</h2>
              <span className="inline-flex h-5 items-center rounded-md bg-slate-100 px-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                {filteredAssignments.length}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Vol, membre, fonction et repos avant rotation
            </p>
          </header>
           <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 bg-slate-50/50 px-3 py-3 text-xs sm:px-5 text-slate-600" aria-label="Synthèse des affectations">
             <span><strong className="text-slate-900">{assignments.length}</strong> affectations</span>
             <span><strong className="text-emerald-700">{uniqueCrewCount}</strong> membres concernés</span>
             <span><strong className="text-slate-900">{assignedFlightCount}</strong> vols couverts</span>
             <span><strong className="text-amber-700">{withRestInfo}</strong> repos renseignés</span>
           </div>
          {/* MOBILE */}
          <div className="space-y-2.5 bg-slate-50/60 p-2 sm:p-4 md:hidden">
            {loading ? (
              <div className="space-y-3" aria-busy="true" aria-label="Chargement des affectations">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex justify-between gap-3"><Skeleton className="h-4 w-24" /><Skeleton className="h-6 w-20 rounded-full" /></div>
                    <Skeleton className="h-4 w-3/4" />
                    <div className="flex gap-3"><Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-28" /></div>
                  </div>
                ))}
              </div>
            ) : filteredAssignments.length === 0 ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-50 text-slate-300">
                  <Users className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-700">Aucune affectation</p>
                <p className="mt-1 text-xs text-slate-500">
                  {activeFilterCount > 0 ? 'Ajustez vos filtres ou votre recherche.' : 'Créez une nouvelle affectation pour commencer.'}
                </p>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                  >
                    <X className="h-3 w-3" />
                    Réinitialiser
                  </button>
                )}
              </div>
            ) : (
              paginatedAssignments.map(assignment => {
                const flight = assignment.flight;
                const user = assignment.user;
                const initials = (user?.userName ?? 'U').split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
                return (
                  <article key={assignment.refCrewAssign} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-4 py-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100">
                          <Plane className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-mono text-sm font-bold text-slate-900">
                            {flight?.flightNumber ?? getAssignmentFlightId(assignment)}
                          </p>
                          <p className="truncate font-mono text-[10px] text-slate-500">
                            {flight?.depAirportCode ?? '--'} → {flight?.arrAirportCode ?? '--'}
                          </p>
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${getFlightStatusStyle(flight?.flightStatus)}`}>
                        {flight?.flightStatus ?? 'Inconnu'}
                      </span>
                    </div>
                    <div className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-xs font-bold text-slate-600">
                          {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-slate-900">{user?.userName ?? 'Utilisateur'}</p>
                            <RoleBadge role={assignment.crewRole} size="sm" />
                          </div>
                          <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-500">
                            <Mail className="h-3 w-3 shrink-0" />
                            <span className="truncate">{user?.email ?? getAssignmentUserId(assignment)}</span>
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-100">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Départ</p>
                          <p className="mt-1 font-mono text-[11px] font-semibold text-slate-700">
                            {formatDateTime(flight?.departureTime)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-100">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Repos avant</p>
                          {assignment.restBeforeHrs === null || assignment.restBeforeHrs === undefined ? (
                            <p className="mt-1 text-[11px] font-medium text-slate-400">Non calculé</p>
                          ) : (
                            <p className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] font-bold text-emerald-600">
                              <Clock3 className="h-3 w-3" />
                              {assignment.restBeforeHrs.toFixed(1)} h
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 p-3">
                      <RowActionMenu label="Actions de l’affectation">
                      <ActionButton
                        intent="edit"
                        label="Modifier l’affectation"
                        type="button"
                        onClick={() => openEditModal(assignment)}
                        disabled={!canManageCrewAssignments}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Modifier
                      </ActionButton>
                      <ActionButton
                        intent="delete"
                        label="Supprimer l’affectation"
                        type="button"
                        onClick={() => handleDelete(assignment)}
                        disabled={!canManageCrewAssignments}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Supprimer
                      </ActionButton>
                      </RowActionMenu>
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {/* DESKTOP */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[1100px] text-left">
              <thead className="border-b border-slate-100 bg-slate-50/80">
                <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3">Vol</th>
                  <th className="px-4 py-3">Itinéraire</th>
                  <th className="px-4 py-3">Membre</th>
                  <th className="px-4 py-3 text-center">Fonction</th>
                  <th className="px-4 py-3">Départ</th>
                  <th className="px-4 py-3">Repos avant</th>
                  <th className="px-5 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <>
                    {Array.from({ length: 5 }, (_, row) => (
                      <tr key={row} aria-hidden="true" className="animate-pulse">
                        {Array.from({ length: 7 }, (_, column) => <td key={column} className="px-4 py-4"><Skeleton className={`h-4 ${column === 1 ? 'w-36' : 'w-20'}`} /></td>)}
                      </tr>
                    ))}
                    <tr className="sr-only"><td colSpan={7}>Chargement des affectations</td></tr>
                  </>
                ) : filteredAssignments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-16 text-center">
                      <div className="flex flex-col items-center justify-center">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-50 text-slate-300">
                          <Users className="h-6 w-6" />
                        </div>
                        <p className="mt-3 text-sm font-semibold text-slate-700">Aucune affectation trouvée</p>
                        <p className="mt-1 text-xs text-slate-500">Ajustez les filtres ou créez une nouvelle affectation.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedAssignments.map(assignment => {
                    const flight = assignment.flight;
                    const user = assignment.user;
                    const initials = (user?.userName ?? 'U').split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
                    return (
                      <tr key={assignment.refCrewAssign} className="group transition hover:bg-slate-50/70">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100 transition group-hover:scale-105">
                              <Plane className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-mono text-sm font-bold text-slate-900">
                                {flight?.flightNumber ?? getAssignmentFlightId(assignment)}
                              </p>
                              <span className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[9px] font-medium ${getFlightStatusStyle(flight?.flightStatus)}`}>
                                {flight?.flightStatus ?? 'Inconnu'}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <span className="font-mono text-xs font-medium text-slate-700">
                            {flight?.depAirportCode ?? '--'}{' '}
                            <span className="text-slate-300">→</span>{' '}
                            {flight?.arrAirportCode ?? '--'}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-[10px] font-bold text-slate-600">
                              {initials}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-800">{user?.userName ?? 'Utilisateur'}</p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">{user?.email ?? getAssignmentUserId(assignment)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <RoleBadge role={assignment.crewRole} uniformWidth />
                        </td>
                        <td className="px-4 py-4">
                          <span className="font-mono text-xs font-medium text-slate-600">
                            {formatDateTime(flight?.departureTime)}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          {assignment.restBeforeHrs === null || assignment.restBeforeHrs === undefined ? (
                            <span className="text-[11px] font-medium text-slate-400">Non calculé</span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                              <Clock3 className="h-3 w-3" />
                              {assignment.restBeforeHrs.toFixed(1)} h
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex justify-center">
                            <RowActionMenu label="Actions de l’affectation">
                            <ActionButton
                              intent="edit"
                              label="Modifier l’affectation"
                              iconOnly
                              type="button"
                              onClick={() => openEditModal(assignment)}
                              disabled={!canManageCrewAssignments}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </ActionButton>
                            <ActionButton
                              intent="delete"
                              label="Supprimer l’affectation"
                              iconOnly
                              type="button"
                              onClick={() => handleDelete(assignment)}
                              disabled={!canManageCrewAssignments}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </ActionButton>
                            </RowActionMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
                  {filteredAssignments.length > ITEMS_PER_PAGE && (
            <div className="flex flex-col gap-3 border-t border-slate-100 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="text-xs text-slate-500">
                Affichage de{' '}
                <span className="font-semibold text-slate-700">{firstVisibleItem}</span>{' '}
                à{' '}
                <span className="font-semibold text-slate-700">{lastVisibleItem}</span>{' '}
                sur{' '}
                <span className="font-semibold text-slate-700">
                  {filteredAssignments.length}
                </span>{' '}
                affectations
              </p>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage(page => Math.max(1, page - 1))
                  }
                  disabled={currentPage === 1}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Précédent
                </button>
                <span className="min-w-[96px] text-center text-xs font-semibold tabular-nums text-slate-600">
                  Page {currentPage} sur {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage(page => Math.min(totalPages, page + 1))
                  }
                  disabled={currentPage === totalPages}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
                >
                  Suivant
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
</section>
      </div>
      {/* MODAL CREATE / EDIT */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-sm sm:items-center sm:p-4"
          onMouseDown={event => {
            if (event.currentTarget === event.target && !saving) closeModal();
          }}
        >
          <div className="flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
            <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                    editingId
                      ? 'bg-sky-50 text-sky-600 ring-1 ring-inset ring-sky-100'
                      : 'bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-100'
                  }`}
                >
                  {editingId ? <Pencil className="h-4.5 w-4.5" /> : <UserPlus className="h-4.5 w-4.5" />}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900">
                    {editingId ? 'Modifier l’affectation' : 'Nouvelle affectation'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">Vol, membre et fonction à bord</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700 disabled:opacity-40"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
              {/* VOL */}
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Vol <span className="text-rose-500">*</span>
                </span>
                <SearchableDropdown
                  id="crew-assignment-flight"
                  label="Vol"
                  value={form.refFlight}
                  placeholder="Sélectionner un vol"
                  searchPlaceholder="Rechercher un vol..."
                  onChange={refFlight =>
                    setForm(current => ({ ...current, refFlight }))
                  }
                  options={assignableFlights.map(flight => ({
                    value: flight.refFlight,
                    label: flight.flightNumber ?? 'Vol sans numéro',
                    description: `${flight.depAirportCode ?? '?'} → ${flight.arrAirportCode ?? '?'}`,
                    searchText: flight.refFlight,
                  }))}
                />
              </label>
              {/* MEMBER */}
              <label className="block">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Membre d’équipage <span className="text-rose-500">*</span>
                  </span>
                  {!loadingUsers && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                      {modalUsers.length} disponible{modalUsers.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <SearchableDropdown
                  id="crew-assignment-member"
                  label="Membre d’équipage"
                  value={form.refUser}
                  placeholder={
                    loadingUsers
                      ? 'Chargement...'
                      : modalUsers.length === 0
                        ? 'Aucun membre disponible'
                        : 'Sélectionner un membre'
                  }
                  searchPlaceholder="Rechercher un membre..."
                  onChange={refUser =>
                    setForm(current => ({ ...current, refUser }))
                  }
                  disabled={loadingUsers || modalUsers.length === 0}
                  icon={<Users className="h-4 w-4 shrink-0 text-slate-400" />}
                  options={modalUsers.map(user => ({
                    value: user.refUser,
                    label: user.userName,
                    description: user.email,
                  }))}
                />
                {!loadingUsers && modalUsers.length === 0 && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="text-xs font-semibold text-amber-900">Aucun membre disponible</p>
                        <p className="mt-0.5 text-[11px] leading-4 text-amber-700">
                          Vérifiez le rôle Crew_Member, le status APPROVED et l’activation du compte.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadCrewMembers()}
                      className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 text-[11px] font-medium text-amber-700 transition hover:bg-amber-50"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Recharger
                    </button>
                  </div>
                )}
              </label>
              {/* ROLE */}
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Fonction à bord <span className="text-rose-500">*</span>
                </span>
                <select
                  required
                  value={form.crewRole}
                  onChange={event => setForm(current => ({ ...current, crewRole: event.target.value as CrewRole }))}
                  className={`h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 ${FOCUS_RING}`}
                >
                  {CREW_ROLES.map(role => (
                    <option key={role} value={role}>
                      {formatRole(role)}
                    </option>
                  ))}
                </select>
              </label>
              {/* INFO */}
              <div className="rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50 to-white p-4">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-800">Contrôles opérationnels automatiques</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-600">
                      Les chevauchements et le repos minimal sont vérifiés avant l’enregistrement.
                    </p>
                  </div>
                </div>
              </div>
            </form>
            <footer className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4 sm:flex sm:justify-end">
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className={`h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 sm:min-w-[110px] ${FOCUS_RING}`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canManageCrewAssignments || saving || loadingUsers || modalUsers.length === 0}
                className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-4 text-sm font-semibold text-white shadow-lg shadow-emerald-500/25 transition hover:from-emerald-600 hover:to-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none sm:min-w-[140px] ${FOCUS_RING}`}
              >
                {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {saving ? 'Enregistrement...' : editingId ? 'Enregistrer' : 'Affecter'}
              </button>
            </footer>
          </div>
        </div>
      )}
      {/* MODAL SUPPRESSION */}
      {assignmentToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm sm:items-center sm:p-4"
          onMouseDown={event => {
            if (event.currentTarget === event.target && !deletingId) closeDeleteModal();
          }}
        >
          <div className="w-full overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:max-w-md sm:rounded-3xl">
            <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-200 sm:hidden" />
            <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-100">
                  <Trash2 className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900">Supprimer l’affectation</h2>
                  <p className="mt-0.5 text-xs text-slate-500">Cette action est irréversible</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={Boolean(deletingId)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700 disabled:opacity-40"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="p-6">
              <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200">
                    <Users className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Membre</p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                      {assignmentToDelete.user?.userName ?? 'Utilisateur'}
                    </p>
                  </div>
                  <RoleBadge role={assignmentToDelete.crewRole} />
                </div>
                <div className="my-3 border-t border-slate-200" />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Vol</p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-sm font-bold text-slate-900">
                      <Plane className="h-3.5 w-3.5 text-emerald-600" />
                      {assignmentToDelete.flight?.flightNumber ?? getAssignmentFlightId(assignmentToDelete)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Itinéraire</p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-xs font-medium text-slate-700">
                      <span>{assignmentToDelete.flight?.depAirportCode ?? '--'}</span>
                      <ArrowRight className="h-3 w-3 text-slate-300" />
                      <span>{assignmentToDelete.flight?.arrAirportCode ?? '--'}</span>
                    </p>
                  </div>
                </div>
                <div className="mt-3 border-t border-slate-200 pt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Départ du vol</p>
                  <p className="mt-1 flex items-center gap-1.5 font-mono text-xs font-medium text-slate-700">
                    <Clock3 className="h-3.5 w-3.5 text-slate-400" />
                    {formatDateTime(assignmentToDelete.flight?.departureTime)}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <p className="text-xs leading-5 text-rose-700">
                  L’affectation sera retirée du vol. Ni le membre d’équipage ni le vol ne seront supprimés.
                </p>
              </div>
            </div>
            <footer className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4 sm:flex sm:justify-end">
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={Boolean(deletingId)}
                className={`h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 sm:min-w-[110px] ${FOCUS_RING}`}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={!canManageCrewAssignments || Boolean(deletingId)}
                className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 px-4 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:from-rose-600 hover:to-rose-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none sm:min-w-[140px] ${FOCUS_RING}`}
              >
                {deletingId ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {deletingId ? 'Suppression...' : 'Supprimer'}
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
};

export default CrewAssignmentsPage;
