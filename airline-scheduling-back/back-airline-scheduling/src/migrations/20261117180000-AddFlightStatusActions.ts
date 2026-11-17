import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class AddFlightStatusActions20261117180000 implements MigrationInterface {
  name = 'AddFlightStatusActions20261117180000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('flights'))) return;

    const statusColumns = (await queryRunner.query(`
      SELECT namespace.nspname AS "schemaName",
             enum_type.typname AS "typeName",
             enum_type.typtype AS "typeKind"
      FROM pg_attribute AS attribute
      JOIN pg_type AS enum_type ON enum_type.oid = attribute.atttypid
      JOIN pg_namespace AS namespace ON namespace.oid = enum_type.typnamespace
      WHERE attribute.attrelid = to_regclass('flights')
        AND attribute.attname = 'flight_status'
        AND attribute.attnum > 0
        AND NOT attribute.attisdropped
    `)) as Array<{
      schemaName: string;
      typeName: string;
      typeKind: string;
    }>;
    const statusColumn = statusColumns[0];

    if (statusColumn?.typeKind === 'e') {
      await queryRunner.query(
        `ALTER TYPE ${quoteIdentifier(statusColumn.schemaName)}.${quoteIdentifier(statusColumn.typeName)} ` +
          `ADD VALUE IF NOT EXISTS 'Suspended'`,
      );
    }

    if (!(await queryRunner.hasColumn('flights', 'status_reason'))) {
      await queryRunner.addColumn(
        'flights',
        new TableColumn({
          name: 'status_reason',
          type: 'text',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (
      (await queryRunner.hasTable('flights')) &&
      (await queryRunner.hasColumn('flights', 'status_reason'))
    ) {
      await queryRunner.dropColumn('flights', 'status_reason');
    }
  }
}
