import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Adds robots.mqttFleet / robots.mqttAgent : lien MQTT natif API ↔ robot
 * (espace terra/{mqttFleet}/…). Nullable : un robot sans fleet reste en
 * bridge HTTP (bridgeUrl). Idempotent.
 */
export class AddMqttLinkToRobot1733443200000 implements MigrationInterface {
  name = 'AddMqttLinkToRobot1733443200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('robots');
    if (!table) return;
    if (!table.findColumnByName('mqttFleet')) {
      await queryRunner.addColumn('robots', new TableColumn({
        name: 'mqttFleet', type: 'varchar', length: '64', isNullable: true,
      }));
    }
    if (!table.findColumnByName('mqttAgent')) {
      await queryRunner.addColumn('robots', new TableColumn({
        name: 'mqttAgent', type: 'varchar', length: '16', isNullable: true,
      }));
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('robots');
    if (!table) return;
    for (const name of ['mqttAgent', 'mqttFleet']) {
      if (table.findColumnByName(name)) await queryRunner.dropColumn('robots', name);
    }
  }
}
