import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Flight } from '../flights/entities/flight.entity';
import { User } from '../users/entities/user.entity';
import { NetworkConfigurationModule } from '../network-configuration/network-configuration.module';
import { CrewController } from './crew.controller';
import { CrewEmailNotificationService } from './crew-email-notification.service';
import { CrewInAppNotificationService } from './crew-in-app-notification.service';
import { CrewNotificationGateway } from './crew-notification.gateway';
import { CrewNotificationsController } from './crew-notifications.controller';
import { CrewReminderService } from './crew-reminder.service';
import { CrewService } from './crew.service';
import { CrewAssignment } from './entities/crew-assignment.entity';
import { CrewNotification } from './entities/crew-notification.entity';

@Module({
  imports: [
    NetworkConfigurationModule,
    TypeOrmModule.forFeature([CrewAssignment, CrewNotification, Flight, User]),
  ],
  controllers: [CrewController, CrewNotificationsController],
  providers: [
    CrewService,
    CrewEmailNotificationService,
    CrewNotificationGateway,
    CrewInAppNotificationService,
    CrewReminderService,
  ],
  exports: [CrewService, TypeOrmModule],
})
export class CrewModule {}
