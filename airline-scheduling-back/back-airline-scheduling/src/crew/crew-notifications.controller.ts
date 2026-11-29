import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { SessionUser } from '../auth/interfaces/session-user.interface';
import { CrewInAppNotificationService } from './crew-in-app-notification.service';

interface AuthenticatedRequest {
  user: SessionUser;
}

/**
 * Notifications in-app de l'utilisateur connecté. Chaque route est limitée
 * aux notifications dont refUser correspond à la session (jamais celles
 * d'un autre membre d'équipage).
 */
@Controller('crew-notifications')
@UseGuards(SessionAuthGuard)
export class CrewNotificationsController {
  constructor(
    private readonly notificationService: CrewInAppNotificationService,
  ) {}

  @Get('me')
  findMine(@Req() request: AuthenticatedRequest) {
    return this.notificationService.findForUser(request.user.refUser);
  }

  @Patch('me/read-all')
  markAllAsRead(@Req() request: AuthenticatedRequest) {
    return this.notificationService.markAllAsRead(request.user.refUser);
  }

  @Delete('me')
  clearMine(@Req() request: AuthenticatedRequest) {
    return this.notificationService.clearForUser(request.user.refUser);
  }

  @Patch(':id/read')
  markAsRead(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationService.markAsRead(request.user.refUser, id);
  }
}
