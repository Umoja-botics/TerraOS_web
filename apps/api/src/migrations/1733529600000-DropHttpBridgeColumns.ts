import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Retrait du bridge HTTP : le lien robot ⇄ API passe uniquement par MQTT
 * (robots.mqttFleet / mqttAgent, authentification par compte broker).
 *
 * Supprime :
 *   robots.bridgeUrl          URL du bridge HTTP du robot
 *   robots.apiTokenHash       token robot → API (X-Robot-Token)
 *   robots.apiTokenSetAt
 *   missions.orchestratorUrl  planificateur legacy via bridge HTTP
 *
 * down() recrée les colonnes vides : les valeurs supprimées ne reviennent pas.
 */
const DROPPED: Array<{ table: string; column: TableColumn }> = [
  { table: 'robots', column: new TableColumn({ name: 'bridgeUrl', type: 'text', isNullable: true }) },
  { table: 'robots', column: new TableColumn({ name: 'apiTokenHash', type: 'varchar', length: '64', isNullable: true }) },
  { table: 'robots', column: new TableColumn({ name: 'apiTokenSetAt', type: 'varchar', length: '32', isNullable: true }) },
  { table: 'missions', column: new TableColumn({ name: 'orchestratorUrl', type: 'text', isNullable: true }) },
];

export class DropHttpBridgeColumns1733529600000 implements MigrationInterface {
  name = 'DropHttpBridgeColumns1733529600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of DROPPED) {
      const t = await queryRunner.getTable(table);
      if (t?.findColumnByName(column.name)) await queryRunner.dropColumn(table, column.name);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of DROPPED) {
      const t = await queryRunner.getTable(table);
      if (t && !t.findColumnByName(column.name)) await queryRunner.addColumn(table, new TableColumn(column));
    }
  }
}
