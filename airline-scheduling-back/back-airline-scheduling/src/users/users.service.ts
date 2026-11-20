import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import * as bcrypt from 'bcrypt';

import { Repository } from 'typeorm';

import {
  normalizeEmail,
} from '../common/utils/normalizers';

import {
  CreateUserDto,
  SELF_REGISTRATION_ROLES,
} from './dto/create-user.dto';

import {
  UpdateUserDto,
} from './dto/update-user.dto';

import {
  UpdateOwnProfileDto,
} from './dto/update-own-profile.dto';

import {
  User,
} from './entities/user.entity';

import {
  UserAccountStatus,
} from './enums/user-account-status.enum';

import {
  UserRole,
} from './enums/user-role.enum';

export type PublicUser =
  Omit<
    User,
    'passwordHash'
  >;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(
      User,
    )
    private readonly usersRepository:
      Repository<User>,
  ) {}

  // ===========================================================================
  // TOUS LES UTILISATEURS
  // ===========================================================================

  async findAll():
    Promise<PublicUser[]> {
    const users =
      await this.usersRepository.find({
        order: {
          createdAt:
            'DESC',
        },
      });

    return users.map(
      (
        user,
      ) =>
        this.toPublicUser(
          user,
        ),
    );
  }

  // ===========================================================================
  // MEMBRES D'ÉQUIPAGE ACTIFS ET APPROUVÉS
  // ===========================================================================

  async findCrewMembers():
    Promise<PublicUser[]> {
    const users =
      await this.usersRepository.find({
        where: {
          role:
            UserRole.CREW_MEMBER,

          isActive:
            true,

          accountStatus:
            UserAccountStatus.APPROVED,
        },

        order: {
          userName:
            'ASC',
        },
      });

    return users.map(
      (
        user,
      ) =>
        this.toPublicUser(
          user,
        ),
    );
  }

  // ===========================================================================
  // UTILISATEURS EN ATTENTE
  // ===========================================================================

  async findPending():
    Promise<PublicUser[]> {
    const users =
      await this.usersRepository.find({
        where: {
          accountStatus:
            UserAccountStatus.PENDING,
        },

        order: {
          createdAt:
            'ASC',
        },
      });

    return users.map(
      (
        user,
      ) =>
        this.toPublicUser(
          user,
        ),
    );
  }

  // ===========================================================================
  // UTILISATEURS APPROUVÉS
  // ===========================================================================

  async findApproved():
    Promise<PublicUser[]> {
    const users =
      await this.usersRepository.find({
        where: {
          accountStatus:
            UserAccountStatus.APPROVED,
        },

        order: {
          createdAt:
            'DESC',
        },
      });

    return users.map(
      (
        user,
      ) =>
        this.toPublicUser(
          user,
        ),
    );
  }

  // ===========================================================================
  // UTILISATEURS REJETÉS
  // ===========================================================================

  async findRejected():
    Promise<PublicUser[]> {
    const users =
      await this.usersRepository.find({
        where: {
          accountStatus:
            UserAccountStatus.REJECTED,
        },

        order: {
          createdAt:
            'DESC',
        },
      });

    return users.map(
      (
        user,
      ) =>
        this.toPublicUser(
          user,
        ),
    );
  }

  // ===========================================================================
  // UTILISATEUR PAR ID
  // ===========================================================================

  async findOne(
    id: string,
  ): Promise<User> {
    const user =
      await this.usersRepository.findOne({
        where: {
          refUser: id,
        },
      });

    if (
      !user
    ) {
      throw new NotFoundException(
        `Utilisateur "${id}" introuvable.`,
      );
    }

    return user;
  }

  // ===========================================================================
  // UTILISATEUR PUBLIC PAR ID
  // ===========================================================================

  async findPublicOne(
    id: string,
  ): Promise<PublicUser> {
    const user =
      await this.findOne(
        id,
      );

    return this.toPublicUser(
      user,
    );
  }

  // ===========================================================================
  // RECHERCHE PAR EMAIL AVEC MOT DE PASSE
  // ===========================================================================

  async findByEmailWithPassword(
    email: string,
  ): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder(
        'user',
      )
      .addSelect(
        'user.passwordHash',
      )
      .where(
        'LOWER(user.email) = :email',
        {
          email:
            normalizeEmail(
              email,
            ),
        },
      )
      .getOne();
  }

  // ===========================================================================
  // CRÉATION
  // ===========================================================================

  /**
   * Inscription publique :
   * jamais d'Admin ni de Product Owner
   * et toujours PENDING.
   */
  async create(
    dto:
      CreateUserDto,
  ): Promise<PublicUser> {
    if (
      !SELF_REGISTRATION_ROLES.includes(
        dto.role,
      )
    ) {
      throw new BadRequestException(
        "Ce rôle ne peut pas être demandé depuis l'inscription publique.",
      );
    }

    const email =
      normalizeEmail(
        dto.email,
      );

    await this.assertEmailAvailable(
      email,
    );

    const user =
      this.usersRepository.create({
        email,

        passwordHash:
          await bcrypt.hash(
            dto.password,
            12,
          ),

        userName:
          dto.userName.trim(),

        role:
          dto.role,

        techLevel:
          dto.techLevel
            ?.trim() ??
          'Intermediate',

        businessLevel:
          dto.businessLevel
            ?.trim() ??
          'Intermediate',

        isActive:
          true,

        accountStatus:
          UserAccountStatus.PENDING,

        approvedAt:
          null,

        refUserApprover:
          null,

        rejectedAt:
          null,

        refUserRejector:
          null,

        rejectionReason:
          null,
      });

    const saved =
      await this.usersRepository.save(
        user,
      );

    return this.toPublicUser(
      saved,
    );
  }

  // ===========================================================================
  // APPROUVER UTILISATEUR
  // ===========================================================================

  async approveUser(
    userId:
      string,

    adminId:
      string,
  ) {
    const user =
      await this.findOne(
        userId,
      );

    if (
      user.role ===
      UserRole.ADMIN
    ) {
      throw new BadRequestException(
        'Un compte Admin ne peut pas être validé avec cette opération.',
      );
    }

    if (
      user.accountStatus ===
      UserAccountStatus.APPROVED
    ) {
      throw new BadRequestException(
        'Ce compte est déjà validé.',
      );
    }

    user.accountStatus =
      UserAccountStatus.APPROVED;

    user.isActive =
      true;

    user.approvedAt =
      new Date();

    user.refUserApprover =
      adminId;

    user.rejectedAt =
      null;

    user.refUserRejector =
      null;

    user.rejectionReason =
      null;

    const saved =
      await this.usersRepository.save(
        user,
      );

    return {
      message:
        'Compte user validé avec succès.',

      user:
        this.toPublicUser(
          saved,
        ),
    };
  }

  // ===========================================================================
  // REJETER UTILISATEUR
  // ===========================================================================

  async rejectUser(
    userId:
      string,

    adminId:
      string,

    reason?:
      string,
  ) {
    const user =
      await this.findOne(
        userId,
      );

    if (
      user.role ===
      UserRole.ADMIN
    ) {
      throw new BadRequestException(
        'Un compte Admin ne peut pas être refusé avec cette opération.',
      );
    }

    user.accountStatus =
      UserAccountStatus.REJECTED;

    user.approvedAt =
      null;

    user.refUserApprover =
      null;

    user.rejectedAt =
      new Date();

    user.refUserRejector =
      adminId;

    user.rejectionReason =
      reason?.trim() ||
      null;

    const saved =
      await this.usersRepository.save(
        user,
      );

    return {
      message:
        'Demande de compte refusée.',

      user:
        this.toPublicUser(
          saved,
        ),
    };
  }

  // ===========================================================================
  // REMETTRE EN ATTENTE
  // ===========================================================================

  async setPending(
    userId:
      string,
  ) {
    const user =
      await this.findOne(
        userId,
      );

    if (
      user.role ===
      UserRole.ADMIN
    ) {
      throw new BadRequestException(
        'Un compte Admin ne peut pas être remis en attente avec cette opération.',
      );
    }

    user.accountStatus =
      UserAccountStatus.PENDING;

    user.approvedAt =
      null;

    user.refUserApprover =
      null;

    user.rejectedAt =
      null;

    user.refUserRejector =
      null;

    user.rejectionReason =
      null;

    const saved =
      await this.usersRepository.save(
        user,
      );

    return {
      message:
        'Compte remis en attente de validation.',

      user:
        this.toPublicUser(
          saved,
        ),
    };
  }

  // ===========================================================================
  // MODIFICATION UTILISATEUR
  // ===========================================================================

  async update(
    id:
      string,

    dto:
      UpdateUserDto,
  ): Promise<PublicUser> {
    const user =
      await this.findOne(
        id,
      );

    if (
      dto.email &&
      normalizeEmail(
        dto.email,
      ) !==
        user.email
    ) {
      const email =
        normalizeEmail(
          dto.email,
        );

      await this.assertEmailAvailable(
        email,
        id,
      );

      user.email =
        email;
    }

    if (
      dto.userName !==
      undefined
    ) {
      user.userName =
        dto.userName.trim();
    }

    if (
      dto.role !==
      undefined
    ) {
      user.role =
        dto.role;
    }

    if (
      dto.techLevel !==
      undefined
    ) {
      user.techLevel =
        dto.techLevel.trim();
    }

    if (
      dto.businessLevel !==
      undefined
    ) {
      user.businessLevel =
        dto.businessLevel.trim();
    }

    if (
      dto.isActive !==
      undefined
    ) {
      user.isActive =
        dto.isActive;
    }

    if (
      dto.password
    ) {
      user.passwordHash =
        await bcrypt.hash(
          dto.password,
          12,
        );
    }

    const saved =
      await this.usersRepository.save(
        user,
      );

    return this.toPublicUser(
      saved,
    );
  }

  async updateOwnProfile(
    id: string,
    dto: UpdateOwnProfileDto,
  ): Promise<PublicUser> {
    const user = await this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.refUser = :id', { id })
      .getOne();

    if (!user) {
      throw new NotFoundException(`Utilisateur "${id}" introuvable.`);
    }

    const email = normalizeEmail(dto.email);
    const userName = dto.userName.trim();
    const emailChanged = email !== normalizeEmail(user.email);

    if (!userName) {
      throw new BadRequestException('Le nom ne peut pas être vide.');
    }

    if (dto.newPassword !== undefined || emailChanged) {
      if (!dto.currentPassword) {
        throw new BadRequestException(
          'Le mot de passe actuel est obligatoire pour modifier l’e-mail ou le mot de passe.',
        );
      }

      const passwordMatches = await bcrypt.compare(
        dto.currentPassword,
        user.passwordHash,
      );
      if (!passwordMatches) {
        throw new BadRequestException('Le mot de passe actuel est incorrect.');
      }
    }

    if (emailChanged) {
      await this.assertEmailAvailable(email, id);
      user.email = email;
    }

    user.userName = userName;

    if (dto.newPassword !== undefined) {
      user.passwordHash = await bcrypt.hash(dto.newPassword, 12);
    }

    const saved = await this.usersRepository.save(user);
    return this.toPublicUser(saved);
  }

  // ===========================================================================
  // DÉSACTIVATION
  // ===========================================================================

  /**
   * On conserve le comportement historique :
   * DELETE désactive le compte.
   */
  async remove(
    id:
      string,
  ): Promise<{
    deactivated:
      true;

    id:
      string;
  }> {
    const user =
      await this.findOne(
        id,
      );

    if (
      user.role ===
      UserRole.ADMIN
    ) {
      throw new BadRequestException(
        'Le compte Admin ne peut pas être désactivé via cette opération.',
      );
    }

    user.isActive =
      false;

    await this.usersRepository.save(
      user,
    );

    return {
      deactivated:
        true,

      id,
    };
  }

  // ===========================================================================
  // UTILISATEUR PUBLIC
  // ===========================================================================

  private toPublicUser(
    user:
      User,
  ): PublicUser {
    const {
      passwordHash:
        _password,

      ...publicUser
    } =
      user;

    return publicUser as PublicUser;
  }

  // ===========================================================================
  // VÉRIFICATION EMAIL
  // ===========================================================================

  private async assertEmailAvailable(
    email:
      string,

    excludeId?:
      string,
  ): Promise<void> {
    const qb =
      this.usersRepository
        .createQueryBuilder(
          'user',
        )
        .where(
          'LOWER(user.email) = :email',
          {
            email,
          },
        );

    if (
      excludeId
    ) {
      qb.andWhere(
        'user.refUser != :excludeId',
        {
          excludeId,
        },
      );
    }

    if (
      await qb.getExists()
    ) {
      throw new ConflictException(
        `L'adresse email "${email}" est déjà utilisée.`,
      );
    }
  }
}