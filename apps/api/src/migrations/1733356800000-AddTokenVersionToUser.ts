import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Adds users.tokenVersion (int, default 0) : version des sessions JWT,
 * incrémentée à chaque changement de mot de passe. Idempotent.
 */
export class AddTokenVersionToUser1733356800000 implements MigrationInterface {
  name = 'AddTokenVersionToUser1733356800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('users');
    if (table && !table.findColumnByName('tokenVersion')) {
      await queryRunner.addColumn('users', new TableColumn({
        name: 'tokenVersion', type: 'int', isNullable: false, default: 0,
      }));
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('users');
    if (table && table.findColumnByName('tokenVersion')) {
      await queryRunner.dropColumn('users', 'tokenVersion');
    }
  }
}
