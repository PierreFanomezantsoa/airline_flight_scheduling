import { ConfigService } from '@nestjs/config';
import { CrewRole, FlightStatus } from '../../src/common/enums/airline.enums';
import { CrewInAppNotificationService } from '../../src/crew/crew-in-app-notification.service';
import { CrewNotificationGateway } from '../../src/crew/crew-notification.gateway';
import { CrewNotificationsController } from '../../src/crew/crew-notifications.controller';
import { CrewService } from '../../src/crew/crew.service';
import { CrewAssignment } from '../../src/crew/entities/crew-assignment.entity';
import { Flight } from '../../src/flights/entities/flight.entity';
import { User } from '../../src/users/entities/user.entity';

const CREW_USER = '22222222-2222-4222-8222-222222222222';
const FLIGHT_ID = '33333333-3333-4333-8333-333333333333';
const ASSIGNMENT_ID = '44444444-4444-4444-8444-444444444444';

function makeFlight(overrides: Partial<Flight> = {}): Flight {
  return {
    refFlight: FLIGHT_ID,
    flightNumber: 'MD-101',
    depAirportCode: 'TNR',
    arrAirportCode: 'CDG',
    departureTime: new Date('2026-12-05T08:30:00Z'),
    arrivalTime: new Date('2026-12-05T19:45:00Z'),
    flightStatus: FlightStatus.SCHEDULED,
    ...overrides,
  } as Flight;
}

function makeAssignment(flight = makeFlight()): CrewAssignment {
  return {
    refCrewAssign: ASSIGNMENT_ID,
    refFlight: flight.refFlight,
    flight,
    refUser: CREW_USER,
    user: {
      refUser: CREW_USER,
      email: 'crew@example.com',
      userName: 'Rakoto',
      isActive: true,
    } as User,
    crewRole: CrewRole.CAPTAIN,
  } as CrewAssignment;
}

function makeNotificationRepository() {
  return {
    create: jest.fn((value) => ({ ...value })),
    save: jest.fn(async (value) => ({
      refCrewNotification: '55555555-5555-4555-8555-555555555555',
      createdAt: new Date('2026-11-29T10:00:00Z'),
      ...value,
    })),
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
}

function makeGateway(pushed = true) {
  return {
    emitCrewNotification: jest.fn().mockResolvedValue(pushed),
  };
}

describe('Notifications in-app équipage', () => {
  describe('CrewInAppNotificationService', () => {
    it('persiste puis pousse en temps réel une notification d’affectation', async () => {
      const repository = makeNotificationRepository();
      const gateway = makeGateway(true);
      const service = new CrewInAppNotificationService(
        repository as any,
        gateway as any,
      );

      const result = await service.notifyAssignment(makeAssignment(), false);

      expect(result).toEqual({ persisted: true, pushed: true });
      const saved = repository.save.mock.calls[0][0];
      expect(saved).toMatchObject({
        refUser: CREW_USER,
        refFlight: FLIGHT_ID,
        refCrewAssign: ASSIGNMENT_ID,
        type: 'CREW_ASSIGNMENT_CREATED',
        title: 'Nouvelle affectation',
        readAt: null,
      });
      expect(saved.message).toBe(
        'Vous avez été affecté(e) au vol MD-101 (TNR → CDG) en qualité de ' +
          'Commandant de bord. Départ prévu le 05/12/2026 08:30 UTC.',
      );
      expect(saved.payload).toMatchObject({
        flightNumber: 'MD-101',
        crewRole: 'Commandant de bord',
        departureTime: '2026-12-05T08:30:00.000Z',
      });

      // Émission vers l'utilisateur lié (refUser), pas vers l'affectation.
      expect(gateway.emitCrewNotification).toHaveBeenCalledWith(
        CREW_USER,
        expect.objectContaining({
          id: '55555555-5555-4555-8555-555555555555',
          type: 'CREW_ASSIGNMENT_CREATED',
          read: false,
          flightNumber: 'MD-101',
        }),
      );
    });

    it.each([
      [FlightStatus.SUSPENDED, 'Vol suspendu', 'suspendu'],
      [FlightStatus.CANCELLED, 'Vol annulé', 'annulé'],
    ] as const)(
      'persiste et pousse la notification « %s »',
      async (status, title, label) => {
        const repository = makeNotificationRepository();
        const gateway = makeGateway(true);
        const service = new CrewInAppNotificationService(
          repository as any,
          gateway as any,
        );

        const result = await service.notifyFlightStatus(
          makeAssignment(),
          status,
          'Panne technique',
        );

        expect(result).toEqual({ persisted: true, pushed: true });
        const saved = repository.save.mock.calls[0][0];
        expect(saved).toMatchObject({
          type: 'CREW_FLIGHT_STATUS_UPDATE',
          title,
          payload: expect.objectContaining({
            status,
            reason: 'Panne technique',
          }),
        });
        expect(saved.message).toBe(
          'Le vol MD-101 (TNR → CDG) du 05/12/2026 08:30 UTC, auquel vous êtes ' +
            `affecté(e) en qualité de Commandant de bord, a été ${label}. ` +
            'Motif : Panne technique',
        );
        expect(gateway.emitCrewNotification).toHaveBeenCalledWith(
          CREW_USER,
          expect.objectContaining({ status, title }),
        );
      },
    );

    it('conserve la notification quand le membre est hors ligne', async () => {
      const repository = makeNotificationRepository();
      const gateway = makeGateway(false);
      const service = new CrewInAppNotificationService(
        repository as any,
        gateway as any,
      );

      const result = await service.notifyFlightStatus(
        makeAssignment(),
        FlightStatus.CANCELLED,
        'Météo',
      );

      expect(result).toEqual({ persisted: true, pushed: false });
      expect(repository.save).toHaveBeenCalledTimes(1);
    });

    it('ne relit et ne modifie que les notifications de l’utilisateur connecté', async () => {
      const repository = makeNotificationRepository();
      repository.find.mockResolvedValue([]);
      repository.findOne.mockResolvedValue(null);
      const service = new CrewInAppNotificationService(
        repository as any,
        makeGateway() as any,
      );
      const controller = new CrewNotificationsController(service);
      const request = { user: { refUser: CREW_USER } } as any;

      await controller.findMine(request);
      expect(repository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { refUser: CREW_USER } }),
      );

      await expect(
        controller.markAsRead(request, '66666666-6666-4666-8666-666666666666'),
      ).rejects.toThrow('introuvable');
      expect(repository.findOne).toHaveBeenCalledWith({
        where: {
          refCrewNotification: '66666666-6666-4666-8666-666666666666',
          refUser: CREW_USER,
        },
      });
    });
  });

  describe('CrewService', () => {
    function makeCrewService() {
      const flight = makeFlight();
      const user = makeAssignment().user;
      const qb = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getExists: jest.fn().mockResolvedValue(false),
        getMany: jest.fn().mockResolvedValue([]),
      };
      const assignmentRepository = {
        createQueryBuilder: jest.fn(() => qb),
        create: jest.fn((value) => ({ ...value })),
        save: jest.fn(async (value) => ({
          refCrewAssign: ASSIGNMENT_ID,
          ...value,
        })),
        find: jest.fn(),
      };
      const flightRepository = { findOne: jest.fn().mockResolvedValue(flight) };
      const userRepository = { findOne: jest.fn().mockResolvedValue(user) };
      const email = {
        sendAssignmentCreated: jest.fn().mockResolvedValue({ sent: true }),
        sendAssignmentUpdated: jest.fn().mockResolvedValue({ sent: true }),
        sendFlightStatusUpdate: jest.fn().mockResolvedValue({ sent: true }),
      };
      const inApp = {
        notifyAssignment: jest
          .fn()
          .mockResolvedValue({ persisted: true, pushed: true }),
        notifyFlightStatus: jest
          .fn()
          .mockResolvedValue({ persisted: true, pushed: false }),
      };
      const service = new CrewService(
        assignmentRepository as any,
        flightRepository as any,
        userRepository as any,
        email as any,
        inApp as any,
      );
      return { service, assignmentRepository, email, inApp };
    }

    it('envoie l’e-mail ET la notification in-app lors d’une affectation', async () => {
      const { service, email, inApp } = makeCrewService();

      const assignment = await service.create({
        refFlight: FLIGHT_ID,
        refUser: CREW_USER,
        crewRole: CrewRole.CAPTAIN,
      });

      expect(email.sendAssignmentCreated).toHaveBeenCalledTimes(1);
      expect(inApp.notifyAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ refUser: CREW_USER, refFlight: FLIGHT_ID }),
        false,
      );
      expect(assignment.notificationStatus).toBe('SENT');
    });

    it('n’échoue pas l’affectation si la notification in-app échoue', async () => {
      const { service, email, inApp } = makeCrewService();
      inApp.notifyAssignment.mockRejectedValue(new Error('DB indisponible'));

      const assignment = await service.create({
        refFlight: FLIGHT_ID,
        refUser: CREW_USER,
        crewRole: CrewRole.CAPTAIN,
      });

      expect(email.sendAssignmentCreated).toHaveBeenCalledTimes(1);
      expect(assignment.notificationStatus).toBe('SENT');
    });

    it.each([FlightStatus.SUSPENDED, FlightStatus.CANCELLED] as const)(
      'notifie chaque membre affecté (e-mail + in-app) quand le vol est %s',
      async (status) => {
        const { service, assignmentRepository, email, inApp } =
          makeCrewService();
        const assignment = makeAssignment(makeFlight({ flightStatus: status }));
        assignmentRepository.find.mockResolvedValue([assignment]);
        // E-mail en échec : la notification in-app persistée suffit.
        email.sendFlightStatusUpdate.mockResolvedValue({
          sent: false,
          error: 'SMTP KO',
        });

        const result = await service.notifyFlightStatusChange(
          assignment.flight,
          status,
          'Grève',
        );

        expect(email.sendFlightStatusUpdate).toHaveBeenCalledWith(
          assignment,
          status,
          'Grève',
        );
        expect(inApp.notifyFlightStatus).toHaveBeenCalledWith(
          assignment,
          status,
          'Grève',
        );
        expect(result).toEqual({ recipients: 1, notified: 1, failed: 0 });
      },
    );
  });

  describe('CrewNotificationGateway', () => {
    it('émet « crew:notification » dans la room privée de l’utilisateur', async () => {
      const gateway = new CrewNotificationGateway({
        get: jest.fn(),
      } as unknown as ConfigService);
      const emit = jest.fn();
      const fetchSockets = jest.fn().mockResolvedValue([{ id: 'socket-1' }]);
      gateway.server = {
        in: jest.fn(() => ({ fetchSockets })),
        to: jest.fn(() => ({ emit })),
      } as any;

      const pushed = await gateway.emitCrewNotification(CREW_USER, {
        id: 'n-1',
        type: 'CREW_ASSIGNMENT_CREATED',
      });

      expect(pushed).toBe(true);
      expect(gateway.server.in).toHaveBeenCalledWith(`crew-user:${CREW_USER}`);
      expect(gateway.server.to).toHaveBeenCalledWith(`crew-user:${CREW_USER}`);
      expect(emit).toHaveBeenCalledWith(
        'crew:notification',
        expect.objectContaining({ id: 'n-1', type: 'CREW_ASSIGNMENT_CREATED' }),
      );
    });

    it('signale un membre hors ligne sans émettre', async () => {
      const gateway = new CrewNotificationGateway({
        get: jest.fn(),
      } as unknown as ConfigService);
      const emit = jest.fn();
      gateway.server = {
        in: jest.fn(() => ({ fetchSockets: jest.fn().mockResolvedValue([]) })),
        to: jest.fn(() => ({ emit })),
      } as any;

      await expect(
        gateway.emitCrewNotification(CREW_USER, { id: 'n-1' }),
      ).resolves.toBe(false);
      expect(emit).not.toHaveBeenCalled();
    });
  });
});
