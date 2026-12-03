import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Adds robots.apiTokenHash (SHA-256 hex of the robot → API token) and
 * robots.apiTokenSetAt (ISO date, varchar for sqlite/postgres portability).
 * Both nullable: robots without a token keep working only if ROBOT_AUTH=optional.
 */
export class AddApiTokenToRobot1733270400000 implements MigrationInterface {
  name = 'AddApiTokenToRobot1733270400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('robots');
    if (!table) return;
    if (!table.findColumnByName('apiTokenHash')) {
      await queryRunner.addColumn('robots', new TableColumn({
        name: 'apiTokenHash', type: 'varchar', length: '64', isNullable: true,
      }));
    }
    if (!table.findColumnByName('apiTokenSetAt')) {
      await queryRunner.addColumn('robots', new TableColumn({
        name: 'apiTokenSetAt', type: 'varchar', length: '32', isNullable: true,
      }));
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('robots');
    if (!table) return;
    for (const name of ['apiTokenSetAt', 'apiTokenHash']) {
      if (table.findColumnByName(name)) await queryRunner.dropColumn('robots', name);
    }
  }
}
