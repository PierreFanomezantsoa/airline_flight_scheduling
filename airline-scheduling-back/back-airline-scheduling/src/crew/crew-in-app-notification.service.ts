import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { FlightStatus } from '../common/enums/airline.enums';
import { CrewNotificationGateway } from './crew-notification.gateway';
import { CrewAssignment } from './entities/crew-assignment.entity';
import {
  CrewNotification,
  CrewNotificationType,
} from './entities/crew-notification.entity';
import { getCrewRoleLabel } from './utils/crew-role-label.util';

export type CrewInAppDeliveryResult = {
  /** La notification a été enregistrée en base (visible à la prochaine connexion). */
  persisted: boolean;
  /** Le membre était connecté et l'a reçue en temps réel. */
  pushed: boolean;
  error?: string;
};

export type CrewNotificationView = {
  id: string;
  type: CrewNotificationType;
  title: string;
  message: string;
  refFlight: string | null;
  refCrewAssign: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
} & Record<string, unknown>;

const MAX_LISTED_NOTIFICATIONS = 50;

/**
 * Notifications in-app des membres d'équipage : persistance puis émission
 * temps réel via CrewNotificationGateway (room privée crew-user:<refUser>).
 */
@Injectable()
export class CrewInAppNotificationService {
  private readonly logger = new Logger(CrewInAppNotificationService.name);

  constructor(
    @InjectRepository(CrewNotification)
    private readonly notificationRepository: Repository<CrewNotification>,
    private readonly gateway: CrewNotificationGateway,
  ) {}

  notifyAssignment(
    assignment: CrewAssignment,
    updated: boolean,
  ): Promise<CrewInAppDeliveryResult> {
    const flight = assignment.flight;
    const role = getCrewRoleLabel(String(assignment.crewRole));
    const route = `${flight.depAirportCode} → ${flight.arrAirportCode}`;
    const departure = formatDateTimeUtc(flight.departureTime);

    const message = updated
      ? `Votre affectation au vol ${flight.flightNumber} (${route}) a été mise à jour : ` +
        `${role}, départ le ${departure}.`
      : `Vous avez été affecté(e) au vol ${flight.flightNumber} (${route}) en qualité de ` +
        `${role}. Départ prévu le ${departure}.`;

    return this.deliver(assignment, {
      type: updated ? 'CREW_ASSIGNMENT_UPDATED' : 'CREW_ASSIGNMENT_CREATED',
      title: updated ? 'Affectation mise à jour' : 'Nouvelle affectation',
      message,
      payload: {},
    });
  }

  notifyFlightStatus(
    assignment: CrewAssignment,
    status: FlightStatus.CANCELLED | FlightStatus.SUSPENDED,
    reason: string,
  ): Promise<CrewInAppDeliveryResult> {
    const flight = assignment.flight;
    const role = getCrewRoleLabel(String(assignment.crewRole));
    const statusLabel =
      status === FlightStatus.CANCELLED ? 'annulé' : 'suspendu';
    const route = `${flight.depAirportCode} → ${flight.arrAirportCode}`;

    return this.deliver(assignment, {
      type: 'CREW_FLIGHT_STATUS_UPDATE',
      title: status === FlightStatus.CANCELLED ? 'Vol annulé' : 'Vol suspendu',
      message:
        `Le vol ${flight.flightNumber} (${route}) du ` +
        `${formatDateTimeUtc(flight.departureTime)}, auquel vous êtes affecté(e) ` +
        `en qualité de ${role}, a été ${statusLabel}. Motif : ${reason}`,
      payload: { status, reason },
    });
  }

  async findForUser(refUser: string): Promise<CrewNotificationView[]> {
    const notifications = await this.notificationRepository.find({
      where: { refUser },
      order: { createdAt: 'DESC' },
      take: MAX_LISTED_NOTIFICATIONS,
    });
    return notifications.map((notification) => toView(notification));
  }

  async markAsRead(refUser: string, id: string): Promise<CrewNotificationView> {
    const notification = await this.notificationRepository.findOne({
      where: { refCrewNotification: id, refUser },
    });
    if (!notification) {
      throw new NotFoundException(`Notification "${id}" introuvable.`);
    }
    if (!notification.readAt) {
      notification.readAt = new Date();
      await this.notificationRepository.save(notification);
    }
    return toView(notification);
  }

  async markAllAsRead(refUser: string): Promise<{ updated: number }> {
    const result = await this.notificationRepository.update(
      { refUser, readAt: IsNull() },
      { readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async clearForUser(refUser: string): Promise<{ deleted: number }> {
    const result = await this.notificationRepository.delete({ refUser });
    return { deleted: result.affected ?? 0 };
  }

  private async deliver(
    assignment: CrewAssignment,
    content: {
      type: CrewNotificationType;
      title: string;
      message: string;
      payload: Record<string, unknown>;
    },
  ): Promise<CrewInAppDeliveryResult> {
    const flight = assignment.flight;
    let saved: CrewNotification;

    try {
      saved = await this.notificationRepository.save(
        this.notificationRepository.create({
          refUser: assignment.refUser,
          refFlight: assignment.refFlight ?? flight?.refFlight ?? null,
          refCrewAssign: assignment.refCrewAssign ?? null,
          type: content.type,
          title: content.title.slice(0, 160),
          message: content.message,
          payload: {
            flightNumber: flight.flightNumber,
            depAirportCode: flight.depAirportCode,
            arrAirportCode: flight.arrAirportCode,
            crewRole: getCrewRoleLabel(String(assignment.crewRole)),
            departureTime: toIso(flight.departureTime),
            arrivalTime: toIso(flight.arrivalTime),
            ...content.payload,
          },
          readAt: null,
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Notification in-app non enregistrée pour ${assignment.refUser} ` +
          `(vol ${flight?.flightNumber ?? assignment.refFlight}) : ${message}`,
      );
      return { persisted: false, pushed: false, error: message };
    }

    try {
      const pushed = await this.gateway.emitCrewNotification(
        saved.refUser,
        toView(saved),
      );
      return { persisted: true, pushed };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Émission temps réel impossible pour ${saved.refUser} : ${message}`,
      );
      return { persisted: true, pushed: false, error: message };
    }
  }
}

function toView(notification: CrewNotification): CrewNotificationView {
  const createdAt = notification.createdAt ?? new Date();
  return {
    ...(notification.payload ?? {}),
    id: notification.refCrewNotification,
    type: notification.type,
    title: notification.title,
    message: notification.message,
    refFlight: notification.refFlight,
    refCrewAssign: notification.refCrewAssign,
    read: Boolean(notification.readAt),
    readAt: notification.readAt ? notification.readAt.toISOString() : null,
    createdAt: new Date(createdAt).toISOString(),
  };
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Format jj/mm/aaaa hh:mm (UTC), cohérent avec les e-mails équipage. */
export function formatDateTimeUtc(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return (
    `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
  );
}
