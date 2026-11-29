import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export type CrewNotificationType =
  | 'CREW_ASSIGNMENT_CREATED'
  | 'CREW_ASSIGNMENT_UPDATED'
  | 'CREW_FLIGHT_STATUS_UPDATE';

/**
 * Notification in-app persistée pour un membre d'équipage.
 *
 * Elle est enregistrée avant l'émission WebSocket : un membre hors ligne la
 * retrouve ainsi à sa prochaine connexion (GET /crew-notifications/me).
 */
@Entity('crew_notifications')
@Index('IDX_crew_notifications_user_created', ['refUser', 'createdAt'])
export class CrewNotification {
  @PrimaryGeneratedColumn('uuid', {
    name: 'ref_crew_notification',
    primaryKeyConstraintName: 'PK_crew_notifications',
  })
  refCrewNotification!: string;

  @Column({ name: 'ref_user', type: 'uuid' })
  refUser!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ref_user',
    foreignKeyConstraintName: 'FK_crew_notifications_ref_user',
  })
  user!: User;

  /** Pas de clé étrangère : la notification survit à la suppression du vol. */
  @Column({ name: 'ref_flight', type: 'uuid', nullable: true })
  refFlight!: string | null;

  @Column({ name: 'ref_crew_assignment', type: 'uuid', nullable: true })
  refCrewAssign!: string | null;

  @Column({ name: 'notification_type', type: 'varchar', length: 40 })
  type!: CrewNotificationType;

  @Column({ type: 'varchar', length: 160 })
  title!: string;

  @Column({ type: 'text' })
  message!: string;

  /** Détails affichés par le front (vol, route, rôle, horaires ISO, statut, motif). */
  @Column({ type: 'jsonb', nullable: true })
  payload!: Record<string, unknown> | null;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
