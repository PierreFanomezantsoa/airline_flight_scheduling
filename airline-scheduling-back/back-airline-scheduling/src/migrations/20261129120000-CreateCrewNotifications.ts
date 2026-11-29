import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

/**
 * Notifications in-app persistées des membres d'équipage (affectation,
 * vol suspendu, vol annulé). Les noms de contraintes correspondent à ceux
 * déclarés dans CrewNotification pour que synchronize ne les recrée pas.
 */
export class CreateCrewNotifications20261129120000 implements MigrationInterface {
  name = 'CreateCrewNotifications20261129120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('crew_notifications')) return;

    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

    await queryRunner.createTable(
      new Table({
        name: 'crew_notifications',
        columns: [
          {
            name: 'ref_crew_notification',
            type: 'uuid',
            isPrimary: true,
            primaryKeyConstraintName: 'PK_crew_notifications',
            isGenerated: true,
            generationStrategy: 'uuid',
          },
          { name: 'ref_user', type: 'uuid', isNullable: false },
          { name: 'ref_flight', type: 'uuid', isNullable: true },
          { name: 'ref_crew_assignment', type: 'uuid', isNullable: true },
          {
            name: 'notification_type',
            type: 'varchar',
            length: '40',
            isNullable: false,
          },
          { name: 'title', type: 'varchar', length: '160', isNullable: false },
          { name: 'message', type: 'text', isNullable: false },
          { name: 'payload', type: 'jsonb', isNullable: true },
          { name: 'read_at', type: 'timestamptz', isNullable: true },
          {
            name: 'created_at',
            type: 'timestamptz',
            isNullable: false,
            default: 'now()',
          },
        ],
      }),
      true,
    );

    if (await queryRunner.hasTable('users')) {
      await queryRunner.createForeignKey(
        'crew_notifications',
        new TableForeignKey({
          name: 'FK_crew_notifications_ref_user',
          columnNames: ['ref_user'],
          referencedTableName: 'users',
          referencedColumnNames: ['ref_user'],
          onDelete: 'CASCADE',
        }),
      );
    }

    await queryRunner.createIndex(
      'crew_notifications',
      new TableIndex({
        name: 'IDX_crew_notifications_user_created',
        columnNames: ['ref_user', 'created_at'],
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('crew_notifications')) {
      await queryRunner.dropTable('crew_notifications', true, true, true);
    }
  }
}
