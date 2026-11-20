import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { SessionUser } from '../auth/interfaces/session-user.interface';

import { CreateUserDto } from './dto/create-user.dto';
import { RejectUserDto } from './dto/reject-user.dto';
import { UpdateOwnProfileDto } from './dto/update-own-profile.dto';

import { UserRole } from './enums/user-role.enum';
import { UsersService } from './users.service';

interface AuthenticatedRequest {
  user: SessionUser;
}

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
  ) {}

  /**
   * Inscription publique.
   * Le service crée systématiquement le compte en PENDING.
   */
  @Post()
  create(
    @Body()
    dto: CreateUserDto,
  ) {
    return this.usersService.create(dto);
  }

  /**
   * Liste des membres d'équipage.
   *
   * Accessible aux profils OCC qui doivent affecter
   * un équipage à un flight.
   *
   * IMPORTANT :
   * cette route doit être placée avant @Get(':id').
   */
  @Get('crew-members')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
    UserRole.PLANIFICATEUR,
    UserRole.REGULATOR,
  )
  findCrewMembers() {
    return this.usersService.findCrewMembers();
  }

  /**
   * Tous les utilisateurs.
   * Réservé à l'administrateur.
   */
  @Get()
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  findAll() {
    return this.usersService.findAll();
  }

  /**
   * Utilisateurs en attente.
   */
  @Get('pending')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  findPending() {
    return this.usersService.findPending();
  }

  /**
   * Utilisateurs approuvés.
   */
  @Get('approved')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  findApproved() {
    return this.usersService.findApproved();
  }

  /**
   * Utilisateurs rejetés.
   */
  @Get('rejected')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  findRejected() {
    return this.usersService.findRejected();
  }

  /**
   * Approuver un user.
   */
  @Patch(':id/approve')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  approveUser(
    @Param(
      'id',
      ParseUUIDPipe,
    )
    id: string,

    @Req()
    request: AuthenticatedRequest,
  ) {
    return this.usersService.approveUser(
      id,
      request.user.refUser,
    );
  }

  /**
   * Rejeter un user.
   */
  @Patch(':id/reject')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  rejectUser(
    @Param(
      'id',
      ParseUUIDPipe,
    )
    id: string,

    @Req()
    request: AuthenticatedRequest,

    @Body()
    dto: RejectUserDto,
  ) {
    return this.usersService.rejectUser(
      id,
      request.user.refUser,
      dto.reason,
    );
  }

  /**
   * Remettre un compte validé ou refusé en attente de décision.
   */
  @Patch(':id/pending')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  setPending(
    @Param(
      'id',
      ParseUUIDPipe,
    )
    id: string,
  ) {
    return this.usersService.setPending(id);
  }

  @Patch('me/profile')
  @UseGuards(SessionAuthGuard)
  updateOwnProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateOwnProfileDto,
  ) {
    return this.usersService.updateOwnProfile(
      request.user.refUser,
      dto,
    );
  }

  /**
   * Récupérer un user par ID.
   *
   * IMPORTANT :
   * laisser cette route après /crew-members,
   * /pending, /approved et /rejected.
   */
  @Get(':id')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  findOne(
    @Param(
      'id',
      ParseUUIDPipe,
    )
    id: string,
  ) {
    return this.usersService.findPublicOne(
      id,
    );
  }

  /**
   * Supprimer un user.
   */
  @Delete(':id')
  @UseGuards(
    SessionAuthGuard,
    RolesGuard,
  )
  @Roles(
    UserRole.ADMIN,
  )
  remove(
    @Param(
      'id',
      ParseUUIDPipe,
    )
    id: string,
  ) {
    return this.usersService.remove(
      id,
    );
  }
}